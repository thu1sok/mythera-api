import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, OnModuleInit } from '@nestjs/common';
import { Error as MongooseError } from 'mongoose';
import { randomUUID } from 'crypto';
import { AuthenticatedUser } from '../auth/active-user';
import { CompendiumCreaturesService } from '../compendium-creatures/compendium-creatures.service';
import { SheetOrdersService } from '../character-sheets/sheet-orders.service';
import { SheetHpRulesDto } from '../character-sheets/dto';
import { GameDayDocument, GamePlayer } from '../schema/game-days/game-day.schema';
import { EncounterDocument, Participant } from '../schema/game-days/encounter.schema';
import { GameDaysService, LogDraft } from './game-days.service';
import { creatureDexMod, creatureInitiativeBonus, rollD20 } from './creature-initiative';
import { autoOrder, nextTurn, OrderEntry, placeInOrder, previousTurn, removeFromTurns, startCombat, TurnState, validateManualOrder } from './encounter-rules';

type Mutation = (enc: EncounterDocument, gd: GameDayDocument) => LogDraft[] | Promise<LogDraft[]>;

const entryOf = (p: Participant): OrderEntry => ({ id: p.id, initiative: p.initiative, dexMod: p.dexMod ?? 0 });
const byIdOf = (enc: EncounterDocument) => new Map(enc.participants.map((p) => [p.id, entryOf(p)]));
const turnOf = (enc: EncounterDocument): TurnState => ({ order: [...enc.order], round: enc.round, currentId: enc.currentId });
const applyTurn = (enc: EncounterDocument, t: TurnState) => {
  enc.order = t.order;
  enc.round = t.round;
  enc.currentId = t.currentId;
};

/** Un participante a partir de quien está sentado en la mesa. */
function fromPlayer(p: GamePlayer): Participant {
  return {
    id: randomUUID(),
    kind: p.kind === 'user' ? 'character' : 'manual',
    name: p.name,
    initiative: null,
    initiativeMethod: null,
    dexMod: 0,
    gamePlayerId: p.id,
    userId: p.userId,
    characterId: p.characterId,
    sheetId: p.sheetId,
    imageUrl: p.imageUrl,
    armorClass: null,
    hpCurrent: null,
    hpMax: null,
    conditions: [],
    addedAt: new Date(),
  };
}

@Injectable()
export class EncountersService implements OnModuleInit {
  constructor(
    private readonly gameDays: GameDaysService,
    private readonly creatures: CompendiumCreaturesService,
    private readonly sheetOrders: SheetOrdersService,
  ) {}

  onModuleInit(): void {
    // Unirse a medias: quien se sienta a la mesa con un encuentro en marcha entra en él.
    this.gameDays.onPlayerJoined(async (gd, player, user) => {
      if (!gd.activeEncounterId) return;
      await this.mutate(gd.activeEncounterId, user, { masterOnly: false }, (enc) => {
        if (enc.participants.some((x) => x.gamePlayerId === player.id)) return [];
        const p = fromPlayer(player);
        enc.participants.push(p);
        enc.order = placeInOrder(enc.order, entryOf(p), byIdOf(enc));
        return [{ type: 'participant-added', participantId: p.id, participantName: p.name, data: { kind: p.kind, midCombat: enc.round >= 1 } }];
      });
    });
  }

  /**
   * Leer, cambiar y guardar con control de versión: si dos cambios se cruzan, el segundo
   * vuelve a leer y se aplica encima. Después, registro y reparto por el socket.
   */
  private async mutate(encounterId: string, user: AuthenticatedUser, opts: { masterOnly: boolean }, fn: Mutation): Promise<EncounterDocument> {
    for (let attempt = 0; ; attempt++) {
      const enc = await this.gameDays.encounterDoc(encounterId);
      if (!enc) throw new NotFoundException('Encuentro no encontrado');
      const gd = await this.gameDays.get(enc.gameDayId);
      if (opts.masterOnly) this.gameDays.requireMaster(gd, user);
      this.gameDays.requireOpen(gd);
      if (enc.status !== 'active') throw new ConflictException('El encuentro ya ha terminado.');
      const drafts = await fn(enc, gd);
      try {
        await enc.save();
      } catch (e) {
        if (e instanceof MongooseError.VersionError && attempt < 4) continue;
        throw e;
      }
      await this.gameDays.writeLog(enc.gameDayId, user, drafts.map((d) => ({ ...d, encounterId: d.encounterId ?? String(enc._id) })));
      await this.gameDays.broadcast(enc.gameDayId);
      return enc;
    }
  }

