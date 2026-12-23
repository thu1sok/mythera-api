/**
 * Lo que un golpe o una curación del máster le hace al estado de una ficha. Son las mismas
 * reglas que aplica la ficha de mesa cuando lo apunta el jugador (mythera-map-app ·
 * character-sheet/sheet-state.ts: applyDamageWithRudo y applyHealing), porque el golpe es el
 * mismo lo apunte quien lo apunte. Si cambia una regla allí, cambia aquí.
 *
 * Los PG máximos y los rasgos se calculan en el front (la ficha no guarda derivados), así que
 * llegan con la orden.
 */
export interface EstadoVida {
  hpCurrent: number;
  hpTemp: number;
  stable: boolean;
  falls: number;
  exhaustion: number;
  deathSaves: { successes: number; failures: number };
  resources: { slug: string; used: number }[];
}

export interface ReglasVida {
  hpMax: number;
  /** Desafía a la muerte: el daño a 0 PG suma un fallo en vez de matar. */
  damageAtZeroIsFailure?: boolean;
  /** Usos del rasgo Rudo (0 si no lo tiene): el golpe que tumbaría deja a 1 PG. */
  rudoMax?: number;
}

const RUDO = 'rudo/rudo';
const FALLOS_PARA_MORIR = 3;
const MAX_AGOTAMIENTO = 6;
const muerto = (s: EstadoVida) => s.deathSaves.failures >= FALLOS_PARA_MORIR;

/** `state` puede faltar entero o a medias (fichas recién creadas): sin PG guardados, vida completa. */
export function leerVida(state: Partial<EstadoVida> | null | undefined, hpMax: number): EstadoVida {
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

export function aplicarDano(s: EstadoVida, cantidad: number, reglas: ReglasVida): EstadoVida {
  const deTemporales = Math.min(s.hpTemp, cantidad);
  const aVida = cantidad - deTemporales;
  const hpTemp = s.hpTemp - deTemporales;
  if (aVida === 0) return { ...s, hpTemp };
  if (s.hpCurrent === 0) {
    if (muerto(s)) return { ...s, hpTemp };
    const failures = reglas.damageAtZeroIsFailure ? Math.min(FALLOS_PARA_MORIR, s.deathSaves.failures + 1) : FALLOS_PARA_MORIR;
    return { ...s, hpTemp, stable: false, deathSaves: { ...s.deathSaves, failures } };
  }
  const hpCurrent = Math.max(0, s.hpCurrent - aVida);
  if (hpCurrent > 0) return { ...s, hpTemp, hpCurrent };
  const usados = s.resources.find((r) => r.slug === RUDO)?.used ?? 0;
  if (usados < (reglas.rudoMax ?? 0)) {
    return { ...s, hpTemp, hpCurrent: 1, resources: [...s.resources.filter((r) => r.slug !== RUDO), { slug: RUDO, used: usados + 1 }] };
  }
  return { ...s, hpTemp, hpCurrent: 0, stable: false, deathSaves: { successes: 0, failures: 0 } };
}

/** No pasa del máximo, no resucita, y salir de 0 PG suma una caída (y Agotamiento si no estaba estable). */
export function aplicarCuracion(s: EstadoVida, cantidad: number, reglas: ReglasVida): EstadoVida {
  if (muerto(s)) return s;
  const hpCurrent = Math.min(Math.max(reglas.hpMax, s.hpCurrent), s.hpCurrent + cantidad);
  if (s.hpCurrent > 0 || hpCurrent === 0) return { ...s, hpCurrent };
  return {
    ...s,
    hpCurrent,
    stable: false,
    deathSaves: { successes: 0, failures: 0 },
    falls: s.falls + 1,
    exhaustion: s.stable ? s.exhaustion : Math.min(MAX_AGOTAMIENTO, s.exhaustion + 1),
  };
}

export function aplicarVida(s: EstadoVida, delta: number, reglas: ReglasVida): EstadoVida {
  if (delta === 0) return s;
  return delta < 0 ? aplicarDano(s, -delta, reglas) : aplicarCuracion(s, delta, reglas);
}
