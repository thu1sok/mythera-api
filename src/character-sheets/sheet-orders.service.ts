import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { AuthenticatedUser } from '../auth/active-user';
import { SheetChange, SheetChangesService } from '../realtime/sheet-changes.service';
import { randomUUID } from 'crypto';
import { CompendiumItem } from '../schema/wiki/compendium/compendium-item.schema';
import { CharacterSheet, CharacterSheetDocument, EquippedItem } from '../schema/wiki/character-sheet.schema';
import { COMPENDIUM_CATALOGS } from '../schema/wiki/compendium/compendium-mechanics.types';
import { ParteFicha, SheetPermissionsService } from '../sheet-permissions/sheet-permissions.service';
import { aplicarVida, EstadoVida, leerVida, ReglasVida } from './hp-order';

const INTENTOS = 8;
type Usuario = Pick<AuthenticatedUser, 'userId'>;

/**
 * Lo que el máster escribe en la ficha de otro: órdenes («9 de daño»), nunca el estado
 * entero. Dos golpes a la vez suman y no se tocan los campos que esté cambiando el jugador.
 */
@Injectable()
export class SheetOrdersService {
  constructor(
    @InjectModel(CharacterSheet.name) private readonly sheets: Model<CharacterSheetDocument>,
    @InjectModel(CompendiumItem.name) private readonly items: Model<CompendiumItem>,
    private readonly permisos: SheetPermissionsService,
    private readonly cambios: SheetChangesService,
  ) {}

  private async leer(id: string) {
    const ficha = Types.ObjectId.isValid(id) ? await this.sheets.findById(id, { characterId: 1, state: 1, 'build.level': 1 }).lean().exec() : null;
    if (!ficha) throw new NotFoundException('Ficha no encontrada');
    return ficha;
  }

  private async leerConPermiso(id: string, usuario: Usuario, parte: ParteFicha) {
    const ficha = await this.leer(id);
    await this.permisos.exigirEscritura(usuario, ficha, parte);
    return ficha;
  }

  private avisar(id: string, usuario: Usuario, change: Omit<SheetChange, 'by'>): void {
    this.cambios.notify(id, { ...change, by: usuario.userId });
  }

  /**
   * Un golpe toca varios campos a la vez (temporales, caídas, salvaciones), así que no cabe en
   * un `$inc`. Hace lo mismo: solo guarda si la vida sigue siendo la que se leyó; si otro golpe
   * se ha adelantado, relee y se aplica encima.
   */
  async vida(id: string, usuario: Usuario, delta: number, reglas: ReglasVida): Promise<{ before: EstadoVida; after: EstadoVida }> {
    let ficha = await this.leerConPermiso(id, usuario, 'vida');
    for (let i = 0; i < INTENTOS; i++) {
      const guardado = (ficha.state ?? {}) as Partial<EstadoVida>;
      const before = leerVida(guardado, reglas.hpMax);
      const after = aplicarVida(before, delta, reglas);
      const claves = (Object.keys(after) as (keyof EstadoVida)[]).filter((k) => JSON.stringify(after[k]) !== JSON.stringify(before[k]));
      if (claves.length === 0) return { before, after };
      // `$eq` explícito: con `resources: []` a secas, Mongoose filtra por `$in: []`, que no encuentra nada.
      const igual = Object.fromEntries((Object.keys(after) as (keyof EstadoVida)[]).map((k) => [`state.${k}`, { $eq: guardado[k] ?? null }]));
      const set = Object.fromEntries(claves.map((k) => [`state.${k}`, after[k]]));
      const r = await this.sheets.updateOne({ _id: id, ...igual }, { $set: set }).exec();
      if (r.matchedCount === 1) {
        this.avisar(id, usuario, {
          before: Object.fromEntries(claves.map((k) => [k, before[k]])),
          after: Object.fromEntries(claves.map((k) => [k, after[k]])),
        });
        return { before, after };
      }
      ficha = await this.leer(id);
    }
    throw new ConflictException('La ficha está cambiando demasiado deprisa. Vuelve a intentarlo.');
  }

  async estados(id: string, usuario: Usuario, add?: string, remove?: string): Promise<{ added?: string; removed?: string }> {
    const ficha = await this.leerConPermiso(id, usuario, 'estados');
    const antes = ((ficha.state as { conditions?: string[] })?.conditions ?? []) as string[];
    const out: { added?: string; removed?: string } = {};
    if (add && !antes.includes(add)) {
      await this.sheets.updateOne({ _id: id }, { $addToSet: { 'state.conditions': add } }).exec();
      out.added = add;
    }
    if (remove && antes.includes(remove)) {
      await this.sheets.updateOne({ _id: id }, { $pull: { 'state.conditions': remove } } as never).exec();
      out.removed = remove;
    }
    if (out.added || out.removed) this.avisar(id, usuario, { addedCondition: out.added, removedCondition: out.removed });
    return out;
  }

  /**
   * Recibir un objeto o monedas de oro. Se añade al final: lo que ya lleva no se toca. Si el
   * objeto no está en el compendio entra suelto, con su nombre, como los que crea el jugador.
   */
  async recibir(id: string, usuario: Usuario, que: { itemSlug?: string; name?: string; quantity?: number; notes?: string; po?: number }): Promise<{ item?: EquippedItem; po?: number }> {
    await this.leerConPermiso(id, usuario, 'objetos');
    if (que.po) {
      await this.sheets.updateOne({ _id: id }, { $inc: { 'currency.po': que.po } }).exec();
      this.avisar(id, usuario, { receivedCoins: { po: que.po } });
      return { po: que.po };
    }
    const delCompendio = que.itemSlug ? await this.items.exists({ slug: que.itemSlug }) : null;
    const base = { quantity: que.quantity ?? 1, equipped: false, ...(que.notes ? { notes: que.notes } : {}) };
    const item: EquippedItem = delCompendio
      ? { itemSlug: que.itemSlug!, ...base }
      : { itemSlug: `custom-${randomUUID().slice(0, 13)}`, ...base, custom: true, customName: que.name, customCategory: 'GEAR' };
    await this.sheets.updateOne({ _id: id }, { $push: { equipment: item } } as never).exec();
    this.avisar(id, usuario, { receivedItem: item });
    return { item };
  }

  /** Suma experiencia. Subir de nivel no: la ficha avisa y lo decide el jugador. */
  async experiencia(id: string, usuario: Usuario, amount: number): Promise<{ before: number; after: number }> {
    const ficha = await this.leerConPermiso(id, usuario, 'experiencia');
    // Una ficha sin experiencia guardada tiene la mínima de su nivel, no 0: un $inc a secas la perdería.
    const tabla = COMPENDIUM_CATALOGS.systemRules.experienceByLevel;
    const minima = tabla[(ficha.build?.level ?? 1) - 1] ?? 0;
    const anterior = await this.sheets
      .findOneAndUpdate(
        { _id: id },
        [{ $set: { 'state.experience': { $max: [0, { $add: [{ $ifNull: ['$state.experience', minima] }, amount] }] } } }],
        { new: false },
      )
      .lean()
      .exec();
    const before = (anterior?.state as { experience?: number })?.experience ?? minima;
    const after = Math.max(0, before + amount);
    if (after !== before) this.avisar(id, usuario, { before: { experience: before }, after: { experience: after } });
    return { before, after };
  }
}
