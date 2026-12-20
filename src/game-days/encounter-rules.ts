/**
 * Reglas del orden y del turnero, sin Mongo ni Nest. El encuentro guarda `order` (ids) y
 * `currentId`; todo lo de aquí recibe eso y devuelve lo nuevo.
 */

export interface OrderEntry {
  id: string;
  initiative: number | null;
  dexMod: number;
}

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
  const at = rest.findIndex((id) => {
    const other = byId.get(id);
    return !other || compareForOrder(entry, other) < 0;
  });
  if (at === -1) return [...rest, entry.id];
  return [...rest.slice(0, at), entry.id, ...rest.slice(at)];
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

/** Solo juegan turno los que ya tienen iniciativa. */
function eligible(order: string[], byId: Map<string, OrderEntry>): string[] {
  return order.filter((id) => byId.get(id)?.initiative !== null && byId.has(id));
}

/** Empieza el combate: ronda 1, turno del primero con iniciativa. */
export function startCombat(state: TurnState, byId: Map<string, OrderEntry>): TurnState {
  const turnable = eligible(state.order, byId);
  return { ...state, round: 1, currentId: turnable[0] ?? null };
}

/** «Siguiente turno». Al dar la vuelta sube la ronda. */
export function nextTurn(state: TurnState, byId: Map<string, OrderEntry>): TurnState {
  if (state.round < 1) return state;
  const turnable = eligible(state.order, byId);
  if (turnable.length === 0) return { ...state, currentId: null };
  const i = state.currentId ? turnable.indexOf(state.currentId) : -1;
  if (i === -1) return { ...state, currentId: turnable[0] };
  if (i + 1 < turnable.length) return { ...state, currentId: turnable[i + 1] };
  return { ...state, round: state.round + 1, currentId: turnable[0] };
}

/** Volver atrás un turno. Desde el primero de la ronda 2 o más, vuelve al último de la anterior. */
export function previousTurn(state: TurnState, byId: Map<string, OrderEntry>): TurnState {
  if (state.round < 1) return state;
  const turnable = eligible(state.order, byId);
  if (turnable.length === 0) return { ...state, currentId: null };
  const i = state.currentId ? turnable.indexOf(state.currentId) : -1;
  if (i > 0) return { ...state, currentId: turnable[i - 1] };
  if (state.round > 1) return { ...state, round: state.round - 1, currentId: turnable[turnable.length - 1] };
  return { ...state, currentId: turnable[0] };
}

/**
 * Quitar a alguien (ha muerto, ha huido). El turno es por id, así que quitar a otro no lo
 * descoloca. Si se quita a quien le toca, el turno pasa al siguiente como con «Siguiente»
 * (y si era el último de la ronda, empieza la siguiente).
 */
export function removeFromTurns(state: TurnState, id: string, byId: Map<string, OrderEntry>): TurnState {
  const order = state.order.filter((x) => x !== id);
  const remaining = new Map(byId);
  remaining.delete(id);
  if (state.round < 1) return { ...state, order, currentId: null };
  if (state.currentId !== id) return { ...state, order };
  const turnable = eligible(state.order, byId);
  const after = turnable.slice(turnable.indexOf(id) + 1);
  if (after.length > 0) return { ...state, order, currentId: after[0] };
  const first = eligible(order, remaining)[0] ?? null;
  return first ? { order, round: state.round + 1, currentId: first } : { ...state, order, currentId: null };
}
