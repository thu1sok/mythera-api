import { ConflictException, ForbiddenException, Injectable, NotFoundException, OnModuleInit } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { randomUUID } from 'crypto';
import { AuthenticatedUser } from '../auth/active-user';
import { CompendiumItem } from '../schema/wiki/compendium/compendium-item.schema';
import { Campaign, EventBlock } from '../schema/campaigns/campaign.schema';
import { Character } from '../schema/wiki/character.schema';
import { CharacterSheet } from '../schema/wiki/character-sheet.schema';
import { GameDay, GameDayDocument, GamePlayer } from '../schema/game-days/game-day.schema';
import { Encounter, EncounterDocument, EncounterTreasure } from '../schema/game-days/encounter.schema';
import { GameChatMessage, GameLogEntry, GameLogType } from '../schema/game-days/game-log.schema';
import { RealtimeService } from '../realtime/realtime.service';
import { SheetChangesService } from '../realtime/sheet-changes.service';
import { SheetPermissionsService } from '../sheet-permissions/sheet-permissions.service';
import { encounterForMaster, encounterForTable, logEntryForTable } from './table-view';
import { PartyMovesService } from '../realtime/party-moves.service';

export const displayName = (u: AuthenticatedUser) => u.displayName || u.username;

export interface LogDraft {
  type: GameLogType;
  encounterId?: string | null;
  participantId?: string;
  participantName?: string;
  data?: Record<string, unknown>;
  text?: string;
}

const today = () => new Date().toISOString().slice(0, 10);

/**
 * La partida del día: abrirla, unirse, verla y cerrarla; además el chat y el registro, que
 * cuelgan de ella. Todo queda en Mongo antes de salir por el socket.
 */
@Injectable()
export class GameDaysService implements OnModuleInit {
  constructor(
    @InjectModel(GameDay.name) private readonly gameDays: Model<GameDay>,
    @InjectModel(Encounter.name) private readonly encounters: Model<Encounter>,
    @InjectModel(GameLogEntry.name) private readonly log: Model<GameLogEntry>,
    @InjectModel(GameChatMessage.name) private readonly chat: Model<GameChatMessage>,
    @InjectModel(Campaign.name) private readonly campaigns: Model<Campaign>,
    @InjectModel(Character.name) private readonly characters: Model<Character>,
    @InjectModel(CharacterSheet.name) private readonly sheets: Model<CharacterSheet>,
    @InjectModel(CompendiumItem.name) private readonly items: Model<CompendiumItem>,
    private readonly realtime: RealtimeService,
    private readonly sheetChanges: SheetChangesService,
    private readonly partyMoves: PartyMovesService,
    private readonly permissions: SheetPermissionsService,
  ) {}

  /**
   * Al arrancar no hay ningún socket: nadie está conectado. Render reinicia cuando quiere,
   * y sin esto quedaría gente marcada como conectada para siempre.
   */
  async onModuleInit(): Promise<void> {
    await this.gameDays.updateMany({ status: 'open', 'players.connected': true }, { $set: { 'players.$[p].connected': false } }, { arrayFilters: [{ 'p.connected': true }] }).exec();
    this.realtime.setPresenceListener({ onPresence: (g, u, c) => this.setPresence(g, u, c) });
    // La vida de los personajes en vivo: cuando un jugador guarda su ficha, avisa a su mesa.
    this.sheetChanges.subscribe(async (sheetId, change) => {
      const open = await this.gameDays.find({ status: 'open', 'players.sheetId': sheetId }, { _id: 1 }).lean().exec();
      for (const gd of open) this.realtime.toGameDay(String(gd._id), 'sheet:changed', { sheetId, ...(change ? { change } : {}) });
    });
    // El máster mueve al grupo desde su campaña: la mesa lo ve en el mapa.
    this.partyMoves.subscribe(async (campaignId) => {
      const open = await this.gameDays.findOne({ campaignId, status: 'open' }, { _id: 1 }).lean().exec();
      if (open) await this.broadcast(String(open._id));
    });
  }