  private participant(enc: EncounterDocument, id: string): Participant {
    const p = enc.participants.find((x) => x.id === id);
    if (!p) throw new NotFoundException('Ese participante no está en el encuentro.');
    return p;
  }

  // --- empezar ---------------------------------------------------------------------

  /** Abre un encuentro con los que ya están en la mesa; a cada uno le toca dar su iniciativa. */
  async start(gameDayId: string, user: AuthenticatedUser, title?: string) {
    const gd = await this.gameDays.get(gameDayId);
    this.gameDays.requireMaster(gd, user);
    this.gameDays.requireOpen(gd);
    if (gd.activeEncounterId) throw new ConflictException('Ya hay un encuentro en marcha en esta partida.');
    const model = this.gameDays.encounterModel();
    const participants = gd.players.map(fromPlayer);
    const enc = await model.create({
      gameDayId,
      campaignId: gd.campaignId,
      title: (title || '').trim(),
      status: 'active',
      participants,
      order: participants.map((p) => p.id),
      round: 0,
      currentId: null,
      startedAt: new Date(),
    });
    const id = String(enc._id);
    // Solo uno activo a la vez: si otro máster-pestaña se adelantó, este se deshace.
    const claimed = await this.gameDays.claimActiveEncounter(gameDayId, id);
    if (!claimed) {
      await model.deleteOne({ _id: id }).exec();
      throw new ConflictException('Ya hay un encuentro en marcha en esta partida.');
    }
    await this.gameDays.writeLog(gameDayId, user, [{ type: 'encounter-started', encounterId: id, data: { title: enc.title, participants: participants.map((p) => p.name) } }]);
    await this.gameDays.broadcast(gameDayId);
    return enc.toObject();
  }

  // --- iniciativa ------------------------------------------------------------------

  /**
   * Dar la iniciativa. El jugador da la de su personaje; el máster, la de cualquiera.
   * Se guarda el número y si se tiró en la app o se escribió; los dados no.
   */
  async setInitiative(encounterId: string, user: AuthenticatedUser, participantId: string, value: number, method: 'rolled' | 'typed', dexMod?: number) {
    return this.mutate(encounterId, user, { masterOnly: false }, (enc, gd) => {
      const p = this.participant(enc, participantId);
      const master = this.gameDays.isMaster(gd, user);
      if (!master && !(p.kind === 'character' && p.userId === user.userId)) {
        throw new ForbiddenException('Solo puedes dar la iniciativa de tu personaje.');
      }
      p.initiative = value;
      p.initiativeMethod = method;
      if (dexMod !== undefined) p.dexMod = dexMod;
      enc.order = placeInOrder(enc.order, entryOf(p), byIdOf(enc));
      if (enc.round >= 1 && !enc.currentId) enc.currentId = p.id;
      enc.markModified('participants');
      return [{ type: 'initiative-set', participantId: p.id, participantName: p.name, data: { value, method, midCombat: enc.round >= 1 } }];
    });
  }

  // --- meter participantes ---------------------------------------------------------

