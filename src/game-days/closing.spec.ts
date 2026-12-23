import { EncounterTreasure } from '../schema/game-days/encounter.schema';
import { carryOver, givenSummary } from './closing';

const t = (id: string, name: string, quantity: number, over: Partial<EncounterTreasure> = {}): EncounterTreasure => ({ id, kind: 'item', name, quantity, left: quantity, notes: '', given: [], ...over });
const to = (name: string, quantity: number) => ({ name, quantity, at: new Date(0) });

describe('reabrir un encuentro que se quedó a medias', () => {
  it('lo dado, dado está; lo demás vuelve a salir', () => {
    const before = [t('x', 'Espada', 1, { left: 0, given: [to('Ana', 1)] }), t('y', 'Oro', 120, { kind: 'gold', left: 20, given: [to('Ana', 60), to('Bea', 40)] })];
    const out = carryOver([t('a', 'Espada', 1), t('b', 'Oro', 120, { kind: 'gold' }), t('c', 'Mapa', 1)], before);
    expect(out.map((x) => [x.id, x.left, x.given.length])).toEqual([['a', 0, 1], ['b', 20, 2], ['c', 1, 0]]);
  });

  it('dos filas iguales no gastan lo mismo dos veces', () => {
    const out = carryOver([t('a', 'Poción', 1), t('b', 'Poción', 1)], [t('x', 'Poción', 1, { left: 0, given: [to('Ana', 1)] }), t('y', 'Poción', 1)]);
    expect(out.map((x) => x.left)).toEqual([0, 1]);
  });

  it('si el máster baja la cantidad en la aventura, no queda en negativo', () => {
    expect(carryOver([t('a', 'Oro', 50)], [t('x', 'Oro', 120, { given: [to('Ana', 100)] })])[0].left).toBe(0);
  });

  it('un objeto del compendio se reconoce por su slug aunque le cambien el nombre', () => {
    const before = [t('x', 'Espada vieja', 1, { itemSlug: 'espada', left: 0, given: [to('Ana', 1)] })];
    expect(carryOver([t('a', 'Espada', 1, { itemSlug: 'espada' })], before)[0].left).toBe(0);
  });
});

describe('lo repartido, para el registro', () => {
  it('qué y a quién, sumando lo de la misma persona; lo que nadie se llevó no sale', () => {
    const rows = givenSummary([t('y', 'Oro', 120, { kind: 'gold', given: [to('Ana', 60), to('Bea', 40), to('Ana', 5)] }), t('c', 'Mapa', 1)]);
    expect(rows).toEqual([{ name: 'Oro', kind: 'gold', quantity: 65, to: 'Ana' }, { name: 'Oro', kind: 'gold', quantity: 40, to: 'Bea' }]);
  });
});