  // --- lectura ---------------------------------------------------------------------

  async get(id: string): Promise<GameDayDocument> {
    if (!Types.ObjectId.isValid(id)) throw new NotFoundException('Partida no encontrada');
    const gd = await this.gameDays.findById(id).exec();
    if (!gd) throw new NotFoundException('Partida no encontrada');
    return gd;
  }

  /** Lo que el cliente lee al conectar y al reconectar: la partida, su encuentro y lo reciente. */
  async state(id: string, user: AuthenticatedUser) {
    const gd = await this.get(id);
    const [encounter, encounters, chat, party] = await Promise.all([
      gd.activeEncounterId ? this.encounters.findById(gd.activeEncounterId).lean().exec() : null,
      this.encounters.find({ gameDayId: id, status: 'ended' }, { participants: 0, order: 0, gone: 0 }).sort({ startedAt: 1 }).lean().exec(),
      this.chatPage(id),
      this.partyOf(gd),
    ]);
    return { gameDay: gd.toObject(), encounter: encounter && (this.isMaster(gd, user) ? encounterForMaster(encounter) : encounterForTable(encounter)), endedEncounters: encounters, chat, party };
  }

  /**
   * La casilla del grupo, y nada más de la campaña: la aventura y sus casillas son del máster.
   * En una partida cerrada no hay: la campaña ha seguido andando y sería la de hoy, no la de
   * aquella tarde.
   */
  private async partyOf(gd: Pick<GameDay, 'campaignId' | 'status'>): Promise<{ col: number; row: number } | null> {
    if (gd.status !== 'open' || !Types.ObjectId.isValid(gd.campaignId)) return null;
    const campaign = await this.campaigns.findById(gd.campaignId, { 'travelClock.partyPosition': 1 }).lean().exec();
    const pos = campaign?.travelClock?.partyPosition;
    return pos ? { col: pos.col, row: pos.row } : null;
  }

  async listForCampaign(campaignId: string) {
    return this.gameDays.find({ campaignId }, { players: 0 }).sort({ openedAt: -1 }).limit(100).lean().exec();
  }

  /**
   * Las partidas de todas las campañas que este usuario puede ver, para el menú y la lista:
   * las abiertas delante y luego la historia. Mismo criterio que los Arcos Narrativos: una
   * campaña en borrador solo la ve su dueño. De los que se sientan a la mesa sale lo justo
   * para saber quién es quién (y para que la ficha encuentre su partida).
   */
  async listForUser(user: AuthenticatedUser) {
    const campaigns = await this.campaigns
      .find({ $or: [{ status: { $ne: 'draft' } }, { ownerUserId: user.userId }] }, { title: 1, ownerUserId: 1 })
      .sort({ updatedAt: -1 })
      .lean()
      .exec();
    const campaignId = { $in: campaigns.map((c) => String(c._id)) };
    const fields = { campaignId: 1, ownerUserId: 1, ownerName: 1, date: 1, title: 1, status: 1, openedAt: 1, closedAt: 1, 'players.name': 1, 'players.userId': 1, 'players.sheetId': 1 };
    const [open, closed] = await Promise.all([
      this.gameDays.find({ campaignId, status: 'open' }, fields).sort({ openedAt: -1 }).lean().exec(),
      this.gameDays.find({ campaignId, status: 'closed' }, fields).sort({ openedAt: -1 }).limit(200).lean().exec(),
    ]);
    return {
      campaigns: campaigns.map((c) => ({ _id: String(c._id), title: c.title })),
      gameDays: [...open, ...closed],
    };
  }

  async openForCampaign(campaignId: string) {
    return this.gameDays.findOne({ campaignId, status: 'open' }).lean().exec();
  }

  // --- partida ---------------------------------------------------------------------

  isMaster(gd: GameDay, user: AuthenticatedUser): boolean {
    return gd.ownerUserId === user.userId;
  }

  requireMaster(gd: GameDay, user: AuthenticatedUser): void {
    if (!this.isMaster(gd, user)) throw new ForbiddenException('Solo el máster de la campaña puede hacer esto.');
  }

