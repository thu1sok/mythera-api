import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, OnModuleInit } from '@nestjs/common';
import { Error as MongooseError } from 'mongoose';
import { randomUUID } from 'crypto';
import { AuthenticatedUser } from '../auth/active-user';
import { LairPlanDto } from '../campaigns/dto/campaign.dto';
import { findEncounterBlock, normalizeLair } from '../campaigns/encounter-plan';
import { EventBlock, LairPlan } from '../schema/campaigns/campaign.schema';
import { CompendiumCreaturesService } from '../compendium-creatures/compendium-creatures.service';
import { SheetOrdersService } from '../character-sheets/sheet-orders.service';
import { SheetHpRulesDto } from '../character-sheets/dto';
import { HpRollDto } from './dto';
import { GameDayDocument, GamePlayer } from '../schema/game-days/game-day.schema';
import { Encounter, EncounterDocument, EncounterTreasure, Participant } from '../schema/game-days/encounter.schema';
import { GameDaysService, LogDraft } from './game-days.service';
import { hasChallenge } from '../compendium-creatures/challenge-rating';
import { creatureDexMod, creatureInitiativeBonus, rollD20 } from './creature-initiative';
import { carryOver, givenSummary } from './closing';
import { encounterForMaster, encounterForTable } from './table-view';
import { autoOrder, enterTurns, initiativeIn, LAIR_DEX_MOD, lairInitiativeAt, moveByInitiative, nextTurn, OrderEntry, phaseOf, playedByPosition, previousTurn, removeFromTurns, startCombat, TurnState, validateManualOrder } from './encounter-rules';

type Mutation = (enc: EncounterDocument, gd: GameDayDocument) => LogDraft[] | Promise<LogDraft[]>;

const entryOf = (p: Participant): OrderEntry => ({ id: p.id, initiative: p.initiative, nextInitiative: p.nextInitiative, dexMod: p.dexMod ?? 0, ...(p.lair ? { lair: p.lair } : {}) });
const byIdOf = (enc: EncounterDocument) => new Map(enc.participants.map((p) => [p.id, entryOf(p)]));
const turnOf = (enc: EncounterDocument): TurnState => ({
  order: [...enc.order], round: enc.round, currentId: enc.currentId, played: [...(enc.playedIds ?? [])],
});
const applyTurn = (enc: EncounterDocument, t: TurnState) => {
  // Quien cambia de iniciativa en la ronda nueva ya está recolocado en el orden; falta su número.
  if (t.round !== enc.round) {
    for (const p of enc.participants) {
      p.initiative = initiativeIn(entryOf(p), t.round);
      p.nextInitiative = null;
    }
  }
  enc.order = t.order;
  enc.round = t.round;
  enc.currentId = t.currentId;
  enc.playedIds = t.played;
  enc.markModified('participants');
};

/** El siguiente número libre para otra criatura igual: con «Lobo 2» en la mesa, el que entra es «Lobo 3». */
export function nextCreatureNumber(name: string, taken: string[]): number {
  const used = taken.map((t) => (t === name ? 1 : t.startsWith(`${name} `) ? Number(t.slice(name.length + 1)) : 0)).filter((n) => Number.isInteger(n));
  return Math.max(0, ...used) + 1;
}

type Bestiary = Parameters<typeof creatureInitiativeBonus>[0] & { name: string; imageUrl?: string; armorClass?: number; hitPoints?: number };

const rollFor = (creature: Bestiary) => rollD20() + creatureInitiativeBonus(creature);

/** Criaturas del bestiario, con su vida y su CA. `rolled`: entran con la iniciativa ya tirada. */
function fromCreature(creature: Bestiary, creatureId: string, count: number, taken: string[], rolled: boolean): Participant[] {
  const first = nextCreatureNumber(creature.name, taken);
  const numbered = count > 1 || first > 1;
  return Array.from({ length: count }, (_, i) => ({
    id: randomUUID(),
    kind: 'creature' as const,
    name: numbered ? `${creature.name} ${first + i}` : creature.name,
    initiative: rolled ? rollFor(creature) : null,
    initiativeMethod: rolled ? ('auto' as const) : null,
    dexMod: creatureDexMod(creature),
    creatureId,
    imageUrl: creature.imageUrl || undefined,
    armorClass: Number(creature.armorClass) || null,
    hpCurrent: Number(creature.hitPoints) || null,
    hpMax: Number(creature.hitPoints) || null,
    conditions: [],
    addedAt: new Date(),
  }));
}