  /** Criaturas del bestiario, con su iniciativa tirada a partir de su Destreza. */
  async addCreatures(encounterId: string, user: AuthenticatedUser, creatureId: string, count = 1) {
    const creature = await this.creatures.findOne(creatureId, user.userId);
    return this.mutate(encounterId, user, { masterOnly: true }, (enc) => {
      const bonus = creatureInitiativeBonus(creature);
      const dexMod = creatureDexMod(creature);
      const same = enc.participants.filter((p) => p.creatureId === creatureId).length;
      const many = count > 1 || same > 0;
      const drafts: LogDraft[] = [];
      for (let i = 0; i < count; i++) {
        const p: Participant = {
          id: randomUUID(),
          kind: 'creature',
          name: many ? `${creature.name} ${same + i + 1}` : creature.name,
          initiative: rollD20() + bonus,
          initiativeMethod: 'auto',
          dexMod,
          creatureId,
          imageUrl: creature.imageUrl || undefined,
          armorClass: Number(creature.armorClass) || null,
          hpCurrent: Number(creature.hitPoints) || null,
          hpMax: Number(creature.hitPoints) || null,
          conditions: [],
          addedAt: new Date(),
        };
        enc.participants.push(p);
        enc.order = placeInOrder(enc.order, entryOf(p), byIdOf(enc));
        if (enc.round >= 1 && !enc.currentId) enc.currentId = p.id;
        drafts.push({ type: 'participant-added', participantId: p.id, participantName: p.name, data: { kind: 'creature', creatureId, midCombat: enc.round >= 1 } });
        drafts.push({ type: 'initiative-set', participantId: p.id, participantName: p.name, data: { value: p.initiative, method: 'auto' } });
      }
      return drafts;
    });
  }

  /** Un nombre y, si se quiere, iniciativa, CA y PG. Para lo que no es ficha ni bestiario. */
  async addManual(encounterId: string, user: AuthenticatedUser, dto: { name: string; initiative?: number; dexMod?: number; armorClass?: number; hpMax?: number }) {
    return this.mutate(encounterId, user, { masterOnly: true }, (enc) => {
      const p: Participant = {
        id: randomUUID(),
        kind: 'manual',
        name: dto.name.trim(),
        initiative: dto.initiative ?? null,
        initiativeMethod: dto.initiative === undefined ? null : 'typed',
        dexMod: dto.dexMod ?? 0,
        armorClass: dto.armorClass ?? null,
        hpCurrent: dto.hpMax ?? null,
        hpMax: dto.hpMax ?? null,
        conditions: [],
        addedAt: new Date(),
      };
      enc.participants.push(p);
      enc.order = placeInOrder(enc.order, entryOf(p), byIdOf(enc));
      if (enc.round >= 1 && !enc.currentId && p.initiative !== null) enc.currentId = p.id;
      const drafts: LogDraft[] = [{ type: 'participant-added', participantId: p.id, participantName: p.name, data: { kind: 'manual', midCombat: enc.round >= 1 } }];
      if (p.initiative !== null) drafts.push({ type: 'initiative-set', participantId: p.id, participantName: p.name, data: { value: p.initiative, method: 'typed' } });
      return drafts;
    });
  }

  // --- orden -----------------------------------------------------------------------

  /** El máster reordena a mano (arrastrando). Ese orden manda sobre el automático. */
  async setOrder(encounterId: string, user: AuthenticatedUser, order: string[]) {
    return this.mutate(encounterId, user, { masterOnly: true }, (enc) => {
      const err = validateManualOrder(enc.order, order);
      if (err) throw new BadRequestException(err);
      enc.order = [...order];
      return [{ type: 'order-changed', data: { order: order.map((id) => enc.participants.find((p) => p.id === id)?.name ?? id) } }];
    });
  }

  /** Volver al orden de la regla (iniciativa y Destreza), deshaciendo lo arrastrado. */
  async autoSort(encounterId: string, user: AuthenticatedUser) {
    return this.mutate(encounterId, user, { masterOnly: true }, (enc) => {
      const byId = byIdOf(enc);
      enc.order = autoOrder(enc.order.map((id) => byId.get(id)!).filter(Boolean));
      return [];
    });
  }

  // --- turnero ---------------------------------------------------------------------