  requireOpen(gd: GameDay): void {
    if (gd.status !== 'open') throw new ConflictException('La partida está cerrada: ya no se escribe en ella.');
  }

  async open(campaignId: string, user: AuthenticatedUser, title?: string, date?: string) {
    if (!Types.ObjectId.isValid(campaignId)) throw new NotFoundException('Campaña no encontrada');
    const campaign = await this.campaigns.findById(campaignId, { ownerUserId: 1, title: 1 }).lean().exec();
    if (!campaign) throw new NotFoundException('Campaña no encontrada');
    if (campaign.ownerUserId !== user.userId) throw new ForbiddenException('Solo el máster de la campaña puede abrir partida.');
    if (await this.gameDays.exists({ campaignId, status: 'open' })) throw new ConflictException('Ya hay una partida abierta en esta campaña.');
    const now = new Date();
    const gd = await this.gameDays.create({
      campaignId,
      ownerUserId: user.userId,
      ownerName: displayName(user),
      date: date || today(),
      title: (title || '').trim(),
      status: 'open',
      players: [],
      activeEncounterId: null,
      openedAt: now,
    });
    const id = String(gd._id);
    await this.writeLog(id, user, [{ type: 'game-day-opened', data: { title: gd.title, date: gd.date } }]);
    this.realtime.toCampaign(campaignId, 'campaign:game-day', { campaignId, gameDayId: id, status: 'open', title: gd.title });
    return gd.toObject();
  }

  /** Con qué personajes puede sentarse quien pregunta (ver SheetPermissionsService.elegibles). */
  async joinOptions(id: string, user: AuthenticatedUser) {
    const gd = await this.get(id);
    const { linked, options } = await this.permissions.eligible(user, gd.campaignId);
    const withSheet = await this.sheets.find({ completed: true, characterId: { $in: options.map((o) => new Types.ObjectId(o.characterId)) } }, { characterId: 1 }).lean().exec();
    const ready = new Set(withSheet.map((s) => String(s.characterId)));
    return { linked, options: options.filter((o) => ready.has(o.characterId)) };
  }

  /**
   * Unirse con un personaje. Una vez por tarde: repetirlo devuelve lo que ya había. Quien
   * todavía no es ningún jugador lo queda siendo al elegir, y ya no se le vuelve a preguntar.
   */
  async join(id: string, user: AuthenticatedUser, characterId: string) {
    const gd = await this.get(id);
    this.requireOpen(gd);
    const mine = gd.players.find((p) => p.kind === 'user' && p.userId === user.userId);
    if (mine) {
      if (mine.characterId === characterId) return gd.toObject();
      throw new ConflictException(`Ya estás en la partida con ${mine.name}.`);
    }
    const seat = gd.players.find((p) => p.characterId === characterId);
    if (seat?.userId) throw new ConflictException('Ese personaje ya está en la mesa con otro jugador.');
    const character = await this.characters.findById(characterId, { characterName: 1, imageUrl: 1 }).lean().exec();
    if (!character) throw new NotFoundException('Personaje no encontrado');
    await this.permissions.claim(user, characterId, gd.campaignId);
    if (seat) return this.takeSeat(gd, user, characterId);
    const sheet = await this.sheets.findOne({ characterId: new Types.ObjectId(characterId) }, { _id: 1 }).lean().exec();
    const player: GamePlayer = {
      id: randomUUID(),
      kind: 'user',
      name: (character as { characterName?: string }).characterName || 'Personaje',
      userId: user.userId,
      userName: displayName(user),
      characterId,
      sheetId: sheet ? String(sheet._id) : undefined,
      imageUrl: (character as { imageUrl?: string }).imageUrl || undefined,
      connected: await this.realtime.isUserInGameDay(id, user.userId),
      joinedAt: new Date(),
    };
    return this.addPlayer(gd, user, player);
  }

