import { ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { AuthenticatedUser } from '../auth/active-user';
import { Campaign } from '../schema/campaigns/campaign.schema';
import { Character } from '../schema/wiki/character.schema';
import { Player } from '../schema/wiki/player.schema';
import { User } from '../users/schemas/user.schema';

/** Lo que el máster puede escribir en la ficha de otro, y siempre como orden. `objetos` es recibir uno, no tocar los que hay. */
export const PARTES_DEL_MASTER = ['vida', 'estados', 'experiencia', 'objetos'] as const;
/** `ficha` es todo lo demás: construcción, equipo, dinero, notas, el estado entero, borrarla… */
export type ParteFicha = (typeof PARTES_DEL_MASTER)[number] | 'ficha';

type Usuario = Pick<AuthenticatedUser, 'userId'>;
type ConPersonaje = { characterId: unknown };

/** Un personaje de la campaña que este usuario puede llevar a la mesa. */
export interface PersonajeElegible {
  characterId: string;
  name: string;
  playerName: string;
}

const esId = (v: unknown): boolean => Types.ObjectId.isValid(String(v ?? ''));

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
  async duenoDe(characterId: unknown): Promise<string | null> {
    if (!esId(characterId)) return null;
    const personaje = await this.characters.findById(String(characterId), { playerId: 1 }).lean().exec();
    if (!personaje?.playerId) return null;
    const jugador = await this.players.findById(personaje.playerId, { userId: 1 }).lean().exec();
    return jugador?.userId || null;
  }

  /**
   * LA regla. Todas las rutas que escriben en una ficha pasan por aquí y por ningún otro sitio.
   *
   * Una ficha sin dueño (su jugador aún no ha entrado con su cuenta) se escribe como siempre:
   * la mesa lleva meses así y no se puede quedar sin fichas el día que esto se despliega.
   */
  async puedeEscribirFicha(usuario: Usuario, ficha: ConPersonaje, parte: ParteFicha = 'ficha'): Promise<boolean> {
    if (!usuario?.userId) return false;
    const dueno = await this.duenoDe(ficha.characterId);
    if (dueno === null) return true;
    if (dueno === usuario.userId) return true;
    if (!(PARTES_DEL_MASTER as readonly string[]).includes(parte)) return false;
    return !!(await this.campaigns.exists({ ownerUserId: usuario.userId, playerCharacterIds: String(ficha.characterId) }));
  }

  async exigirEscritura(usuario: Usuario, ficha: ConPersonaje, parte: ParteFicha = 'ficha'): Promise<void> {
    if (await this.puedeEscribirFicha(usuario, ficha, parte)) return;
    throw new ForbiddenException(
      parte === 'ficha'
        ? 'Esta ficha es de otro jugador: solo la cambia quien la lleva.'
        : 'Solo su jugador, o el máster de su campaña, puede cambiar esto.',
    );
  }

  // --- qué personaje es cada cual ---------------------------------------------------

  /**
   * Los personajes de la campaña con los que este usuario puede sentarse: los suyos si su
   * cuenta ya es un jugador; si no, los que todavía no tienen dueño.
   */
  async elegibles(usuario: Usuario, campaignId: string): Promise<{ linked: boolean; options: PersonajeElegible[] }> {
    const [campana, yo] = await Promise.all([
      esId(campaignId) ? this.campaigns.findById(campaignId, { playerCharacterIds: 1 }).lean().exec() : null,
      this.players.findOne({ userId: usuario.userId }, { _id: 1 }).lean().exec(),
    ]);
    const ids = (campana?.playerCharacterIds ?? []).filter(esId);
    const personajes = await this.characters.find({ _id: { $in: ids } }, { characterName: 1, playerName: 1, playerId: 1 }).lean().exec();
    const jugadores = await this.players.find({ _id: { $in: personajes.map((p) => p.playerId).filter(Boolean) } }, { userId: 1 }).lean().exec();
    const cuentaDe = new Map(jugadores.map((j) => [String(j._id), j.userId || null]));
    const options = personajes
      .filter((p) => {
        const cuenta = p.playerId ? cuentaDe.get(String(p.playerId)) ?? null : null;
        return yo ? cuenta === usuario.userId : cuenta === null;
      })
      .map((p) => ({ characterId: String(p._id), name: p.characterName, playerName: p.playerName }))
      .sort((a, b) => a.name.localeCompare(b.name, 'es'));
    return { linked: !!yo, options };
  }

  /**
   * «Este soy yo». Si el personaje ya es suyo no hace nada; si no tiene dueño y la cuenta
   * todavía no es ningún jugador, la une al jugador de ese personaje. Se hace una vez.
   */
  async reclamar(usuario: Usuario, characterId: string, campaignId: string): Promise<void> {
    const { linked, options } = await this.elegibles(usuario, campaignId);
    if (!options.some((o) => o.characterId === characterId)) {
      const enLaCampana = await this.campaigns.exists({ _id: campaignId, playerCharacterIds: characterId });
      if (!enLaCampana) throw new ForbiddenException('Ese personaje no está en esta campaña. Lo añade el máster.');
      throw new ForbiddenException(linked ? 'Ese personaje no es tuyo.' : 'Ese personaje ya es de otro jugador.');
    }
    if (linked) return;

    const personaje = await this.characters.findById(characterId, { playerId: 1, playerName: 1 }).lean().exec();
    try {
      if (personaje?.playerId && (await this.players.exists({ _id: personaje.playerId }))) {
        // Solo si sigue libre: si dos lo piden a la vez, gana uno.
        const r = await this.players.updateOne({ _id: personaje.playerId, userId: { $in: [null, ''] } }, { $set: { userId: usuario.userId, linkedInCampaignId: campaignId } }).exec();
        if (r.modifiedCount !== 1) throw new ConflictException('Alguien acaba de elegir ese personaje.');
        return;
      }
      // Un personaje sin jugador (los hay antiguos): se le crea uno con el nombre que ya llevaba.
      const jugador = await this.players.create({ name: personaje?.playerName || 'Jugador', userId: usuario.userId, linkedInCampaignId: campaignId });
      await this.characters.updateOne({ _id: characterId }, { $set: { playerId: jugador._id } }).exec();
    } catch (e) {
      if ((e as { code?: number })?.code === 11000) throw new ConflictException('Tu cuenta ya está unida a un jugador.');
      throw e;
    }
  }

  // --- deshacer una elección equivocada ----------------------------------------------

  private async exigirMaster(usuario: Usuario, campaignId: string) {
    const campana = esId(campaignId) ? await this.campaigns.findById(campaignId, { ownerUserId: 1, playerCharacterIds: 1 }).lean().exec() : null;
    if (!campana) throw new NotFoundException('Campaña no encontrada');
    if (campana.ownerUserId !== usuario.userId) throw new ForbiddenException('Solo el máster de la campaña puede hacer esto.');
    return campana;
  }

  /** Qué cuenta lleva a cada personaje del grupo, y si este máster puede desvincularla. */
  async vinculos(usuario: Usuario, campaignId: string): Promise<{ characterId: string; userName: string; canUnlink: boolean }[]> {
    const campana = await this.exigirMaster(usuario, campaignId);
    const personajes = await this.characters.find({ _id: { $in: (campana.playerCharacterIds ?? []).filter(esId) } }, { playerId: 1 }).lean().exec();
    const jugadores = await this.players.find({ _id: { $in: personajes.map((p) => p.playerId).filter(Boolean) }, userId: { $type: 'string' } }, { userId: 1, linkedInCampaignId: 1 }).lean().exec();
    const nombres = await this.nombres(jugadores.map((j) => j.userId!));
    return personajes.flatMap((p) => {
      const j = jugadores.find((x) => String(x._id) === String(p.playerId));
      return j?.userId ? [{ characterId: String(p._id), userName: nombres.get(j.userId) ?? 'Una cuenta', canUnlink: j.linkedInCampaignId === campaignId }] : [];
    });
  }

  private async nombres(ids: string[]): Promise<Map<string, string>> {
    const us = await this.users.find({ _id: { $in: ids.filter(esId) } }, { displayName: 1, username: 1 }).lean().exec();
    return new Map(us.map((u) => [String(u._id), u.displayName || u.username || '']));
  }

  /**
   * Suelta la cuenta que se unió a este personaje, para que se pueda volver a elegir. Solo el
   * máster de la campaña donde se unió: si valiera el de cualquier campaña, bastaría con crear
   * una, meter el personaje de otro, soltarlo y quedárselo.
   */
  async desvincular(usuario: Pick<AuthenticatedUser, 'userId' | 'username' | 'displayName'>, characterId: string, campaignId: string): Promise<{ userId: string; userName: string; playerCharacterIds: string[] }> {
    const campana = await this.exigirMaster(usuario, campaignId);
    if (!(campana.playerCharacterIds ?? []).includes(characterId)) throw new ForbiddenException('Ese personaje no está en esta campaña.');
    const personaje = await this.characters.findById(characterId, { playerId: 1 }).lean().exec();
    const jugador = personaje?.playerId ? await this.players.findById(personaje.playerId, { userId: 1, linkedInCampaignId: 1 }).lean().exec() : null;
    if (!jugador?.userId) throw new ConflictException('Ese personaje no está unido a ninguna cuenta.');
    if (jugador.linkedInCampaignId !== campaignId) throw new ForbiddenException('Esa cuenta se unió en otra campaña: la suelta el máster de aquella.');
    const userName = (await this.nombres([jugador.userId])).get(jugador.userId) ?? '';
    const r = await this.players.updateOne(
      { _id: jugador._id, userId: jugador.userId },
      {
        $unset: { userId: 1, linkedInCampaignId: 1 },
        $push: { unlinks: { userId: jugador.userId, userName, characterId, campaignId, byUserId: usuario.userId, byName: usuario.displayName || usuario.username, at: new Date() } },
      },
    ).exec();
    if (r.modifiedCount !== 1) throw new ConflictException('Alguien acaba de cambiarlo. Vuelve a mirarlo.');
    const suyos = await this.characters.find({ playerId: jugador._id }, { _id: 1 }).lean().exec();
    return { userId: jugador.userId, userName, playerCharacterIds: suyos.map((c) => String(c._id)) };
  }
}
