import { Encounter, Participant } from '../schema/game-days/encounter.schema';
import { GameLogEntry } from '../schema/game-days/game-log.schema';

/**
 * Lo que sale de la API hacia quien no es el máster. Se copia campo a campo, no se tacha: así
 * un campo nuevo no llega a la mesa hasta que alguien lo ponga aquí aposta.
 */

/**
 * La Clase de Armadura, la vida y la Destreza de una criatura (o de lo que el máster mete a
 * mano) no salen; tampoco su id del bestiario, que las tiene. Que ha caído sí: se ve en la mesa.
 */
export function participantForTable(p: Participant) {
  if (p.kind === 'character') return p;
  const { id, kind, name, initiative, initiativeMethod, gamePlayerId, userId, imageUrl, conditions, lair, addedAt } = p;
  return { id, kind, name, initiative, initiativeMethod, gamePlayerId, userId, imageUrl, conditions, lair, addedAt, dexMod: 0, armorClass: null, hpCurrent: null, hpMax: null, down: p.hpCurrent === 0 };
}

export function encounterForTable(e: Encounter & { _id?: unknown }) {
  const { _id, gameDayId, campaignId, title, blockId, adventureTitle, campaignTitle, status, order, round, currentId, summary, startedAt, combatStartedAt, endedAt } = e;
  return { _id, gameDayId, campaignId, title, blockId, adventureTitle, campaignTitle, status, order, round, currentId, summary, startedAt, combatStartedAt, endedAt, participants: e.participants.map(participantForTable) };
}

/** En el registro, el golpe sí; cuánta vida le queda, solo si es un personaje. */
export function logEntryForTable<T extends Pick<GameLogEntry, 'type' | 'data'>>(e: T): T {
  if (e.type === 'damage' || e.type === 'healing') return e.data?.kind === 'character' ? e : { ...e, data: { amount: e.data?.amount } };
  if (e.type === 'participant-added') {
    const { creatureId: _fuera, ...data } = e.data ?? {};
    return { ...e, data };
  }
  return e;
}
