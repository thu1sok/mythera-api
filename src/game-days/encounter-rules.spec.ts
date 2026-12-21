import { autoOrder, nextTurn, OrderEntry, placeInOrder, previousTurn, removeFromTurns, startCombat, TurnState, validateManualOrder } from './encounter-rules';

const e = (id: string, initiative: number | null, dexMod = 0): OrderEntry => ({ id, initiative, dexMod });
const mapOf = (...xs: OrderEntry[]) => new Map(xs.map((x) => [x.id, x]));
const placeAll = (xs: OrderEntry[]) => {
  const byId = mapOf(...xs);
  return xs.reduce<string[]>((order, x) => placeInOrder(order, x, byId), []);
};

describe('el orden: iniciativa, luego Destreza, luego decide el máster', () => {
  it('de mayor a menor iniciativa; los que aún no la tienen, al final', () => {
    expect(placeAll([e('a', 10), e('b', null), e('c', 18), e('d', 3)])).toEqual(['c', 'a', 'd', 'b']);
  });

  it('empate: gana la Destreza más alta', () => {
    expect(placeAll([e('lento', 15, 0), e('rapido', 15, 3)])).toEqual(['rapido', 'lento']);
  });

  it('empate también en Destreza: el que ya estaba no pierde su sitio (lo resuelve el máster)', () => {
    expect(placeAll([e('a', 12, 2), e('b', 12, 2)])).toEqual(['a', 'b']);
    expect(placeAll([e('b', 12, 2), e('a', 12, 2)])).toEqual(['b', 'a']);
  });

  it('colocar a alguien no deshace lo que el máster arrastró entre los demás', () => {
    const xs = [e('a', 20), e('b', 10), e('c', 5)];
    const byId = mapOf(...xs, e('n', 7));
    // El máster puso a c delante de b, contra la regla.
    const manual = ['a', 'c', 'b'];
    expect(placeInOrder(manual, e('n', 7), byId)).toEqual(['a', 'n', 'c', 'b']);
  });

  it('cambiar la iniciativa de alguien lo recoloca, sin duplicarlo', () => {
    const xs = [e('a', 20), e('b', 10), e('c', 5)];
    const moved = e('c', 25);
    expect(placeInOrder(['a', 'b', 'c'], moved, mapOf(...xs, moved))).toEqual(['c', 'a', 'b']);
  });

  it('autoOrder hace lo mismo para todos a la vez y es estable en los empates', () => {
    expect(autoOrder([e('a', 12, 1), e('b', null), e('c', 12, 1), e('d', 12, 4)])).toEqual(['d', 'a', 'c', 'b']);
  });

  it('un orden manual tiene que traer a todos, una vez', () => {
    expect(validateManualOrder(['a', 'b'], ['b', 'a'])).toBeNull();
    expect(validateManualOrder(['a', 'b'], ['a'])).not.toBeNull();
    expect(validateManualOrder(['a', 'b'], ['a', 'a'])).not.toBeNull();
    expect(validateManualOrder(['a', 'b'], ['a', 'x'])).not.toBeNull();
  });
});

describe('el turnero', () => {
  const xs = [e('a', 20), e('b', 15), e('c', 10)];
  const byId = mapOf(...xs);
  const base: TurnState = { order: ['a', 'b', 'c'], round: 0, currentId: null };

  it('empezar: ronda 1, le toca al primero', () => {
    expect(startCombat(base, byId)).toEqual({ order: ['a', 'b', 'c'], round: 1, currentId: 'a' });
  });

  it('siguiente avanza y al dar la vuelta sube la ronda', () => {
    let s = startCombat(base, byId);
    s = nextTurn(s, byId);
    expect(s.currentId).toBe('b');
    s = nextTurn(nextTurn(s, byId), byId);
    expect(s).toEqual(expect.objectContaining({ currentId: 'a', round: 2 }));
  });

  it('atrás deshace, también cruzando la ronda; en la ronda 1 no baja de ahí', () => {
    let s: TurnState = { ...base, round: 2, currentId: 'a' };
    s = previousTurn(s, byId);
    expect(s).toEqual(expect.objectContaining({ currentId: 'c', round: 1 }));
    s = previousTurn(previousTurn(s, byId), byId);
    expect(s).toEqual(expect.objectContaining({ currentId: 'a', round: 1 }));
    expect(previousTurn(s, byId)).toEqual(expect.objectContaining({ currentId: 'a', round: 1 }));
  });

  it('los que no tienen iniciativa no juegan turno', () => {
    const withPending = mapOf(...xs, e('p', null));
    let s: TurnState = { order: ['a', 'b', 'c', 'p'], round: 1, currentId: 'c' };
    s = nextTurn(s, withPending);
    expect(s).toEqual(expect.objectContaining({ currentId: 'a', round: 2 }));
  });

  it('un pendiente que el máster arrastró al medio no descoloca el turno de los demás', () => {
    const withPending = mapOf(...xs, e('p', null));
    const s: TurnState = { order: ['a', 'p', 'b', 'c'], round: 1, currentId: 'b' };
    expect(nextTurn(s, withPending)).toEqual(expect.objectContaining({ currentId: 'c', round: 1 }));
    expect(previousTurn(s, withPending)).toEqual(expect.objectContaining({ currentId: 'a', round: 1 }));
    expect(nextTurn({ ...s, currentId: 'a' }, withPending).currentId).toBe('b');
  });

  it('quitar a alguien que va ANTES del turno actual no cambia a quién le toca', () => {
    const s: TurnState = { order: ['a', 'b', 'c'], round: 3, currentId: 'b' };
    const after = removeFromTurns(s, 'a', byId);
    expect(after).toEqual({ order: ['b', 'c'], round: 3, currentId: 'b' });
  });

  it('quitar a quien le toca pasa el turno al siguiente; si era el último, nueva ronda', () => {
    expect(removeFromTurns({ order: ['a', 'b', 'c'], round: 2, currentId: 'b' }, 'b', byId)).toEqual({ order: ['a', 'c'], round: 2, currentId: 'c' });
    expect(removeFromTurns({ order: ['a', 'b', 'c'], round: 2, currentId: 'c' }, 'c', byId)).toEqual({ order: ['a', 'b'], round: 3, currentId: 'a' });
  });

  it('quitar al último que queda deja el combate sin turno, sin romperse', () => {
    expect(removeFromTurns({ order: ['a'], round: 1, currentId: 'a' }, 'a', mapOf(e('a', 5)))).toEqual({ order: [], round: 1, currentId: null });
  });

  it('antes de empezar el combate no hay turno, quites a quien quites', () => {
    expect(removeFromTurns(base, 'a', byId)).toEqual({ order: ['b', 'c'], round: 0, currentId: null });
  });

  it('unirse a medias: con iniciativa por encima del turno actual espera a la ronda siguiente; por debajo, actúa en esta', () => {
    let s: TurnState = { order: ['a', 'b', 'c'], round: 2, currentId: 'b' };
    const alto = e('alto', 18);
    const bajo = e('bajo', 12);
    const all = mapOf(...xs, alto, bajo);
    s = { ...s, order: placeInOrder(placeInOrder(s.order, alto, all), bajo, all) };
    expect(s.order).toEqual(['a', 'alto', 'b', 'bajo', 'c']);
    s = nextTurn(s, all);
    expect(s.currentId).toBe('bajo');
    s = nextTurn(nextTurn(s, all), all);
    expect(s).toEqual(expect.objectContaining({ round: 3, currentId: 'a' }));
    expect(nextTurn(s, all).currentId).toBe('alto');
  });
});