const lairName = (plan: LairPlan) => plan.title || 'Guarida';

/** La guarida como una fila más del orden: ni vida, ni CA; solo cuándo actúa en la ronda que sea. */
function fromLair(plan: LairPlan, round: number): Participant {
  const { initiative, fromRound, laterInitiative } = plan;
  const lair = { initiative, fromRound, laterInitiative };
  return {
    id: randomUUID(), kind: 'lair', name: lairName(plan), initiative: lairInitiativeAt(lair, round), initiativeMethod: 'auto', dexMod: LAIR_DEX_MOD,
    lair, armorClass: null, hpCurrent: null, hpMax: null, conditions: [], addedAt: new Date(),
  };
}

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
      await this.mutate(gd.activeEncounterId, user, { masterOnly: false }, async (enc) => {
        if (enc.participants.some((x) => x.gamePlayerId === player.id)) return [];
        const p = fromPlayer(player);
        enc.participants.push(p);
        await this.enter(enc, [p]);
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
      // Los de antes de que se guardara quién ha jugado: se deduce, antes de que nadie toque el orden.
      enc.playedIds ??= playedByPosition(enc.order, enc.currentId);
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

  private requireCombat(enc: Encounter): void {
    if (phaseOf(enc) !== 'combat') throw new ConflictException('El combate aún no ha empezado.');
  }

  /** El encuentro como lo puede ver quien pregunta: entero, el máster; los demás, lo de la mesa. */
  async forUser(enc: EncounterDocument, user: AuthenticatedUser) {
    const gd = await this.gameDays.get(enc.gameDayId);
    return this.gameDays.isMaster(gd, user) ? encounterForMaster(enc.toObject()) : encounterForTable(enc.toObject());
  }

  private participant(enc: EncounterDocument, id: string): Participant {
    const p = enc.participants.find((x) => x.id === id);
    if (!p) throw new NotFoundException('Ese participante no está en el encuentro.');
    return p;
  }

  // --- empezar ---------------------------------------------------------------------

  /** Improvisar uno con los que ya están en la mesa; a cada uno le toca dar su iniciativa. */
  async start(gameDayId: string, user: AuthenticatedUser, title?: string) {
    const gd = await this.gameDays.get(gameDayId);
    this.gameDays.requireMaster(gd, user);
    this.gameDays.requireOpen(gd);
    return this.create(gd, user, { title: (title || '').trim() }, []);
  }

  /**
   * «Abrir sala» de un encuentro preparado en la aventura. Entran solos los personajes del
   * grupo, conectados o no, y las criaturas del bloque; la guarida, en su iniciativa; las notas
   * y los tesoros se copian, y a partir de aquí son los de esta sala. Pulsarlo otra vez lleva a
   * la que ya está abierta.
   */
  async openRoom(campaignId: string, blockId: string, user: AuthenticatedUser): Promise<{ gameDayId: string; encounterId: string; missingCreatures: number; treasuresClosed: boolean }> {
    const campaign = await this.gameDays.campaignOfMaster(campaignId, user);
    const found = findEncounterBlock(campaign, blockId);
    if (!found) throw new NotFoundException('Ese encuentro no está en la campaña. Guarda los cambios de la aventura y vuelve a intentarlo.');
    const { block, adventureTitle } = found;

    const already = await this.gameDays.openForCampaign(campaignId);
    if (already?.activeEncounterId) {
      const active = await this.gameDays.encounterDoc(already.activeEncounterId);
      if (active?.blockId === blockId) return { gameDayId: String(already._id), encounterId: String(active._id), missingCreatures: 0, treasuresClosed: false };
      throw new ConflictException(`Hay otro encuentro en marcha${active?.title ? ` («${active.title}»)` : ''}. Termínalo antes de abrir este.`);
    }
    const gameDayId = String(already?._id ?? (await this.gameDays.open(campaignId, user))._id);
    const gd = await this.gameDays.seatParty(gameDayId, campaign.playerCharacterIds ?? []);

    const extras: Participant[] = [];
    let missingCreatures = 0;
    for (const ref of block.creatures ?? []) {
      const creature = await this.creatures.findOne(ref.creatureId, user.userId).catch(() => null);
      if (!creature) missingCreatures += ref.quantity;
      else extras.push(...fromCreature(creature, ref.creatureId, Math.min(20, ref.quantity), extras.map((p) => p.name), false));
    }
    if (block.lair) extras.push(fromLair(block.lair, 0));
    const { treasures, treasuresClosed } = await this.treasuresFor(campaignId, block);
    const enc = await this.create(gd, user, {
      title: block.title || 'Encuentro',
      blockId,
      adventureTitle,
      campaignTitle: campaign.title,
      lair: block.lair ?? null,
      notes: (block.encounterNotes ?? []).map(({ id, text }) => ({ id, text })),
      treasures,
    }, extras);
    const encounterId = String(enc._id);
    this.gameDays.announceRoom(gd, encounterId, enc.title, campaign.title);
    return { gameDayId, encounterId, missingCreatures, treasuresClosed };
  }

  /**
   * Un encuentro terminado no vuelve a ofrecer sus tesoros. Si lo que se cerró fue la partida,
   * con el encuentro a medias, sale lo que quedaba por dar.
   */
  private async treasuresFor(campaignId: string, block: EventBlock): Promise<{ treasures: EncounterTreasure[]; treasuresClosed: boolean }> {
    const model = this.gameDays.encounterModel();
    if (await model.exists({ campaignId, blockId: block.id, treasuresClosed: true })) return { treasures: [], treasuresClosed: true };
    const fresh = await this.gameDays.treasuresOf(block);
    const before = await model.findOne({ campaignId, blockId: block.id }).sort({ startedAt: -1 }).select('+treasures').lean().exec();
    return { treasures: carryOver(fresh, (before?.treasures ?? []) as EncounterTreasure[]), treasuresClosed: false };
  }

  private async create(gd: GameDayDocument, user: AuthenticatedUser, data: Pick<Encounter, 'title'> & Partial<Encounter>, extras: Participant[]) {
    const gameDayId = String(gd._id);
    if (gd.activeEncounterId) throw new ConflictException('Ya hay un encuentro en marcha en esta partida.');
    const model = this.gameDays.encounterModel();
    const participants = [...gd.players.map(fromPlayer), ...extras];
    const enc = await model.create({
      gameDayId,
      campaignId: gd.campaignId,
      ...data,
      status: 'active',
      participants,
      order: autoOrder(participants.map(entryOf)),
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
    // Releído, y no `enc`: el recién creado lleva dentro lo del máster.
    return encounterForMaster((await this.gameDays.encounterDoc(id))!.toObject());
  }

  // --- iniciativa ------------------------------------------------------------------

  /**
   * Dar la iniciativa. El jugador da la de su personaje; el máster, la de cualquiera.
   * Se guarda el número y si se tiró en la app o se escribió; los dados no.
   */
  async setInitiative(encounterId: string, user: AuthenticatedUser, participantId: string, value: number, method: 'rolled' | 'typed', dexMod?: number) {
    return this.mutate(encounterId, user, { masterOnly: false }, async (enc, gd) => {
      const p = this.participant(enc, participantId);
      const master = this.gameDays.isMaster(gd, user);
      if (!master && !(p.kind === 'character' && p.userId === user.userId)) {
        throw new ForbiddenException('Solo puedes dar la iniciativa de tu personaje.');
      }
      if (p.lair) {
        // La guarida tiene iniciativa fija: se cambia la de la ronda en la que se está.
        const later = p.lair.fromRound != null && p.lair.laterInitiative != null && enc.round >= p.lair.fromRound;
        p.lair = { ...p.lair, ...(later ? { laterInitiative: value } : { initiative: value }) };
        await this.giveInitiative(enc, p, lairInitiativeAt(p.lair, enc.round));
      } else {
        await this.giveInitiative(enc, p, value, dexMod);
      }
      p.initiativeMethod = method;
      enc.markModified('participants');
      return [{ type: 'initiative-set', participantId: p.id, participantName: p.name, data: { value, method, midCombat: enc.round >= 1 } }];
    });
  }

  /** Ponerle iniciativa a quien sea: si es la primera, entra en el orden; si no, se mueve ya o en la ronda siguiente. */
  private async giveInitiative(enc: EncounterDocument, p: Participant, initiative: number, dexMod = p.dexMod): Promise<void> {
    const same = p.initiative === initiative && p.dexMod === dexMod;
    const first = p.initiative === null;
    p.dexMod = dexMod;
    p.nextInitiative = null;
    if (same) return;
    const order = first ? enc.order : moveByInitiative(turnOf(enc), { ...entryOf(p), initiative }, await this.standing(enc));
    if (!order) {
      if (!p.lair) p.nextInitiative = initiative;
      return;
    }
    p.initiative = initiative;
    enc.order = order;
    if (first) await this.enter(enc, [p]);
  }

  /** Mete en el orden, de uno en uno, a quien acaba de llegar o de dar su primera iniciativa. Ya tienen que ser participantes. */
  private async enter(enc: EncounterDocument, arriving: Participant[]): Promise<void> {
    const byId = await this.standing(enc);
    for (const p of arriving) byId.set(p.id, { ...entryOf(p), initiative: null });
    for (const p of arriving) {
      byId.set(p.id, entryOf(p));
      applyTurn(enc, enterTurns(turnOf(enc), entryOf(p), byId));
    }
  }

  /** «Tirar iniciativas»: las criaturas que no la tengan. Lo que el máster ya haya escrito a mano se queda. */
  async rollInitiatives(encounterId: string, user: AuthenticatedUser) {
    return this.mutate(encounterId, user, { masterOnly: true }, (enc) => this.rollCreatures(enc, user));
  }

  private async rollCreatures(enc: EncounterDocument, user: AuthenticatedUser): Promise<LogDraft[]> {
    const waiting = enc.participants.filter((p) => p.kind === 'creature' && p.initiative === null);
    const known = new Map<string, Bestiary | null>();
    for (const id of new Set(waiting.flatMap((p) => p.creatureId ?? []))) known.set(id, await this.creatures.findOne(id, user.userId).catch(() => null));
    for (const p of waiting) {
      const creature = known.get(p.creatureId ?? '');
      // Si ya no está en el bestiario, con la Destreza que tenía al entrar.
      p.initiative = creature ? rollFor(creature) : rollD20() + (p.dexMod ?? 0);
      p.initiativeMethod = 'auto';
    }
    await this.enter(enc, waiting);
    return waiting.map((p) => ({ type: 'initiative-set' as const, participantId: p.id, participantName: p.name, data: { value: p.initiative, method: 'auto' } }));
  }

  // --- meter participantes ---------------------------------------------------------

  /** Criaturas del bestiario, con su iniciativa tirada a partir de su Destreza. */
  async addCreatures(encounterId: string, user: AuthenticatedUser, creatureId: string, count = 1) {
    const creature = await this.creatures.findOne(creatureId, user.userId);
    return this.mutate(encounterId, user, { masterOnly: true }, async (enc) => {
      const drafts: LogDraft[] = [];
      const arriving = fromCreature(creature, creatureId, count, enc.participants.map((x) => x.name), true);
      enc.participants.push(...arriving);
      await this.enter(enc, arriving);
      for (const p of arriving) {
        drafts.push({ type: 'participant-added', participantId: p.id, participantName: p.name, data: { kind: 'creature', creatureId, midCombat: enc.round >= 1 } });
        drafts.push({ type: 'initiative-set', participantId: p.id, participantName: p.name, data: { value: p.initiative, method: 'auto' } });
      }
      return drafts;
    });
  }

  /** Un nombre y, si se quiere, iniciativa, CA y PG. Para lo que no es ficha ni bestiario. */
  async addManual(encounterId: string, user: AuthenticatedUser, dto: { name: string; initiative?: number; dexMod?: number; armorClass?: number; hpMax?: number }) {
    return this.mutate(encounterId, user, { masterOnly: true }, async (enc) => {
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
      await this.enter(enc, [p]);
      const drafts: LogDraft[] = [{ type: 'participant-added', participantId: p.id, participantName: p.name, data: { kind: 'manual', midCombat: enc.round >= 1 } }];
      if (p.initiative !== null) drafts.push({ type: 'initiative-set', participantId: p.id, participantName: p.name, data: { value: p.initiative, method: 'typed' } });
      return drafts;
    });
  }

  // --- orden -----------------------------------------------------------------------

  /** El máster reordena a mano (arrastrando). Ese orden manda sobre el automático; el turno no se mueve de quien lo tiene. */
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

  /**
   * Quién juega turno ahora mismo. A una criatura a 0 se la salta. A un personaje a 0, no: en su
   * turno tira la salvación contra muerte. Solo se le salta si ya ha muerto, y eso lo sabe su ficha.
   */
  private async standing(enc: EncounterDocument): Promise<Map<string, OrderEntry>> {
    const dead = await this.gameDays.sheetsDead(enc.participants.flatMap((p) => (p.kind === 'character' && p.sheetId ? [p.sheetId] : [])));
    return new Map(enc.participants.map((p) => [p.id, { ...entryOf(p), down: p.kind === 'character' ? !!p.sheetId && dead.has(p.sheetId) : p.hpCurrent === 0 }]));
  }

  /**
   * Volver a tirar iniciativas: se borran todas menos la de la guarida, que es fija. La vida y
   * los estados no se tocan.
   */
  async restart(encounterId: string, user: AuthenticatedUser) {
    return this.mutate(encounterId, user, { masterOnly: true }, (enc) => {
      this.requireCombat(enc);
      enc.round = 0;
      enc.currentId = null;
      enc.playedIds = [];
      enc.combatStartedAt = undefined;
      for (const p of enc.participants) {
        p.initiative = p.lair ? lairInitiativeAt(p.lair, 1) : null;
        p.nextInitiative = null;
        if (!p.lair) p.initiativeMethod = null;
      }
      const byId = byIdOf(enc);
      enc.order = autoOrder(enc.order.flatMap((id) => byId.get(id) ?? []));
      enc.markModified('participants');
      return [{ type: 'encounter-restarted' }];
    });
  }

  /** «Empezar la partida». Quien falte por tirar entra en el orden cuando la dé; las criaturas no esperan a nadie. */
  async startCombat(encounterId: string, user: AuthenticatedUser) {
    return this.mutate(encounterId, user, { masterOnly: true }, async (enc) => {
      if (phaseOf(enc) === 'combat') throw new ConflictException('El combate ya ha empezado.');
      const rolled = await this.rollCreatures(enc, user);
      applyTurn(enc, startCombat(turnOf(enc), await this.standing(enc)));
      enc.combatStartedAt = new Date();
      return [...rolled, { type: 'combat-started', data: { round: 1 } }, { type: 'round-started', data: { round: 1 } }];
    });
  }

  async next(encounterId: string, user: AuthenticatedUser) {
    return this.mutate(encounterId, user, { masterOnly: true }, async (enc) => {
      this.requireCombat(enc);
      const before = enc.round;
      applyTurn(enc, nextTurn(turnOf(enc), await this.standing(enc)));
      return enc.round !== before ? [{ type: 'round-started', data: { round: enc.round } }] : [];
    });
  }

  async previous(encounterId: string, user: AuthenticatedUser) {
    return this.mutate(encounterId, user, { masterOnly: true }, async (enc) => {
      this.requireCombat(enc);
      applyTurn(enc, previousTurn(turnOf(enc), await this.standing(enc)));
      return [];
    });
  }

  /** Quitar a alguien (ha muerto, ha huido) sin descolocar el turno. */
  async remove(encounterId: string, user: AuthenticatedUser, participantId: string) {
    return this.mutate(encounterId, user, { masterOnly: true }, async (enc) => {
      const p = this.participant(enc, participantId);
      const before = enc.round;
      applyTurn(enc, removeFromTurns(turnOf(enc), participantId, await this.standing(enc)));
      enc.participants = enc.participants.filter((x) => x.id !== participantId);
      if (p.kind === 'creature') enc.gone = [...(enc.gone ?? []), { id: p.id, name: p.name, creatureId: p.creatureId, down: p.hpCurrent === 0 }];
      const drafts: LogDraft[] = [{ type: 'participant-removed', participantId: p.id, participantName: p.name, data: { kind: p.kind, round: before } }];
      if (enc.round !== before) drafts.push({ type: 'round-started', data: { round: enc.round } });
      return drafts;
    });
  }

  // --- vida y estados ---------------------------------------------------------------

  /**
   * La ficha de un personaje del encuentro, para escribir en ella. Aquí solo se comprueba que
   * el encuentro admite cambios; si este usuario puede tocar esa ficha lo dice canWriteSheet.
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
   * Mientras se tiran iniciativas no se toca: ni se ve, ni puede salir por el registro.
   */
  async changeHp(encounterId: string, user: AuthenticatedUser, participantId: string, delta: number, sheetRules?: SheetHpRulesDto, roll?: HpRollDto) {
    const rolled = roll ? { roll: { expression: roll.expression, dice: roll.dice } } : {};
    const target = await this.sheetTarget(encounterId, participantId);
    if (target) {
      this.requireCombat(target.enc);
      if (!sheetRules) throw new BadRequestException('Faltan los Puntos de Golpe máximos de la ficha.');
      const { before, after } = await this.sheetOrders.changeHp(target.p.sheetId!, user, delta, sheetRules);
      if (delta !== 0) {
        await this.logSheet(target.enc, user, target.p, [
          { type: delta < 0 ? 'damage' : 'healing', data: { amount: Math.abs(delta), before: before.hpCurrent, after: after.hpCurrent, max: sheetRules.hpMax, kind: 'character', ...rolled } },
        ]);
      }
      return target.enc;
    }
    return this.mutate(encounterId, user, { masterOnly: true }, (enc) => {
      this.requireCombat(enc);
      const p = this.participant(enc, participantId);
      if (p.hpCurrent === null || p.hpMax === null) throw new BadRequestException('Este participante no tiene Puntos de Golpe.');
      if (delta === 0) return [];
      const before = p.hpCurrent;
      p.hpCurrent = Math.max(0, Math.min(p.hpMax, before + delta));
      enc.markModified('participants');
      const amount = Math.abs(delta);
      return [{ type: delta < 0 ? 'damage' : 'healing', participantId: p.id, participantName: p.name, data: { amount, before, after: p.hpCurrent, max: p.hpMax, ...rolled } }];
    });
  }

  /** En un personaje `add` y `remove` son slugs, como los guarda su ficha; en el resto, el nombre. `label` es para el registro. */
  async changeCondition(encounterId: string, user: AuthenticatedUser, participantId: string, add?: string, remove?: string, label?: string) {
    const target = await this.sheetTarget(encounterId, participantId);
    if (target) {
      const { added, removed } = await this.sheetOrders.changeCondition(target.p.sheetId!, user, add?.trim(), remove?.trim());
      const drafts: Pick<LogDraft, 'type' | 'data'>[] = [];
      if (added) drafts.push({ type: 'condition-added', data: { condition: label || added } });
      if (removed) drafts.push({ type: 'condition-removed', data: { condition: label || removed } });
      await this.logSheet(target.enc, user, target.p, drafts);
      return target.enc;
    }
    return this.mutate(encounterId, user, { masterOnly: true }, (enc) => {
      const p = this.participant(enc, participantId);
      if (p.kind === 'lair') throw new BadRequestException('Una guarida no tiene estados.');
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

  // --- lo del máster: guarida, notas y tesoros ----------------------------------------

  /** El encuentro si quien pregunta es su máster; si no, 403. `writing`: además, que siga en marcha. */
  private async asMaster(encounterId: string, user: AuthenticatedUser, writing: boolean): Promise<EncounterDocument> {
    const enc = await this.gameDays.encounterDoc(encounterId);
    if (!enc) throw new NotFoundException('Encuentro no encontrado');
    const gd = await this.gameDays.get(enc.gameDayId);
    this.gameDays.requireMaster(gd, user);
    if (writing) {
      this.gameDays.requireOpen(gd);
      if (enc.status !== 'active') throw new ConflictException('El encuentro ya ha terminado.');
    }
    return enc;
  }

  async master(encounterId: string, user: AuthenticatedUser) {
    await this.asMaster(encounterId, user, false);
    const doc = await this.gameDays.encounterModel().findById(encounterId).select('+lair +notes +treasures').lean().exec();
    return { encounterId, lair: doc?.lair ?? null, notes: doc?.notes ?? [], treasures: doc?.treasures ?? [] };
  }

  /**
   * La guarida de esta sala: ponerla, cambiarla o quitarla cuando sea. El bloque de la aventura
   * no se toca, igual que con las notas y los tesoros. Lo que hace no sale en el registro.
   */
  async setLair(encounterId: string, user: AuthenticatedUser, dto: LairPlanDto | null) {
    const plan = normalizeLair(dto);
    const enc = await this.mutate(encounterId, user, { masterOnly: true }, async (e) => {
      e.lair = plan;
      const p = e.participants.find((x) => x.kind === 'lair');
      if (!plan) {
        if (!p) return [];
        const before = e.round;
        applyTurn(e, removeFromTurns(turnOf(e), p.id, await this.standing(e)));
        e.participants = e.participants.filter((x) => x.id !== p.id);
        const drafts: LogDraft[] = [{ type: 'participant-removed', participantId: p.id, participantName: p.name, data: { kind: 'lair', round: before } }];
        if (e.round !== before) drafts.push({ type: 'round-started', data: { round: e.round } });
        return drafts;
      }
      const fresh = fromLair(plan, e.round);
      if (!p) {
        e.participants.push(fresh);
        await this.enter(e, [fresh]);
        return [{ type: 'participant-added', participantId: fresh.id, participantName: fresh.name, data: { kind: 'lair', midCombat: phaseOf(e) === 'combat' } }];
      }
      // Cambiar el texto no la mueve de donde el máster la haya arrastrado; cambiar cuándo actúa, sí.
      p.name = fresh.name;
      p.lair = fresh.lair;
      await this.giveInitiative(e, p, fresh.initiative!);
      e.markModified('participants');
      return [];
    });
    this.gameDays.masterChanged(enc.gameDayId, encounterId);
    return this.master(encounterId, user);
  }

  async addNote(encounterId: string, user: AuthenticatedUser, text: string) {
    const enc = await this.asMaster(encounterId, user, true);
    await this.gameDays.encounterModel().updateOne({ _id: encounterId }, { $push: { notes: { id: randomUUID(), text: text.trim() } } }).exec();
    this.gameDays.masterChanged(enc.gameDayId, encounterId);
    return this.master(encounterId, user);
  }

  async removeNote(encounterId: string, user: AuthenticatedUser, noteId: string) {
    const enc = await this.asMaster(encounterId, user, true);
    await this.gameDays.encounterModel().updateOne({ _id: encounterId }, { $pull: { notes: { id: noteId } } }).exec();
    this.gameDays.masterChanged(enc.gameDayId, encounterId);
    return this.master(encounterId, user);
  }

  /**
   * «Esta espada va para Pepe». Primero se aparta del montón (dos clics no lo dan dos veces) y
   * luego entra en la ficha por la orden de recibir objeto, que pregunta a canWriteSheet;
   * si no puede entrar, vuelve al montón. A quien juega con ficha de papel solo se le apunta.
   */
  async giveTreasure(encounterId: string, user: AuthenticatedUser, treasureId: string, participantId: string, quantity?: number) {
    const enc = await this.asMaster(encounterId, user, true);
    const p = this.participant(enc, participantId);
    if (p.kind !== 'character' && p.kind !== 'manual') throw new BadRequestException('Los tesoros se dan a un jugador.');
    const model = this.gameDays.encounterModel();
    const doc = await model.findById(encounterId).select('+treasures').lean().exec();
    const t = ((doc?.treasures ?? []) as EncounterTreasure[]).find((x) => x.id === treasureId);
    if (!t) throw new NotFoundException('Ese tesoro no está en el encuentro.');
    const n = quantity ?? t.left;
    if (n < 1 || n > t.left) throw new ConflictException(t.left ? `Solo quedan ${t.left}.` : 'Ese tesoro ya está dado.');
    const given = { name: p.name, quantity: n, at: new Date() };
    const taken = await model.updateOne(
      { _id: encounterId, status: 'active', treasures: { $elemMatch: { id: treasureId, left: { $gte: n } } } },
      { $inc: { 'treasures.$.left': -n }, $push: { 'treasures.$.given': given } },
    ).exec();
    if (taken.modifiedCount !== 1) throw new ConflictException('Ese tesoro se acaba de dar.');
    if (p.sheetId) {
      try {
        await this.sheetOrders.receive(p.sheetId, user, t.kind === 'gold' ? { po: n } : { itemSlug: t.itemSlug, name: t.name, quantity: n, notes: t.notes || undefined });
      } catch (e) {
        await model.updateOne({ _id: encounterId, 'treasures.id': treasureId }, { $inc: { 'treasures.$.left': n }, $pull: { 'treasures.$.given': { at: given.at } } } as never).exec();
        throw e;
      }
    }
    await this.logSheet(enc, user, p, [{ type: 'treasure-given', data: { name: t.name, kind: t.kind, quantity: n } }]);
    this.gameDays.masterChanged(enc.gameDayId, encounterId);
    return this.master(encounterId, user);
  }

  // --- terminar --------------------------------------------------------------------

  /**
   * El reparto que se propone: cada criatura con los PX de su valor de desafío y si ha caído, y
   * los personajes que estaban. No reparte nada: las cifras finales las manda el máster al terminar.
   */
  async xpProposal(encounterId: string, user: AuthenticatedUser) {
    const enc = await this.asMaster(encounterId, user, false);
    const here = enc.participants.filter((p) => p.kind === 'creature' || (p.kind === 'manual' && !p.gamePlayerId));
    const all = [...here.map((p) => ({ id: p.id, name: p.name, creatureId: p.creatureId, down: p.hpCurrent === 0 })), ...(enc.gone ?? [])];
    const known = new Map<string, { xp: number; challengeRating?: string } | null>();
    for (const id of new Set(all.flatMap((c) => (c.creatureId ? [c.creatureId] : [])))) known.set(id, await this.creatures.findOne(id, user.userId).catch(() => null));
    return {
      encounterId,
      creatures: all.map(({ id, name, creatureId, down }) => {
        const c = creatureId ? known.get(creatureId) : null;
        // Por qué da 0, si da 0: que se vea al repartir y no después.
        const without = !creatureId ? 'manual' : !c ? 'deleted' : !hasChallenge(c.challengeRating) ? 'no-challenge' : null;
        return { id, name, defeated: down, xp: c?.xp ?? 0, without };
      }),
      characters: enc.participants.filter((p) => this.earnsXp(p)).map((p) => ({ id: p.id, name: p.name, hasSheet: !!p.sheetId })),
    };
  }

  /** Los personajes de la mesa, también quien juega con ficha de papel. */
  private earnsXp(p: Participant): boolean {
    return p.kind === 'character' || (p.kind === 'manual' && !!p.gamePlayerId);
  }

  /**
   * Terminar lo cierra: lo repartido queda en el registro, los tesoros no se vuelven a ofrecer y
   * la experiencia entra en las fichas. Solo reparte quien consigue cerrarlo, así que dos clics
   * no la dan dos veces. La que no entre en una ficha se dice por su nombre (`xpFailed`).
   */
  async end(encounterId: string, user: AuthenticatedUser, summary?: string, xp: { participantId: string; amount: number }[] = []) {
    const enc = await this.mutate(encounterId, user, { masterOnly: true }, (e) => {
      if (new Set(xp.map((x) => x.participantId)).size !== xp.length) throw new BadRequestException('Hay alguien repetido en el reparto.');
      if (xp.some((x) => !this.earnsXp(this.participant(e, x.participantId)))) throw new BadRequestException('La experiencia es para los personajes.');
      e.status = 'ended';
      e.endedAt = new Date();
      e.treasuresClosed = true;
      e.summary = (summary || '').trim();
      return [{ type: 'encounter-ended', data: { round: e.round, summary: e.summary } }];
    }).catch((err) => {
      // mutate se niega con encuentros ya terminados; aquí eso solo significa que ya estaba.
      if (err instanceof ConflictException) return null;
      throw err;
    });
    const xpFailed = enc ? await this.settle(enc, user, xp) : [];
    const doc = enc ?? (await this.gameDays.encounterDoc(encounterId));
    if (!doc) throw new NotFoundException('Encuentro no encontrado');
    await this.gameDays.releaseActiveEncounter(doc.gameDayId, encounterId);
    await this.gameDays.broadcast(doc.gameDayId);
    return { ...encounterForMaster(doc.toObject()), xpFailed };
  }

  private async settle(enc: EncounterDocument, user: AuthenticatedUser, xp: { participantId: string; amount: number }[]): Promise<string[]> {
    const encounterId = String(enc._id);
    const drafts: LogDraft[] = [];
    const doc = await this.gameDays.encounterModel().findById(encounterId).select('+treasures').lean().exec();
    const given = givenSummary((doc?.treasures ?? []) as EncounterTreasure[]);
    if (given.length) drafts.push({ type: 'treasures-closed', encounterId, data: { given } });

    const shares: { name: string; amount: number }[] = [];
    const failed: string[] = [];
    for (const { participantId, amount } of xp.filter((x) => x.amount > 0)) {
      const p = this.participant(enc, participantId);
      try {
        if (p.sheetId) await this.sheetOrders.addExperience(p.sheetId, user, amount);
        shares.push({ name: p.name, amount });
      } catch {
        failed.push(p.name);
      }
    }
    if (shares.length) drafts.push({ type: 'xp-awarded', encounterId, data: { shares } });
    await this.gameDays.writeLog(enc.gameDayId, user, drafts);
    return failed;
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
