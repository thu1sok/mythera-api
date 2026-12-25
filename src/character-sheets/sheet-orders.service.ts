import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { AuthenticatedUser } from '../auth/active-user';
import { SheetChange, SheetChangesService } from '../realtime/sheet-changes.service';
import { randomUUID } from 'crypto';
import { CompendiumItem } from '../schema/wiki/compendium/compendium-item.schema';
import { CharacterSheet, CharacterSheetDocument, EquippedItem } from '../schema/wiki/character-sheet.schema';
import { COMPENDIUM_CATALOGS } from '../schema/wiki/compendium/compendium-mechanics.types';
import { SheetPart, SheetPermissionsService } from '../sheet-permissions/sheet-permissions.service';
import { applyHpChange, HpState, readHpState, HpRules } from './hp-order';

const MAX_ATTEMPTS = 8;
type SheetUser = Pick<AuthenticatedUser, 'userId'>;

/**
 * Lo que el máster escribe en la ficha de otro: órdenes («9 de daño»), nunca el estado
 * entero. Dos golpes a la vez suman y no se tocan los campos que esté cambiando el jugador.
 */
@Injectable()
export class SheetOrdersService {
  constructor(
    @InjectModel(CharacterSheet.name) private readonly sheets: Model<CharacterSheetDocument>,
    @InjectModel(CompendiumItem.name) private readonly items: Model<CompendiumItem>,
    private readonly permissions: SheetPermissionsService,
    private readonly changes: SheetChangesService,
  ) {}

  private async read(id: string) {
    const sheet = Types.ObjectId.isValid(id) ? await this.sheets.findById(id, { characterId: 1, state: 1, 'build.level': 1 }).lean().exec() : null;
    if (!sheet) throw new NotFoundException('Ficha no encontrada');
    return sheet;
  }

  private async readAllowed(id: string, user: SheetUser, part: SheetPart) {
    const sheet = await this.read(id);
    await this.permissions.requireWrite(user, sheet, part);
    return sheet;
  }

  private notify(id: string, user: SheetUser, change: Omit<SheetChange, 'by'>): void {
    this.changes.notify(id, { ...change, by: user.userId });
  }

  /**
   * Un golpe toca varios campos a la vez (temporales, caídas, salvaciones), así que no cabe en
   * un `$inc`. Hace lo mismo: solo guarda si la vida sigue siendo la que se leyó; si otro golpe
   * se ha adelantado, relee y se aplica encima.
   */
  async changeHp(id: string, user: SheetUser, delta: number, rules: HpRules): Promise<{ before: HpState; after: HpState }> {
    let sheet = await this.readAllowed(id, user, 'hp');
    for (let i = 0; i < MAX_ATTEMPTS; i++) {
      const stored = (sheet.state ?? {}) as Partial<HpState>;
      const before = readHpState(stored, rules.hpMax);
      const after = applyHpChange(before, delta, rules);
      const changedKeys = (Object.keys(after) as (keyof HpState)[]).filter((k) => JSON.stringify(after[k]) !== JSON.stringify(before[k]));
      if (changedKeys.length === 0) return { before, after };
      // `$eq` explícito: con `resources: []` a secas, Mongoose filtra por `$in: []`, que no encuentra nada.
      const unchanged = Object.fromEntries((Object.keys(after) as (keyof HpState)[]).map((k) => [`state.${k}`, { $eq: stored[k] ?? null }]));
      const set = Object.fromEntries(changedKeys.map((k) => [`state.${k}`, after[k]]));
      const r = await this.sheets.updateOne({ _id: id, ...unchanged }, { $set: set }).exec();
      if (r.matchedCount === 1) {
        this.notify(id, user, {
          before: Object.fromEntries(changedKeys.map((k) => [k, before[k]])),
          after: Object.fromEntries(changedKeys.map((k) => [k, after[k]])),
        });
        return { before, after };
      }
      sheet = await this.read(id);
    }
    throw new ConflictException('La ficha está cambiando demasiado deprisa. Vuelve a intentarlo.');
  }

  async changeCondition(id: string, user: SheetUser, add?: string, remove?: string): Promise<{ added?: string; removed?: string }> {
    const sheet = await this.readAllowed(id, user, 'conditions');
    const previous = ((sheet.state as { conditions?: string[] })?.conditions ?? []) as string[];
    const out: { added?: string; removed?: string } = {};
    if (add && !previous.includes(add)) {
      await this.sheets.updateOne({ _id: id }, { $addToSet: { 'state.conditions': add } }).exec();
      out.added = add;
    }
    if (remove && previous.includes(remove)) {
      await this.sheets.updateOne({ _id: id }, { $pull: { 'state.conditions': remove } } as never).exec();
      out.removed = remove;
    }
    if (out.added || out.removed) this.notify(id, user, { addedCondition: out.added, removedCondition: out.removed });
    return out;
  }

  /**
   * Recibir un objeto o monedas de oro. Se añade al final: lo que ya lleva no se toca. Si el
   * objeto no está en el compendio entra suelto, con su nombre, como los que crea el jugador.
   */
  async receive(id: string, user: SheetUser, gift: { itemSlug?: string; name?: string; quantity?: number; notes?: string; po?: number }): Promise<{ item?: EquippedItem; po?: number }> {
    await this.readAllowed(id, user, 'items');
    if (gift.po) {
      await this.sheets.updateOne({ _id: id }, { $inc: { 'currency.po': gift.po } }).exec();
      this.notify(id, user, { receivedCoins: { po: gift.po } });
      return { po: gift.po };
    }
    const inCompendium = gift.itemSlug ? await this.items.exists({ slug: gift.itemSlug }) : null;
    const base = { quantity: gift.quantity ?? 1, equipped: false, ...(gift.notes ? { notes: gift.notes } : {}) };
    const item: EquippedItem = inCompendium
      ? { itemSlug: gift.itemSlug!, ...base }
      : { itemSlug: `custom-${randomUUID().slice(0, 13)}`, ...base, custom: true, customName: gift.name, customCategory: 'GEAR' };
    await this.sheets.updateOne({ _id: id }, { $push: { equipment: item } } as never).exec();
    this.notify(id, user, { receivedItem: item });
    return { item };
  }

  /** Suma experiencia. Subir de nivel no: la ficha avisa y lo decide el jugador. */
  async addExperience(id: string, user: SheetUser, amount: number): Promise<{ before: number; after: number }> {
    const sheet = await this.readAllowed(id, user, 'experience');
    // Una ficha sin experiencia guardada tiene la mínima de su nivel, no 0: un $inc a secas la perdería.
    const table = COMPENDIUM_CATALOGS.systemRules.experienceByLevel;
    const minimum = table[(sheet.build?.level ?? 1) - 1] ?? 0;
    const previous = await this.sheets
      .findOneAndUpdate(
        { _id: id },
        [{ $set: { 'state.experience': { $max: [0, { $add: [{ $ifNull: ['$state.experience', minimum] }, amount] }] } } }],
        { new: false },
      )
      .lean()
      .exec();
    const before = (previous?.state as { experience?: number })?.experience ?? minimum;
    const after = Math.max(0, before + amount);
    if (after !== before) this.notify(id, user, { before: { experience: before }, after: { experience: after } });
    return { before, after };
  }
}
