import { ConflictException, ForbiddenException, Injectable, NotFoundException, OnModuleInit } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { randomUUID } from 'crypto';
import { AuthenticatedUser } from '../auth/active-user';
import { Campaign } from '../schema/campaigns/campaign.schema';
import { Character } from '../schema/wiki/character.schema';
import { CharacterSheet } from '../schema/wiki/character-sheet.schema';
import { GameDay, GameDayDocument, GamePlayer } from '../schema/game-days/game-day.schema';
import { Encounter, EncounterDocument } from '../schema/game-days/encounter.schema';
import { GameChatMessage, GameLogEntry, GameLogType } from '../schema/game-days/game-log.schema';
import { RealtimeService } from '../realtime/realtime.service';
import { SheetChangesService } from '../realtime/sheet-changes.service';
import { SheetPermissionsService } from '../sheet-permissions/sheet-permissions.service';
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
    private readonly realtime: RealtimeService,
    private readonly sheetChanges: SheetChangesService,
    private readonly partyMoves: PartyMovesService,
    private readonly permisos: SheetPermissionsService,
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
  async state(id: string) {
    const gd = await this.get(id);
    const [encounter, encounters, chat, party] = await Promise.all([
      gd.activeEncounterId ? this.encounters.findById(gd.activeEncounterId).lean().exec() : null,
      this.encounters.find({ gameDayId: id, status: 'ended' }, { participants: 0, order: 0 }).sort({ startedAt: 1 }).lean().exec(),
      this.chatPage(id),
      this.partyOf(gd),
    ]);
    return { gameDay: gd.toObject(), encounter, endedEncounters: encounters, chat, party };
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
    const { linked, options } = await this.permisos.elegibles(user, gd.campaignId);
    const conFicha = await this.sheets.find({ completed: true, characterId: { $in: options.map((o) => new Types.ObjectId(o.characterId)) } }, { characterId: 1 }).lean().exec();
    const listas = new Set(conFicha.map((s) => String(s.characterId)));
    return { linked, options: options.filter((o) => listas.has(o.characterId)) };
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
    if (gd.players.some((p) => p.characterId === characterId)) throw new ConflictException('Ese personaje ya está en la mesa con otro jugador.');
    const character = await this.characters.findById(characterId, { characterName: 1, imageUrl: 1 }).lean().exec();
    if (!character) throw new NotFoundException('Personaje no encontrado');
    await this.permisos.reclamar(user, characterId, gd.campaignId);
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
    this.realtime.toGameDay(gameDayId, 'log:entries', saved.map((s) => s.toObject()));
  }

  async logPage(gameDayId: string, encounterId?: string) {
    const q: Record<string, unknown> = { gameDayId };
    if (encounterId) q['encounterId'] = encounterId;
    return this.log.find(q).sort({ at: 1 }).limit(5000).lean().exec();
  }

  async note(id: string, user: AuthenticatedUser, text: string) {
    const gd = await this.get(id);
    this.requireMaster(gd, user);
    this.requireOpen(gd);
    await this.writeLog(id, user, [{ type: 'note', encounterId: gd.activeEncounterId, text: text.trim() }]);
    return { ok: true };
  }

  // --- reparto ---------------------------------------------------------------------

  /** Tras cada cambio sale el estado entero: el cliente solo reemplaza, no fusiona. */
  async broadcast(gameDayId: string): Promise<void> {
    const gd = await this.gameDays.findById(gameDayId).lean().exec();
    if (!gd) return;
    const [encounter, party] = await Promise.all([
      gd.activeEncounterId ? this.encounters.findById(gd.activeEncounterId).lean().exec() : null,
      this.partyOf(gd),
    ]);
    this.realtime.toGameDay(gameDayId, 'game-day:state', { gameDay: gd, encounter, party });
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
