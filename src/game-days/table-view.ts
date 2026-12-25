import { Encounter, Participant } from '../schema/game-days/encounter.schema';
import { GameLogEntry } from '../schema/game-days/game-log.schema';
import { initiativeIn, phaseOf } from './encounter-rules';

/**
 * Mientras se tiran iniciativas solo importa quién va primero: ni vida, ni Clase de Armadura,
 * ni estados, ni quién está caído. A nadie, tampoco al máster.
 */
function orderOnly<T extends Participant & { down?: boolean }>(p: T): T {
  return { ...p, armorClass: null, hpCurrent: null, hpMax: null, conditions: [], ...('down' in p ? { down: false } : {}) };
}

/** La iniciativa que tendrá en la próxima ronda, si no es la de ahora: cambiada a mano, o por el plan de la guarida. */
function withNext<T extends Participant>(p: T, round: number): T {
  const next = initiativeIn(p, round + 1);
  return { ...p, nextInitiative: round >= 1 && next !== p.initiative ? next : null };
}

/** El encuentro para su máster: entero, salvo mientras se tiran iniciativas. */
export function encounterForMaster<T extends Encounter>(e: T) {
  const phase = phaseOf(e);
  const participants = e.participants.map((p) => withNext(p, e.round));
  return phase === 'combat' ? { ...e, phase, participants } : { ...e, phase, participants: participants.map(orderOnly), gone: [] };
}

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
  const { id, kind, name, initiative, nextInitiative, initiativeMethod, gamePlayerId, userId, imageUrl, conditions, lair, addedAt } = p;
  return { id, kind, name, initiative, nextInitiative, initiativeMethod, gamePlayerId, userId, imageUrl, conditions, lair, addedAt, dexMod: 0, armorClass: null, hpCurrent: null, hpMax: null, down: p.hpCurrent === 0 };
}

export function encounterForTable(e: Encounter & { _id?: unknown }) {
  const phase = phaseOf(e);
  const participants = e.participants.map((p) => participantForTable(withNext(p, e.round))).map((p) => (phase === 'combat' ? p : orderOnly(p as Participant)));
  const { _id, gameDayId, campaignId, title, blockId, adventureTitle, campaignTitle, status, order, round, currentId, summary, startedAt, combatStartedAt, endedAt } = e;
  return { _id, gameDayId, campaignId, title, blockId, adventureTitle, campaignTitle, status, phase, order, round, currentId, summary, startedAt, combatStartedAt, endedAt, participants };
}

/** En el registro, el golpe y sus dados sí; cuánta vida le queda, solo si es un personaje. */
export function logEntryForTable<T extends Pick<GameLogEntry, 'type' | 'data'>>(e: T): T {
  if (e.type === 'damage' || e.type === 'healing') return e.data?.kind === 'character' ? e : { ...e, data: { amount: e.data?.amount, ...(e.data?.roll ? { roll: e.data.roll } : {}) } };
  if (e.type === 'participant-added') {
    const { creatureId: _dropped, ...data } = e.data ?? {};
    return { ...e, data };
  }
  return e;
}