  /** El personaje ya estaba en la mesa desde que se abrió la sala: solo falta decir de quién es. */
  private async takeSeat(gd: GameDayDocument, user: AuthenticatedUser, characterId: string) {
    const id = String(gd._id);
    const connected = await this.realtime.isUserInGameDay(id, user.userId);
    const updated = await this.gameDays.findOneAndUpdate(
      { _id: id, status: 'open', players: { $elemMatch: { characterId, userId: { $in: [null, ''] } } } },
      { $set: { 'players.$.userId': user.userId, 'players.$.userName': displayName(user), 'players.$.connected': connected } },
      { new: true },
    ).exec();
    if (!updated) throw new ConflictException('Ese personaje ya está en la mesa con otro jugador.');
    await this.setParticipantUser(gd.activeEncounterId, characterId, user.userId);
    const seat = updated.players.find((p) => p.characterId === characterId);
    await this.writeLog(id, user, [{ type: 'player-joined', participantName: seat?.name, data: { kind: 'user', characterId, userName: displayName(user) } }]);
    await this.broadcast(id);
    this.realtime.toCampaign(gd.campaignId, 'campaign:game-day', { campaignId: gd.campaignId, gameDayId: id, status: 'open', title: gd.title });
    return updated.toObject();
  }

  /** `__v`: el encuentro se guarda con control de versión, y un cambio a medias tiene que enterarse de este. */
  private async setParticipantUser(encounterId: string | null, characterId: string, userId: string | null): Promise<void> {
    if (!encounterId) return;
    const change = userId ? { $set: { 'participants.$[p].userId': userId } } : { $unset: { 'participants.$[p].userId': 1 } };
    await this.encounters.updateOne({ _id: encounterId, 'participants.characterId': characterId }, { ...change, $inc: { __v: 1 } }, { arrayFilters: [{ 'p.characterId': characterId }] }).exec();
  }

  // --- abrir la sala de un encuentro -------------------------------------------------

  async campaignOfMaster(campaignId: string, user: AuthenticatedUser) {
    const campaign = Types.ObjectId.isValid(campaignId) ? await this.campaigns.findById(campaignId, { ownerUserId: 1, title: 1, playerCharacterIds: 1, adventures: 1 }).lean().exec() : null;
    if (!campaign) throw new NotFoundException('Campaña no encontrada');
    if (campaign.ownerUserId !== user.userId) throw new ForbiddenException('Solo el máster de la campaña puede hacer esto.');
    return campaign;
  }

  /** Sienta a los personajes del grupo que falten, con o sin cuenta y estén o no conectados. */
  async seatParty(gameDayId: string, characterIds: string[]): Promise<GameDayDocument> {
    const ids = characterIds.filter((x) => Types.ObjectId.isValid(x));
    const [characters, sheets] = await Promise.all([
      this.characters.find({ _id: { $in: ids } }, { characterName: 1, imageUrl: 1 }).lean().exec(),
      this.sheets.find({ completed: true, characterId: { $in: ids.map((x) => new Types.ObjectId(x)) } }, { characterId: 1 }).lean().exec(),
    ]);
    const names = new Map(characters.map((c) => [String(c._id), c]));
    const sheetOf = new Map(sheets.map((s) => [String(s.characterId), String(s._id)]));
    for (const characterId of ids) {
      const c = names.get(characterId);
      if (!c) continue;
      const userId = (await this.permissions.ownerOf(characterId)) ?? undefined;
      const player: GamePlayer = {
        id: randomUUID(),
        kind: 'user',
        name: c.characterName || 'Personaje',
        ...(userId ? { userId } : {}),
        characterId,
        sheetId: sheetOf.get(characterId),
        imageUrl: (c as { imageUrl?: string }).imageUrl || undefined,
        connected: userId ? await this.realtime.isUserInGameDay(gameDayId, userId) : false,
        joinedAt: new Date(),
      };
      await this.gameDays.updateOne({ _id: gameDayId, status: 'open', 'players.characterId': { $ne: characterId } }, { $push: { players: player } }).exec();
    }
    return this.get(gameDayId);
  }

