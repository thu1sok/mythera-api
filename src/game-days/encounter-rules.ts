/**
 * Reglas del orden y del turnero, sin Mongo ni Nest. El encuentro guarda `order` (ids),
 * `currentId` y `playedIds`; todo lo de aquí recibe eso y devuelve lo nuevo.
 *
 * El orden dice quién va antes; `played`, a quién ya se le ha pasado el turno en esta ronda. Son
 * cosas distintas: el máster puede arrastrar a cualquiera sin que nadie repita ni se quede sin jugar.
 */

export interface OrderEntry {
  id: string;
  initiative: number | null;
  /** La que espera a la ronda siguiente (ver moveByInitiative). La de una guarida sale de su `lair`. */
  nextInitiative?: number | null;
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
  /**
   * A quién se le ha pasado ya el turno en ESTA ronda, en el orden en que pasó; quien juega ahora
   * no está. Entra también a quien se saltó por estar fuera. Se vacía al empezar cada ronda.
   */
  played: string[];
}

/** Lo que `played` sería si nadie se hubiera movido: para los encuentros de antes de que se guardara. */
export const playedByPosition = (order: string[], currentId: string | null): string[] => (currentId ? order.slice(0, Math.max(0, order.indexOf(currentId))) : []);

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

/** ¿En ese orden, el sitio de `id` ya ha pasado en esta ronda? No dice si él ha jugado, sino si por ahí ya se ha ido. */
function placeHasPassed({ played, currentId }: TurnState, order: string[], id: string, byId: Map<string, OrderEntry>): boolean {
  const done = new Set([...played, currentId]);
  const at = order.indexOf(id);
  const firstLeft = order.findIndex((x) => x !== id && !done.has(x) && playsTurn(x, byId));
  return (firstLeft === -1 || at < firstLeft) && order.slice(at + 1).some((x) => done.has(x));
}

/**
 * Cambiar la iniciativa de cualquiera: personaje, criatura o guarida. En combate, si está jugando,
 * o si moverlo ya le haría repetir turno o quedarse sin él, devuelve null: acaba la ronda donde
 * está y `orderForRound` lo mueve al empezar la siguiente.
 */
export function moveByInitiative(state: TurnState, entry: OrderEntry, byId: Map<string, OrderEntry>): string[] | null {
  const order = placeInOrder(state.order, entry, byId);
  if (state.round < 1 || !state.currentId) return order;
  if (state.currentId === entry.id) return null;
  return state.played.includes(entry.id) === placeHasPassed(state, order, entry.id, byId) ? order : null;
}

/** Quien entra (o da su primera iniciativa) con la ronda empezada: si su sitio ya ha pasado, juega en la siguiente. */
export function enterTurns(state: TurnState, entry: OrderEntry, byId: Map<string, OrderEntry>): TurnState {
  const order = placeInOrder(state.order, entry, byId);
  const played = state.played.filter((id) => id !== entry.id);
  if (state.round < 1 || entry.initiative === null) return { ...state, order, played };
  if (!state.currentId) return { ...state, order, played, currentId: entry.id };
  // Delante de todos: no ha jugado, así que «atrás» solo llega a él cuando no queda nadie más.
  return { ...state, order, played: placeHasPassed({ ...state, played }, order, entry.id, byId) ? [entry.id, ...played] : played };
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

/** La iniciativa de alguien en otra ronda: la guarida según su plan; los demás, la que tengan esperando. */
export function initiativeIn(e: Pick<OrderEntry, 'initiative' | 'nextInitiative' | 'lair'>, round: number): number | null {
  return e.lair ? lairInitiativeAt(e.lair, round) : e.nextInitiative ?? e.initiative;
}

/** El orden de una ronda: igual que el guardado, salvo quien en ella cambia de iniciativa. */
export function orderForRound(order: string[], byId: Map<string, OrderEntry>, round: number): string[] {
  const now = new Map(byId);
  let out = order;
  for (const id of order) {
    const e = now.get(id);
    if (!e) continue;
    const initiative = initiativeIn(e, round);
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

/** Empieza una ronda: cada cual en su sitio, nadie ha jugado, y le toca al primero que pueda. */
function openRound(order: string[], byId: Map<string, OrderEntry>, round: number): TurnState {
  const sorted = orderForRound(order, byId, round);
  const currentId = sorted.find((id) => playsTurn(id, byId)) ?? null;
  return { order: sorted, round, currentId, played: playedByPosition(sorted, currentId) };
}

/** Empieza el combate: ronda 1, turno del primero que pueda jugar. */
export function startCombat(state: TurnState, byId: Map<string, OrderEntry>): TurnState {
  return openRound(state.order, byId, 1);
}

/**
 * «Siguiente turno»: el primero del orden al que aún no se le ha pasado. Se salta a quien está
 * fuera (`down`) y a quien no tiene iniciativa; cuando no queda nadie, ronda nueva. Si no hay
 * nadie en pie, no se mueve nada.
 */
export function nextTurn(state: TurnState, byId: Map<string, OrderEntry>): TurnState {
  if (state.round < 1) return state;
  const played = state.currentId ? [...state.played, state.currentId] : state.played;
  const left = state.order.filter((id) => !played.includes(id));
  const at = left.findIndex((id) => playsTurn(id, byId));
  if (at !== -1) return { ...state, currentId: left[at], played: [...played, ...left.slice(0, at)] };
  const next = openRound(state.order, byId, state.round + 1);
  return next.currentId ? next : state;
}

/** Volver atrás un turno: a quien jugó justo antes. Desde el primero de la ronda 2 o más, al último de la anterior. */
export function previousTurn(state: TurnState, byId: Map<string, OrderEntry>): TurnState {
  if (state.round < 1) return state;
  const { played } = state;
  for (let i = played.length - 1; i >= 0; i--) {
    if (playsTurn(played[i], byId)) return { ...state, currentId: played[i], played: played.slice(0, i) };
  }
  if (state.round === 1) return state.currentId ? state : openRound(state.order, byId, 1);
  const round = state.round - 1;
  const order = orderForRound(state.order, byId, round);
  const last = [...order].reverse().find((id) => playsTurn(id, byId));
  return last ? { order, round, currentId: last, played: playedByPosition(order, last) } : state;
}

/**
 * Quitar a alguien (ha muerto, ha huido). El turno es por id, así que quitar a otro no lo
 * descoloca. Si se quita a quien le toca, el turno pasa al siguiente como con «Siguiente»
 * (y si era el último de la ronda, empieza la siguiente).
 */
export function removeFromTurns(state: TurnState, id: string, byId: Map<string, OrderEntry>): TurnState {
  const without = (s: TurnState): TurnState => ({ ...s, order: s.order.filter((x) => x !== id), played: s.played.filter((x) => x !== id) });
  if (state.round < 1) return { ...without(state), currentId: null };
  if (state.currentId !== id) return without(state);
  const remaining = new Map(byId);
  remaining.delete(id);
  const after = without(nextTurn(state, remaining));
  return { ...after, currentId: after.currentId === id ? null : after.currentId };
}
