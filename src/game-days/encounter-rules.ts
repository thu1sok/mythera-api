/**
 * Reglas del orden y del turnero, sin Mongo ni Nest. El encuentro guarda `order` (ids) y
 * `currentId`; todo lo de aquí recibe eso y devuelve lo nuevo.
 */

export interface OrderEntry {
  id: string;
  initiative: number | null;
  dexMod: number;
  /** Una criatura a 0 o un personaje muerto: sigue en la lista, pero se le salta el turno. */
  down?: boolean;
  /** Solo las guaridas: su iniciativa no se tira, y puede cambiar a partir de una ronda. */
  lair?: LairRule;
}

export interface LairRule {
  initiative: number;
  fromRound?: number | null;
  laterInitiative?: number | null;
}

/** Una guarida pierde los empates (manual): con esto va detrás de cualquiera con su misma iniciativa. */
export const LAIR_DEX_MOD = -99;

/**
 * En qué anda el encuentro: `initiative`, se está viendo quién va primero; `combat`, se juega.
 * No se guarda aparte: sale de la ronda, que es 0 mientras se tiran iniciativas. Con dos
 * campos podrían contradecirse.
 */
export type EncounterPhase = 'initiative' | 'combat';
export const phaseOf = (e: { round: number }): EncounterPhase => (e.round >= 1 ? 'combat' : 'initiative');

export interface TurnState {
  order: string[];
  round: number;
  currentId: string | null;
}

/** a va antes que b: más iniciativa; si empatan, más Destreza. Si siguen empatados, 0 (decide el máster). */
export function compareForOrder(a: OrderEntry, b: OrderEntry): number {
  if (a.initiative === null && b.initiative === null) return 0;
  if (a.initiative === null) return 1;
  if (b.initiative === null) return -1;
  if (a.initiative !== b.initiative) return b.initiative - a.initiative;
  return b.dexMod - a.dexMod;
}

/**
 * Coloca (o recoloca) a alguien en un orden que ya existe, sin tocar a los demás: así se
 * respeta lo que el máster haya arrastrado. Va justo delante del primero que quede por debajo
 * de él; si empata con alguien, detrás (el que ya estaba no pierde su sitio). Sin iniciativa, al final.
 */
export function placeInOrder(order: string[], entry: OrderEntry, byId: Map<string, OrderEntry>): string[] {
  const rest = order.filter((id) => id !== entry.id);
  if (entry.initiative === null) return [...rest, entry.id];
  // Quien no ha tirado no marca sitio, aunque el máster lo haya arrastrado al medio.
  const waiting = (id: string) => (byId.get(id)?.initiative ?? null) === null;
  const below = rest.findIndex((id) => !waiting(id) && compareForOrder(entry, byId.get(id)!) < 0);
  const at = below !== -1 ? below : rest.reduce((end, id, i) => (waiting(id) ? end : i + 1), 0);
  return [...rest.slice(0, at), entry.id, ...rest.slice(at)];
}

/**
 * Cambiar la iniciativa de la guarida. En combate, si al moverla cruzaría el turno de ahora (o
 * es ella quien juega), devuelve null: acaba la ronda donde está y `orderForRound` la mueve al
 * empezar la siguiente. Si no, actuaría dos veces, o ninguna, o dejaría a otros sin su turno.
 */
export function moveLair(state: TurnState, entry: OrderEntry, byId: Map<string, OrderEntry>): string[] | null {
  const order = placeInOrder(state.order, entry, byId);
  if (state.round < 1 || !state.currentId) return order;
  if (state.currentId === entry.id) return null;
  const played = (o: string[]) => o.indexOf(entry.id) < o.indexOf(state.currentId!);
  return played(state.order) === played(order) ? order : null;
}

/**
 * A quién le toca después de recolocar a gente. Solo cambia si se ha bajado a quien está
 * jugando: el turno pasa al siguiente que iba detrás de él, y él jugará en su sitio nuevo. Si
 * se quedara con el turno, los que han subido por delante perderían el suyo.
 */
export function turnAfterReorder(state: TurnState, order: string[], byId: Map<string, OrderEntry>): string | null {
  const { currentId } = state;
  if (state.round < 1 || !currentId) return currentId;
  const others = (o: string[]) => o.filter((id) => id !== currentId).join();
  if (others(state.order) !== others(order)) return currentId;
  return order.slice(state.order.indexOf(currentId), order.indexOf(currentId)).find((id) => playsTurn(id, byId)) ?? currentId;
}

/** El orden que mandaría la regla, para todos a la vez (lo usa el «reordenar automático»). */
export function autoOrder(entries: OrderEntry[]): string[] {
  return entries
    .map((e, i) => ({ e, i }))
    .sort((x, y) => compareForOrder(x.e, y.e) || x.i - y.i)
    .map(({ e }) => e.id);
}