  /** Los tesoros de un bloque, con el nombre que tienen en el compendio. */
  async treasuresOf(block: Pick<EventBlock, 'goldAmount' | 'treasureItems' | 'looseTreasures'>): Promise<EncounterTreasure[]> {
    const refs = block.treasureItems ?? [];
    const items = await this.items.find({ $or: [{ _id: { $in: refs.map((r) => r.itemId).filter((x) => Types.ObjectId.isValid(x)) } }, { slug: { $in: refs.map((r) => r.itemSlug || r.itemId) } }] }, { name: 1, slug: 1 }).lean().exec();
    const rows: Omit<EncounterTreasure, 'id' | 'left' | 'given'>[] = refs.map((r) => {
      const item = items.find((i) => String(i._id) === r.itemId) ?? items.find((i) => i.slug === (r.itemSlug || r.itemId));
      return { kind: 'item', name: item?.name ?? r.itemSlug ?? r.itemId, itemSlug: item?.slug, quantity: r.quantity, notes: r.notes ?? '' };
    });
    for (const t of block.looseTreasures ?? []) rows.push({ kind: 'item', name: t.name, quantity: t.quantity, notes: t.notes ?? '' });
    if (block.goldAmount) rows.push({ kind: 'gold', name: 'Piezas de oro', quantity: block.goldAmount, notes: '' });
    return rows.map((r) => ({ ...r, id: randomUUID(), left: r.quantity, given: [] }));
  }

  /** A los jugadores de la sala, allí donde estén; y a quien mire la campaña, que hay partida. */
  announceRoom(gd: GameDayDocument, encounterId: string, title: string, campaignTitle: string): void {
    const gameDayId = String(gd._id);
    const users = new Set(gd.players.flatMap((p) => (p.userId && p.userId !== gd.ownerUserId ? [p.userId] : [])));
    for (const u of users) this.realtime.toUser(u, 'encounter:room-opened', { gameDayId, encounterId, title, campaignTitle });
    this.realtime.toCampaign(gd.campaignId, 'campaign:game-day', { campaignId: gd.campaignId, gameDayId, status: 'open', title: gd.title });
  }

  /** Algo de lo del máster ha cambiado. No dice qué: sus otras pestañas lo vuelven a pedir. */
  masterChanged(gameDayId: string, encounterId: string): void {
    this.realtime.toGameDay(gameDayId, 'encounter:master-changed', { encounterId });
  }

  /** De estas fichas, las de personajes muertos: tres salvaciones falladas o Agotamiento 6. A 0 no basta. */
  async sheetsDead(sheetIds: string[]): Promise<Set<string>> {
    const dead = await this.sheets.find({ _id: { $in: sheetIds }, $or: [{ 'state.deathSaves.failures': { $gte: 3 } }, { 'state.exhaustion': { $gte: 6 } }] }, { _id: 1 }).lean().exec();
    return new Set(dead.map((s) => String(s._id)));
  }

  // --- cuentas unidas a personajes ---------------------------------------------------

  links(campaignId: string, user: AuthenticatedUser) {
    return this.permissions.links(user, campaignId);
  }

  /** Deshacer un «¿qué personaje eres?» equivocado: suelta la cuenta y la levanta de las mesas abiertas. */
  async unlink(campaignId: string, characterId: string, user: AuthenticatedUser) {
    const { userId, userName, playerCharacterIds } = await this.permissions.unlink(user, characterId, campaignId);
    const open = await this.gameDays.find({ status: 'open', players: { $elemMatch: { userId, characterId: { $in: playerCharacterIds } } } }).exec();
    for (const gd of open) {
      const seats = gd.players.filter((p) => p.userId === userId && p.characterId && playerCharacterIds.includes(p.characterId));
      for (const seat of seats) {
        await this.gameDays.updateOne({ _id: gd._id }, { $unset: { 'players.$[p].userId': 1, 'players.$[p].userName': 1 }, $set: { 'players.$[p].connected': false } }, { arrayFilters: [{ 'p.id': seat.id }] }).exec();
        await this.setParticipantUser(gd.activeEncounterId, seat.characterId!, null);
      }
      await this.writeLog(String(gd._id), user, [{ type: 'player-unlinked', participantName: seats.map((s) => s.name).join(', '), data: { userName, characterId } }]);
      await this.broadcast(String(gd._id));
    }
    return this.links(campaignId, user);
  }