  async startCombat(encounterId: string, user: AuthenticatedUser) {
    return this.mutate(encounterId, user, { masterOnly: true }, (enc) => {
      if (enc.round >= 1) throw new ConflictException('El combate ya ha empezado.');
      applyTurn(enc, startCombat(turnOf(enc), byIdOf(enc)));
      return [{ type: 'combat-started', data: { round: 1 } }, { type: 'round-started', data: { round: 1 } }];
    });
  }

  async next(encounterId: string, user: AuthenticatedUser) {
    return this.mutate(encounterId, user, { masterOnly: true }, (enc) => {
      if (enc.round < 1) throw new ConflictException('El combate aún no ha empezado.');
      const before = enc.round;
      applyTurn(enc, nextTurn(turnOf(enc), byIdOf(enc)));
      return enc.round !== before ? [{ type: 'round-started', data: { round: enc.round } }] : [];
    });
  }

  async previous(encounterId: string, user: AuthenticatedUser) {
    return this.mutate(encounterId, user, { masterOnly: true }, (enc) => {
      if (enc.round < 1) throw new ConflictException('El combate aún no ha empezado.');
      applyTurn(enc, previousTurn(turnOf(enc), byIdOf(enc)));
      return [];
    });
  }

  /** Quitar a alguien (ha muerto, ha huido) sin descolocar el turno. */
  async remove(encounterId: string, user: AuthenticatedUser, participantId: string) {
    return this.mutate(encounterId, user, { masterOnly: true }, (enc) => {
      const p = this.participant(enc, participantId);
      const before = enc.round;
      applyTurn(enc, removeFromTurns(turnOf(enc), participantId, byIdOf(enc)));
      enc.participants = enc.participants.filter((x) => x.id !== participantId);
      const drafts: LogDraft[] = [{ type: 'participant-removed', participantId: p.id, participantName: p.name, data: { kind: p.kind, round: before } }];
      if (enc.round !== before) drafts.push({ type: 'round-started', data: { round: enc.round } });
      return drafts;
    });
  }

  // --- vida y estados ---------------------------------------------------------------

  /**
   * La ficha de un personaje del encuentro, para escribir en ella. Aquí solo se comprueba que
   * el encuentro admite cambios; si este usuario puede tocar esa ficha lo dice puedeEscribirFicha.
   */
  private async sheetTarget(encounterId: string, participantId: string): Promise<{ enc: EncounterDocument; p: Participant } | null> {
    const enc = await this.gameDays.encounterDoc(encounterId);
    if (!enc) throw new NotFoundException('Encuentro no encontrado');
    const p = this.participant(enc, participantId);
    if (p.kind !== 'character') return null;
    this.gameDays.requireOpen(await this.gameDays.get(enc.gameDayId));
    if (enc.status !== 'active') throw new ConflictException('El encuentro ya ha terminado.');
    if (!p.sheetId) throw new BadRequestException('Este personaje no tiene ficha.');
    return { enc, p };
  }

  private async logSheet(enc: EncounterDocument, user: AuthenticatedUser, p: Participant, drafts: Pick<LogDraft, 'type' | 'data'>[]): Promise<void> {
    const encounterId = String(enc._id);
    await this.gameDays.writeLog(enc.gameDayId, user, drafts.map((d) => ({ ...d, encounterId, participantId: p.id, participantName: p.name })));
  }

