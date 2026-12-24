import { aplicarVida, EstadoVida, leerVida } from './hp-order';

const vida = (x: Partial<EstadoVida> = {}): EstadoVida => leerVida({ hpCurrent: 10, ...x }, 20);
const R = { hpMax: 20 };

describe('La orden de vida del máster aplica las reglas de la ficha', () => {
  it('sin PG guardados, la ficha está a vida completa', () => {
    expect(leerVida(undefined, 20).hpCurrent).toBe(20);
    expect(leerVida({ hpCurrent: 0 }, 20).hpCurrent).toBe(0);
  });

  it('el daño se come primero los temporales', () => {
    expect(aplicarVida(vida({ hpTemp: 5 }), -3, R)).toEqual(expect.objectContaining({ hpTemp: 2, hpCurrent: 10 }));
    expect(aplicarVida(vida({ hpTemp: 5 }), -8, R)).toEqual(expect.objectContaining({ hpTemp: 0, hpCurrent: 7 }));
  });

  it('caer a 0 empieza de cero las salvaciones y no baja de 0', () => {
    const s = aplicarVida(vida({ stable: true, deathSaves: { successes: 2, failures: 1 } }), -50, R);
    expect(s).toEqual(expect.objectContaining({ hpCurrent: 0, stable: false, deathSaves: { successes: 0, failures: 0 } }));
  });

  it('daño a 0 PG: muerte; con Desafía a la muerte, un fallo; si lo paran los temporales, nada', () => {
    const caido = vida({ hpCurrent: 0, deathSaves: { successes: 1, failures: 1 } });
    expect(aplicarVida(caido, -1, R).deathSaves).toEqual({ successes: 1, failures: 3 });
    expect(aplicarVida(caido, -1, { ...R, damageAtZeroIsFailure: true }).deathSaves).toEqual({ successes: 1, failures: 2 });
    expect(aplicarVida({ ...caido, hpTemp: 4 }, -4, R)).toEqual({ ...caido, hpTemp: 0 });
  });

  it('Rudo: el golpe que tumba deja a 1 y gasta el uso; sin usos, cae', () => {
    const s = aplicarVida(vida(), -10, { ...R, rudoMax: 1 });
    expect(s.hpCurrent).toBe(1);
    expect(s.resources).toEqual([{ slug: 'rudo/rudo', used: 1 }]);
    expect(aplicarVida(s, -1, { ...R, rudoMax: 1 }).hpCurrent).toBe(0);
    expect(aplicarVida(vida(), -9, { ...R, rudoMax: 1 }).resources).toEqual([]);
  });

  it('curar no pasa del máximo ni resucita', () => {
    expect(aplicarVida(vida(), 50, R).hpCurrent).toBe(20);
    const muerto = vida({ hpCurrent: 0, deathSaves: { successes: 0, failures: 3 } });
    expect(aplicarVida(muerto, 5, R)).toEqual(muerto);
  });

  it('levantarse de 0 suma una caída y un nivel de Agotamiento, salvo si estaba estable', () => {
    expect(aplicarVida(vida({ hpCurrent: 0, falls: 1 }), 1, R)).toEqual(expect.objectContaining({ hpCurrent: 1, falls: 2, exhaustion: 1 }));
    expect(aplicarVida(vida({ hpCurrent: 0, stable: true }), 1, R)).toEqual(expect.objectContaining({ falls: 1, exhaustion: 0, stable: false }));
    expect(aplicarVida(vida({ hpCurrent: 5 }), 1, R)).toEqual(expect.objectContaining({ falls: 0, exhaustion: 0 }));
  });
});