  /** El máster mete a alguien que no está conectado: un nombre suelto. */
  async addManualPlayer(id: string, user: AuthenticatedUser, name: string) {
    const gd = await this.get(id);
    this.requireMaster(gd, user);
    this.requireOpen(gd);
    const player: GamePlayer = { id: randomUUID(), kind: 'manual', name: name.trim(), connected: false, joinedAt: new Date() };
    return this.addPlayer(gd, user, player);
  }

  private async addPlayer(gd: GameDayDocument, user: AuthenticatedUser, player: GamePlayer) {
    const id = String(gd._id);
    const updated = await this.gameDays.findOneAndUpdate({ _id: id, status: 'open' }, { $push: { players: player } }, { new: true }).exec();
    if (!updated) throw new ConflictException('La partida está cerrada: ya no se escribe en ella.');
    await this.writeLog(id, user, [{ type: 'player-joined', participantName: player.name, data: { kind: player.kind, characterId: player.characterId ?? null, userName: player.userName ?? null } }]);
    this.joinHooks.forEach((h) => void h(updated, player, user));
    await this.broadcast(id);
    // También a quien no está en la sala: la ficha abierta en otra pantalla sabe así que está en la mesa.
    this.realtime.toCampaign(gd.campaignId, 'campaign:game-day', { campaignId: gd.campaignId, gameDayId: id, status: 'open', title: gd.title });
    return updated.toObject();
  }

  /** Lo que tiene que pasar cuando alguien se une (meterlo en el encuentro en marcha). */
  private readonly joinHooks: Array<(gd: GameDayDocument, p: GamePlayer, u: AuthenticatedUser) => Promise<void>> = [];
  onPlayerJoined(hook: (gd: GameDayDocument, p: GamePlayer, u: AuthenticatedUser) => Promise<void>): void {
    this.joinHooks.push(hook);
  }

  /** Cerrar la deja como historia. Si hay un encuentro en marcha, se termina con ella. */
  async close(id: string, user: AuthenticatedUser, endEncounter: (encounterId: string) => Promise<void>) {
    const gd = await this.get(id);
    this.requireMaster(gd, user);
    if (gd.status === 'closed') return gd.toObject();
    if (gd.activeEncounterId) await endEncounter(gd.activeEncounterId);
    const closed = await this.gameDays.findOneAndUpdate(
      { _id: id, status: 'open' },
      { $set: { status: 'closed', closedAt: new Date(), activeEncounterId: null, 'players.$[].connected': false } },
      { new: true },
    ).exec();
    await this.writeLog(id, user, [{ type: 'game-day-closed' }]);
    await this.broadcast(id);
    this.realtime.toCampaign(gd.campaignId, 'campaign:game-day', { campaignId: gd.campaignId, gameDayId: id, status: 'closed' });
    return (closed ?? gd).toObject();
  }

  // --- presencia -------------------------------------------------------------------

  async setPresence(gameDayId: string, userId: string, connected: boolean): Promise<void> {
    if (!Types.ObjectId.isValid(gameDayId)) return;
    const res = await this.gameDays.updateOne(
      { _id: gameDayId, status: 'open', players: { $elemMatch: { userId, connected: !connected } } },
      { $set: { 'players.$[p].connected': connected } },
      { arrayFilters: [{ 'p.userId': userId }] },
    ).exec();
    if (res.modifiedCount > 0) await this.broadcast(gameDayId);
  }

  // --- chat ------------------------------------------------------------------------

  async chatPage(gameDayId: string, before?: Date, limit = 50) {
    const q: Record<string, unknown> = { gameDayId };
    if (before) q['at'] = { $lt: before };
    const page = await this.chat.find(q).sort({ at: -1 }).limit(Math.min(Math.max(limit, 1), 200)).lean().exec();
    return page.reverse();
  }