  /**
   * Daño (delta < 0) o curación (delta > 0) desde la fila. La vida de una criatura o un manual
   * vive en el encuentro; la de un personaje es la de su ficha, y va allí como orden.
   */
  async changeHp(encounterId: string, user: AuthenticatedUser, participantId: string, delta: number, sheetRules?: SheetHpRulesDto) {
    const target = await this.sheetTarget(encounterId, participantId);
    if (target) {
      if (!sheetRules) throw new BadRequestException('Faltan los Puntos de Golpe máximos de la ficha.');
      const { before, after } = await this.sheetOrders.vida(target.p.sheetId!, user, delta, sheetRules);
      if (delta !== 0) {
        await this.logSheet(target.enc, user, target.p, [
          { type: delta < 0 ? 'damage' : 'healing', data: { amount: Math.abs(delta), before: before.hpCurrent, after: after.hpCurrent, max: sheetRules.hpMax } },
        ]);
      }
      return target.enc;
    }
    return this.mutate(encounterId, user, { masterOnly: true }, (enc) => {
      const p = this.participant(enc, participantId);
      if (p.hpCurrent === null || p.hpMax === null) throw new BadRequestException('Este participante no tiene Puntos de Golpe.');
      if (delta === 0) return [];
      const before = p.hpCurrent;
      p.hpCurrent = Math.max(0, Math.min(p.hpMax, before + delta));
      enc.markModified('participants');
      const amount = Math.abs(delta);
      return [{ type: delta < 0 ? 'damage' : 'healing', participantId: p.id, participantName: p.name, data: { amount, before, after: p.hpCurrent, max: p.hpMax } }];
    });
  }

  /** En un personaje `add` y `remove` son slugs, como los guarda su ficha; en el resto, el nombre. `label` es para el registro. */
  async changeCondition(encounterId: string, user: AuthenticatedUser, participantId: string, add?: string, remove?: string, label?: string) {
    const target = await this.sheetTarget(encounterId, participantId);
    if (target) {
      const { added, removed } = await this.sheetOrders.estados(target.p.sheetId!, user, add?.trim(), remove?.trim());
      const drafts: Pick<LogDraft, 'type' | 'data'>[] = [];
      if (added) drafts.push({ type: 'condition-added', data: { condition: label || added } });
      if (removed) drafts.push({ type: 'condition-removed', data: { condition: label || removed } });
      await this.logSheet(target.enc, user, target.p, drafts);
      return target.enc;
    }
    return this.mutate(encounterId, user, { masterOnly: true }, (enc) => {
      const p = this.participant(enc, participantId);
      const drafts: LogDraft[] = [];
      const a = add?.trim();
      const r = remove?.trim();
      if (a && !p.conditions.includes(a)) {
        p.conditions = [...p.conditions, a];
        drafts.push({ type: 'condition-added', participantId: p.id, participantName: p.name, data: { condition: a } });
      }
      if (r && p.conditions.includes(r)) {
        p.conditions = p.conditions.filter((c) => c !== r);
        drafts.push({ type: 'condition-removed', participantId: p.id, participantName: p.name, data: { condition: r } });
      }
      enc.markModified('participants');
      return drafts;
    });
  }

  // --- terminar --------------------------------------------------------------------

  async end(encounterId: string, user: AuthenticatedUser, summary?: string) {
    const enc = await this.mutate(encounterId, user, { masterOnly: true }, (e) => {
      e.status = 'ended';
      e.endedAt = new Date();
      e.summary = (summary || '').trim();
      return [{ type: 'encounter-ended', data: { round: e.round, summary: e.summary } }];
    }).catch((err) => {
      // mutate se niega con encuentros ya terminados; aquí eso solo significa que ya estaba.
      if (err instanceof ConflictException) return null;
      throw err;
    });
    const doc = enc ?? (await this.gameDays.encounterDoc(encounterId));
    if (!doc) throw new NotFoundException('Encuentro no encontrado');
    await this.gameDays.releaseActiveEncounter(doc.gameDayId, encounterId);
    await this.gameDays.broadcast(doc.gameDayId);
    return doc.toObject();
  }

  /** Cerrar la partida termina el encuentro en marcha (sin resumen). */
  async endBecauseGameDayCloses(encounterId: string, user: AuthenticatedUser): Promise<void> {
    const enc = await this.gameDays.encounterDoc(encounterId);
    if (!enc || enc.status !== 'active') return;
    enc.status = 'ended';
    enc.endedAt = new Date();
    await enc.save();
    await this.gameDays.writeLog(enc.gameDayId, user, [{ type: 'encounter-ended', encounterId, data: { round: enc.round, byClosing: true } }]);
  }
}
