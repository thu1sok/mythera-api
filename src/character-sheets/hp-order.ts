/**
 * Lo que un golpe o una curación del máster le hace al estado de una ficha. Son las mismas
 * reglas que aplica la ficha de mesa cuando lo apunta el jugador (mythera-map-app ·
 * character-sheet/sheet-state.ts: applyDamageWithRudo y applyHealing), porque el golpe es el
 * mismo lo apunte quien lo apunte. Si cambia una regla allí, cambia aquí.
 *
 * Los PG máximos y los rasgos se calculan en el front (la ficha no guarda derivados), así que
 * llegan con la orden.
 */
export interface HpState {
  hpCurrent: number;
  hpTemp: number;
  stable: boolean;
  falls: number;
  exhaustion: number;
  deathSaves: { successes: number; failures: number };
  resources: { slug: string; used: number }[];
}

export interface HpRules {
  hpMax: number;
  /** Desafía a la muerte: el daño a 0 PG suma un fallo en vez de matar. */
  damageAtZeroIsFailure?: boolean;
  /** Usos del rasgo Rudo (0 si no lo tiene): el golpe que tumbaría deja a 1 PG. */
  rudoMax?: number;
}

const RUDO = 'rudo/rudo';
const FAILURES_TO_DIE = 3;
const MAX_EXHAUSTION = 6;
const isDead = (s: HpState) => s.deathSaves.failures >= FAILURES_TO_DIE;

/** `state` puede faltar entero o a medias (fichas recién creadas): sin PG guardados, vida completa. */
export function readHpState(state: Partial<HpState> | null | undefined, hpMax: number): HpState {
  const s = state ?? {};
  return {
    hpCurrent: typeof s.hpCurrent === 'number' ? s.hpCurrent : hpMax,
    hpTemp: s.hpTemp ?? 0,
    stable: s.stable ?? false,
    falls: s.falls ?? 0,
    exhaustion: s.exhaustion ?? 0,
    deathSaves: { successes: s.deathSaves?.successes ?? 0, failures: s.deathSaves?.failures ?? 0 },
    resources: s.resources ?? [],
  };
}

export function applyDamage(s: HpState, amount: number, rules: HpRules): HpState {
  const fromTemp = Math.min(s.hpTemp, amount);
  const toHp = amount - fromTemp;
  const hpTemp = s.hpTemp - fromTemp;
  if (toHp === 0) return { ...s, hpTemp };
  if (s.hpCurrent === 0) {
    if (isDead(s)) return { ...s, hpTemp };
    const failures = rules.damageAtZeroIsFailure ? Math.min(FAILURES_TO_DIE, s.deathSaves.failures + 1) : FAILURES_TO_DIE;
    return { ...s, hpTemp, stable: false, deathSaves: { ...s.deathSaves, failures } };
  }
  const hpCurrent = Math.max(0, s.hpCurrent - toHp);
  if (hpCurrent > 0) return { ...s, hpTemp, hpCurrent };
  const used = s.resources.find((r) => r.slug === RUDO)?.used ?? 0;
  if (used < (rules.rudoMax ?? 0)) {
    return { ...s, hpTemp, hpCurrent: 1, resources: [...s.resources.filter((r) => r.slug !== RUDO), { slug: RUDO, used: used + 1 }] };
  }
  return { ...s, hpTemp, hpCurrent: 0, stable: false, deathSaves: { successes: 0, failures: 0 } };
}

/** No pasa del máximo, no resucita, y salir de 0 PG suma una caída (y Agotamiento si no estaba estable). */
export function applyHealing(s: HpState, amount: number, rules: HpRules): HpState {
  if (isDead(s)) return s;
  const hpCurrent = Math.min(Math.max(rules.hpMax, s.hpCurrent), s.hpCurrent + amount);
  if (s.hpCurrent > 0 || hpCurrent === 0) return { ...s, hpCurrent };
  return {
    ...s,
    hpCurrent,
    stable: false,
    deathSaves: { successes: 0, failures: 0 },
    falls: s.falls + 1,
    exhaustion: s.stable ? s.exhaustion : Math.min(MAX_EXHAUSTION, s.exhaustion + 1),
  };
}

export function applyHpChange(s: HpState, delta: number, rules: HpRules): HpState {
  if (delta === 0) return s;
  return delta < 0 ? applyDamage(s, -delta, rules) : applyHealing(s, delta, rules);
}