/**
 * Un orden escrito por el máster vale si tiene exactamente a los mismos participantes.
 * Devuelve el error en castellano o null.
 */
export function validateManualOrder(current: string[], proposed: string[]): string | null {
  if (proposed.length !== current.length) return 'El orden tiene que incluir a todos los participantes, una vez cada uno.';
  const set = new Set(proposed);
  if (set.size !== proposed.length) return 'Hay participantes repetidos en el orden.';
  for (const id of current) if (!set.has(id)) return 'El orden tiene que incluir a todos los participantes, una vez cada uno.';
  return null;
}

/** La iniciativa fija de una guarida en una ronda: «en la 20; a partir de la ronda 3, en la 15». */
export function lairInitiativeAt(rule: LairRule, round: number): number {
  if (rule.fromRound == null || rule.laterInitiative == null) return rule.initiative;
  return round >= rule.fromRound ? rule.laterInitiative : rule.initiative;
}

/** El orden de una ronda: igual que el guardado, salvo las guaridas que en ella cambian de iniciativa. */
export function orderForRound(order: string[], byId: Map<string, OrderEntry>, round: number): string[] {
  const now = new Map(byId);
  let out = order;
  for (const id of order) {
    const e = now.get(id);
    if (!e?.lair) continue;
    const initiative = lairInitiativeAt(e.lair, round);
    if (e.initiative === initiative) continue;
    now.set(id, { ...e, initiative });
    out = placeInOrder(out, now.get(id)!, now);
  }
  return out;
}

/** Juega turno quien ya tiene iniciativa y no está fuera. Un personaje a 0 lo juega: tira su salvación contra muerte. */
function playsTurn(id: string, byId: Map<string, OrderEntry>): boolean {
  const e = byId.get(id);
  return !!e && e.initiative !== null && !e.down;
}

/** Empieza el combate: ronda 1, turno del primero que pueda jugar. */
export function startCombat(state: TurnState, byId: Map<string, OrderEntry>): TurnState {
  const order = orderForRound(state.order, byId, 1);
  return { order, round: 1, currentId: order.find((id) => playsTurn(id, byId)) ?? null };
}

/**
 * «Siguiente turno». Se cuenta desde el sitio de quien juega ahora, aunque acabe de caer. Se
 * salta a quien está fuera (`down`) y a quien no tiene iniciativa; al dar la vuelta sube la ronda. Si no
 * queda nadie en pie, no se mueve nada.
 */
export function nextTurn(state: TurnState, byId: Map<string, OrderEntry>): TurnState {
  if (state.round < 1) return state;
  const at = state.currentId ? state.order.indexOf(state.currentId) : -1;
  const later = state.order.slice(at + 1).find((id) => playsTurn(id, byId));
  if (later) return { ...state, currentId: later };
  const round = state.round + 1;
  const order = orderForRound(state.order, byId, round);
  const first = order.find((id) => playsTurn(id, byId));
  return first ? { order, round, currentId: first } : state;
}

/** Volver atrás un turno. Desde el primero de la ronda 2 o más, vuelve al último de la anterior. */
export function previousTurn(state: TurnState, byId: Map<string, OrderEntry>): TurnState {
  if (state.round < 1) return state;
  const at = state.currentId ? state.order.indexOf(state.currentId) : -1;
  const earlier = state.order.slice(0, Math.max(0, at)).reverse().find((id) => playsTurn(id, byId));
  if (earlier) return { ...state, currentId: earlier };
  if (state.round === 1) return state.currentId ? state : { ...state, currentId: state.order.find((id) => playsTurn(id, byId)) ?? null };
  const round = state.round - 1;
  const order = orderForRound(state.order, byId, round);
  const last = [...order].reverse().find((id) => playsTurn(id, byId));
  return last ? { order, round, currentId: last } : state;
}

/**
 * Quitar a alguien (ha muerto, ha huido). El turno es por id, así que quitar a otro no lo
 * descoloca. Si se quita a quien le toca, el turno pasa al siguiente como con «Siguiente»
 * (y si era el último de la ronda, empieza la siguiente).
 */
export function removeFromTurns(state: TurnState, id: string, byId: Map<string, OrderEntry>): TurnState {
  const without = (order: string[]) => order.filter((x) => x !== id);
  if (state.round < 1) return { ...state, order: without(state.order), currentId: null };
  if (state.currentId !== id) return { ...state, order: without(state.order) };
  const remaining = new Map(byId);
  remaining.delete(id);
  const after = nextTurn(state, remaining);
  return { ...after, order: without(after.order), currentId: after.currentId === id ? null : after.currentId };
}