  async say(id: string, user: AuthenticatedUser, text: string) {
    const gd = await this.get(id);
    this.requireOpen(gd);
    const msg = await this.chat.create({ gameDayId: id, userId: user.userId, authorName: displayName(user), text: text.trim(), at: new Date() });
    const out = msg.toObject();
    this.realtime.toGameDay(id, 'chat:message', out);
    return out;
  }

  // --- registro --------------------------------------------------------------------

  async writeLog(gameDayId: string, user: AuthenticatedUser | null, drafts: LogDraft[]): Promise<void> {
    if (drafts.length === 0) return;
    const at = Date.now();
    const docs = drafts.map((d, i) => ({
      gameDayId,
      encounterId: d.encounterId ?? null,
      type: d.type,
      actorUserId: user?.userId,
      actorName: user ? displayName(user) : undefined,
      participantId: d.participantId,
      participantName: d.participantName,
      data: d.data ?? {},
      text: d.text,
      // un milisegundo de diferencia para que el orden de inserción se conserve al leer
      at: new Date(at + i),
    }));
    const saved = await this.log.insertMany(docs);
    const entries = saved.map((s) => s.toObject());
    const owner = await this.gameDays.findById(gameDayId, { ownerUserId: 1 }).lean().exec();
    this.realtime.toGameDaySplit(gameDayId, owner?.ownerUserId ?? '', 'log:entries', entries, entries.map(logEntryForTable));
  }

  async logPage(gameDayId: string, user: AuthenticatedUser, encounterId?: string) {
    const master = this.isMaster(await this.get(gameDayId), user);
    const q: Record<string, unknown> = { gameDayId };
    if (encounterId) q['encounterId'] = encounterId;
    const entries = await this.log.find(q).sort({ at: 1 }).limit(5000).lean().exec();
    return master ? entries : entries.map(logEntryForTable);
  }

  async note(id: string, user: AuthenticatedUser, text: string) {
    const gd = await this.get(id);
    this.requireMaster(gd, user);
    this.requireOpen(gd);
    await this.writeLog(id, user, [{ type: 'note', encounterId: gd.activeEncounterId, text: text.trim() }]);
    return { ok: true };
  }

  // --- reparto ---------------------------------------------------------------------

  /** Tras cada cambio sale el estado entero: el cliente solo reemplaza, no fusiona. El del máster y el de la mesa no son el mismo. */
  async broadcast(gameDayId: string): Promise<void> {
    const gd = await this.gameDays.findById(gameDayId).lean().exec();
    if (!gd) return;
    const [encounter, party] = await Promise.all([
      gd.activeEncounterId ? this.encounters.findById(gd.activeEncounterId).lean().exec() : null,
      this.partyOf(gd),
    ]);
    this.realtime.toGameDaySplit(gameDayId, gd.ownerUserId, 'game-day:state', { gameDay: gd, encounter: encounter && encounterForMaster(encounter), party }, { gameDay: gd, encounter: encounter && encounterForTable(encounter), party });
  }

  /** Marca el encuentro activo solo si no hay otro: uno a la vez. */
  async claimActiveEncounter(gameDayId: string, encounterId: string): Promise<boolean> {
    const r = await this.gameDays.updateOne({ _id: gameDayId, status: 'open', activeEncounterId: null }, { $set: { activeEncounterId: encounterId } }).exec();
    return r.modifiedCount === 1;
  }

  async releaseActiveEncounter(gameDayId: string, encounterId: string): Promise<void> {
    await this.gameDays.updateOne({ _id: gameDayId, activeEncounterId: encounterId }, { $set: { activeEncounterId: null } }).exec();
  }

  encounterModel(): Model<Encounter> {
    return this.encounters;
  }

  encounterDoc(id: string): Promise<EncounterDocument | null> {
    return Types.ObjectId.isValid(id) ? this.encounters.findById(id).exec() : Promise.resolve(null);
  }
}
