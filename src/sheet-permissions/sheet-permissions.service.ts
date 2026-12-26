import { ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { AuthenticatedUser } from '../auth/active-user';
import { Campaign } from '../schema/campaigns/campaign.schema';
import { Character } from '../schema/wiki/character.schema';
import { Player } from '../schema/wiki/player.schema';
import { User } from '../users/schemas/user.schema';

/** Lo que el máster puede escribir en la ficha de otro, y siempre como orden. `objetos` es recibir uno, no tocar los que hay. */
export const MASTER_PARTS = ['hp', 'conditions', 'experience', 'items'] as const;
/** `ficha` es todo lo demás: construcción, equipo, dinero, notas, el estado entero, borrarla… */
export type SheetPart = (typeof MASTER_PARTS)[number] | 'sheet';

type SheetUser = Pick<AuthenticatedUser, 'userId'>;
type HasCharacter = { characterId: unknown };

/** Un personaje de la campaña que este usuario puede llevar a la mesa. */
export interface EligibleCharacter {
  characterId: string;
  name: string;
  playerName: string;
}

const isId = (v: unknown): boolean => Types.ObjectId.isValid(String(v ?? ''));

/**
 * Quién es quién y quién puede tocar qué ficha. No hay roles ni tabla de permisos: el dueño
 * sale de la cadena ficha → personaje → jugador → usuario, y el máster es el dueño de una
 * campaña que tiene a ese personaje en su grupo (`playerCharacterIds`).
 */
@Injectable()
export class SheetPermissionsService {
  constructor(
    @InjectModel(Character.name) private readonly characters: Model<Character>,
    @InjectModel(Player.name) private readonly players: Model<Player>,
    @InjectModel(Campaign.name) private readonly campaigns: Model<Campaign>,
    @InjectModel(User.name) private readonly users: Model<User>,
  ) {}

  /** La cuenta dueña de un personaje, o null si su jugador todavía no ha entrado nunca. */
  async ownerOf(characterId: unknown): Promise<string | null> {
    if (!isId(characterId)) return null;
    const character = await this.characters.findById(String(characterId), { playerId: 1 }).lean().exec();
    if (!character?.playerId) return null;
    const player = await this.players.findById(character.playerId, { userId: 1 }).lean().exec();
    return player?.userId || null;
  }

  /**
   * LA regla. Todas las rutas que escriben en una ficha pasan por aquí y por ningún otro sitio.
   *
   * Una ficha sin dueño (su jugador aún no ha entrado con su cuenta) se escribe como siempre:
   * la mesa lleva meses así y no se puede quedar sin fichas el día que esto se despliega.
   */
  async canWriteSheet(user: SheetUser, sheet: HasCharacter, part: SheetPart = 'sheet'): Promise<boolean> {
    if (!user?.userId) return false;
    const ownerId = await this.ownerOf(sheet.characterId);
    if (ownerId === null) return true;
    if (ownerId === user.userId) return true;
    if (!(MASTER_PARTS as readonly string[]).includes(part)) return false;
    return !!(await this.campaigns.exists({ ownerUserId: user.userId, playerCharacterIds: String(sheet.characterId) }));
  }

  async requireWrite(user: SheetUser, sheet: HasCharacter, part: SheetPart = 'sheet'): Promise<void> {
    if (await this.canWriteSheet(user, sheet, part)) return;
    throw new ForbiddenException(
      part === 'sheet'
        ? 'Esta ficha es de otro jugador: solo la cambia quien la lleva.'
        : 'Solo su jugador, o el máster de su campaña, puede cambiar esto.',
    );
  }

  // --- qué personaje es cada cual ---------------------------------------------------

  /**
   * Los personajes de la campaña con los que este usuario puede sentarse: los suyos si su
   * cuenta ya es un jugador; si no, los que todavía no tienen dueño.
   */
  async eligible(user: SheetUser, campaignId: string): Promise<{ linked: boolean; options: EligibleCharacter[] }> {
    const [campaign, me] = await Promise.all([
      isId(campaignId) ? this.campaigns.findById(campaignId, { playerCharacterIds: 1 }).lean().exec() : null,
      this.players.findOne({ userId: user.userId }, { _id: 1 }).lean().exec(),
    ]);
    const ids = (campaign?.playerCharacterIds ?? []).filter(isId);
    const characters = await this.characters.find({ _id: { $in: ids } }, { characterName: 1, playerName: 1, playerId: 1 }).lean().exec();
    const players = await this.players.find({ _id: { $in: characters.map((p) => p.playerId).filter(Boolean) } }, { userId: 1 }).lean().exec();
    const accountOf = new Map(players.map((j) => [String(j._id), j.userId || null]));
    const options = characters
      .filter((p) => {
        const account = p.playerId ? accountOf.get(String(p.playerId)) ?? null : null;
        return me ? account === user.userId : account === null;
      })
      .map((p) => ({ characterId: String(p._id), name: p.characterName, playerName: p.playerName }))
      .sort((a, b) => a.name.localeCompare(b.name, 'es'));
    return { linked: !!me, options };
  }

  /**
   * «Este soy yo». Si el personaje ya es suyo no hace nada; si no tiene dueño y la cuenta
   * todavía no es ningún jugador, la une al jugador de ese personaje. Se hace una vez.
   */
  async claim(user: SheetUser, characterId: string, campaignId: string): Promise<void> {
    const { linked, options } = await this.eligible(user, campaignId);
    if (!options.some((o) => o.characterId === characterId)) {
      const inCampaign = await this.campaigns.exists({ _id: campaignId, playerCharacterIds: characterId });
      if (!inCampaign) throw new ForbiddenException('Ese personaje no está en esta campaña. Lo añade el máster.');
      throw new ForbiddenException(linked ? 'Ese personaje no es tuyo.' : 'Ese personaje ya es de otro jugador.');
    }
    if (linked) return;

    const character = await this.characters.findById(characterId, { playerId: 1, playerName: 1 }).lean().exec();
    try {
      if (character?.playerId && (await this.players.exists({ _id: character.playerId }))) {
        // Solo si sigue libre: si dos lo piden a la vez, gana uno.
        const r = await this.players.updateOne({ _id: character.playerId, userId: { $in: [null, ''] } }, { $set: { userId: user.userId, linkedInCampaignId: campaignId } }).exec();
        if (r.modifiedCount !== 1) throw new ConflictException('Alguien acaba de elegir ese personaje.');
        return;
      }
      // Un personaje sin jugador (los hay antiguos): se le crea uno con el nombre que ya llevaba.
      const player = await this.players.create({ name: character?.playerName || 'Jugador', userId: user.userId, linkedInCampaignId: campaignId });
      await this.characters.updateOne({ _id: characterId }, { $set: { playerId: player._id } }).exec();
    } catch (e) {
      if ((e as { code?: number })?.code === 11000) throw new ConflictException('Tu cuenta ya está unida a un jugador.');
      throw e;
    }
  }

  // --- deshacer una elección equivocada ----------------------------------------------

  private async requireMaster(user: SheetUser, campaignId: string) {
    const campaign = isId(campaignId) ? await this.campaigns.findById(campaignId, { ownerUserId: 1, playerCharacterIds: 1 }).lean().exec() : null;
    if (!campaign) throw new NotFoundException('Campaña no encontrada');
    if (campaign.ownerUserId !== user.userId) throw new ForbiddenException('Solo el máster de la campaña puede hacer esto.');
    return campaign;
  }

  /** Qué cuenta lleva a cada personaje del grupo, y si este máster puede desvincularla. */
  async links(user: SheetUser, campaignId: string): Promise<{ characterId: string; userName: string; canUnlink: boolean }[]> {
    const campaign = await this.requireMaster(user, campaignId);
    const characters = await this.characters.find({ _id: { $in: (campaign.playerCharacterIds ?? []).filter(isId) } }, { playerId: 1 }).lean().exec();
    const players = await this.players.find({ _id: { $in: characters.map((p) => p.playerId).filter(Boolean) }, userId: { $type: 'string' } }, { userId: 1, linkedInCampaignId: 1 }).lean().exec();
    const userNames = await this.userNames(players.map((j) => j.userId!));
    return characters.flatMap((p) => {
      const j = players.find((x) => String(x._id) === String(p.playerId));
      return j?.userId ? [{ characterId: String(p._id), userName: userNames.get(j.userId) ?? 'Una cuenta', canUnlink: j.linkedInCampaignId === campaignId }] : [];
    });
  }

  private async userNames(ids: string[]): Promise<Map<string, string>> {
    const us = await this.users.find({ _id: { $in: ids.filter(isId) } }, { displayName: 1, username: 1 }).lean().exec();
    return new Map(us.map((u) => [String(u._id), u.displayName || u.username || '']));
  }

  /**
   * Suelta la cuenta que se unió a este personaje, para que se pueda volver a elegir. Solo el
   * máster de la campaña donde se unió: si valiera el de cualquier campaña, bastaría con crear
   * una, meter el personaje de otro, soltarlo y quedárselo.
   */
  async unlink(user: Pick<AuthenticatedUser, 'userId' | 'username' | 'displayName'>, characterId: string, campaignId: string): Promise<{ userId: string; userName: string; playerCharacterIds: string[] }> {
    const campaign = await this.requireMaster(user, campaignId);
    if (!(campaign.playerCharacterIds ?? []).includes(characterId)) throw new ForbiddenException('Ese personaje no está en esta campaña.');
    const character = await this.characters.findById(characterId, { playerId: 1 }).lean().exec();
    const player = character?.playerId ? await this.players.findById(character.playerId, { userId: 1, linkedInCampaignId: 1 }).lean().exec() : null;
    if (!player?.userId) throw new ConflictException('Ese personaje no está unido a ninguna cuenta.');
    if (player.linkedInCampaignId !== campaignId) throw new ForbiddenException('Esa cuenta se unió en otra campaña: la suelta el máster de aquella.');
    const userName = (await this.userNames([player.userId])).get(player.userId) ?? '';
    const r = await this.players.updateOne(
      { _id: player._id, userId: player.userId },
      {
        $unset: { userId: 1, linkedInCampaignId: 1 },
        $push: { unlinks: { userId: player.userId, userName, characterId, campaignId, byUserId: user.userId, byName: user.displayName || user.username, at: new Date() } },
      },
    ).exec();
    if (r.modifiedCount !== 1) throw new ConflictException('Alguien acaba de cambiarlo. Vuelve a mirarlo.');
    const theirs = await this.characters.find({ playerId: player._id }, { _id: 1 }).lean().exec();
    return { userId: player.userId, userName, playerCharacterIds: theirs.map((c) => String(c._id)) };
  }
}
