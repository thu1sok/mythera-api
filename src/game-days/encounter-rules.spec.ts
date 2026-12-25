import { autoOrder, LAIR_DEX_MOD, lairInitiativeAt, moveLair, nextTurn, OrderEntry, placeInOrder, previousTurn, removeFromTurns, startCombat, turnAfterReorder, TurnState, validateManualOrder } from './encounter-rules';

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
    const high = e('alto', 18);
    const low = e('bajo', 12);
    const all = mapOf(...xs, high, low);
    s = { ...s, order: placeInOrder(placeInOrder(s.order, high, all), low, all) };
    expect(s.order).toEqual(['a', 'alto', 'b', 'bajo', 'c']);
    s = nextTurn(s, all);
    expect(s.currentId).toBe('bajo');
    s = nextTurn(nextTurn(s, all), all);
    expect(s).toEqual(expect.objectContaining({ round: 3, currentId: 'a' }));
    expect(nextTurn(s, all).currentId).toBe('alto');
  });
});

describe('a quien está a 0 se le salta el turno', () => {
  const alive = [e('a', 20), e('b', 15), e('c', 10), e('d', 5)];
  const withFallen = (...fallen: string[]) => mapOf(...alive.map((x) => ({ ...x, down: fallen.includes(x.id) })));
  const at = (currentId: string | null, round = 2): TurnState => ({ order: ['a', 'b', 'c', 'd'], round, currentId });
  const turnAt = (s: TurnState) => [s.round, s.currentId];

  it('adelante y atrás, uno o varios seguidos', () => {
    expect(turnAt(nextTurn(at('a'), withFallen('b')))).toEqual([2, 'c']);
    expect(turnAt(nextTurn(at('a'), withFallen('b', 'c')))).toEqual([2, 'd']);
    expect(turnAt(previousTurn(at('d'), withFallen('b', 'c')))).toEqual([2, 'a']);
  });

  it('también en el borde de la ronda', () => {
    expect(turnAt(nextTurn(at('c'), withFallen('d', 'a')))).toEqual([3, 'b']);
    expect(turnAt(previousTurn(at('b'), withFallen('a', 'd')))).toEqual([1, 'c']);
  });

  it('si cae quien está jugando, se sigue desde su sitio, no desde el principio', () => {
    expect(turnAt(nextTurn(at('b'), withFallen('b')))).toEqual([2, 'c']);
    expect(turnAt(previousTurn(at('c'), withFallen('c')))).toEqual([2, 'b']);
  });

  it('quien se levanta vuelve a jugar en su sitio', () => {
    expect(turnAt(nextTurn(at('a'), withFallen()))).toEqual([2, 'b']);
  });

  it('empezar con el primero caído: le toca al siguiente; con todos, a nadie', () => {
    expect(turnAt(startCombat(at(null, 0), withFallen('a')))).toEqual([1, 'b']);
    expect(turnAt(startCombat(at(null, 0), withFallen('a', 'b', 'c', 'd')))).toEqual([1, null]);
  });

  it('con uno solo en pie, cada paso es una ronda; con ninguno, no corre la ronda', () => {
    expect(turnAt(nextTurn(at('b'), withFallen('a', 'c', 'd')))).toEqual([3, 'b']);
    expect(turnAt(nextTurn(at('b'), withFallen('a', 'b', 'c', 'd')))).toEqual([2, 'b']);
    expect(turnAt(previousTurn(at('b'), withFallen('a', 'b', 'c', 'd')))).toEqual([2, 'b']);
  });

  it('en la ronda 1, atrás desde el primero en pie no va a ningún sitio', () => {
    expect(turnAt(previousTurn(at('b', 1), withFallen('a')))).toEqual([1, 'b']);
    expect(turnAt(previousTurn(at(null, 1), withFallen('a')))).toEqual([1, 'b']);
  });

  it('quitar a quien le toca salta también a los caídos', () => {
    expect(removeFromTurns(at('a'), 'a', withFallen('b'))).toEqual({ order: ['b', 'c', 'd'], round: 2, currentId: 'c' });
    expect(removeFromTurns(at('d'), 'd', withFallen('a'))).toEqual({ order: ['a', 'b', 'c'], round: 3, currentId: 'b' });
    expect(removeFromTurns(at('a'), 'a', withFallen('b', 'c', 'd'))).toEqual({ order: ['b', 'c', 'd'], round: 2, currentId: null });
  });
});

describe('la guarida actúa en su iniciativa fija', () => {
  const rule = { initiative: 20, fromRound: 3, laterInitiative: 12 };
  const lair: OrderEntry = { id: 'g', initiative: 20, dexMod: LAIR_DEX_MOD, lair: rule };

  it('cambia justo en la ronda que dice, y sin segunda parte no cambia nunca', () => {
    expect([1, 2, 3, 9].map((r) => lairInitiativeAt(rule, r))).toEqual([20, 20, 12, 12]);
    expect(lairInitiativeAt({ initiative: 20 }, 9)).toBe(20);
    expect(lairInitiativeAt({ initiative: 20, fromRound: 3, laterInitiative: null }, 9)).toBe(20);
    expect(lairInitiativeAt({ initiative: 20, fromRound: 1, laterInitiative: 0 }, 1)).toBe(0);
  });

  it('pierde los empates, llegue antes o después', () => {
    expect(placeAll([lair, e('a', 20, -2)])).toEqual(['a', 'g']);
    expect(placeAll([e('a', 20, -2), lair])).toEqual(['a', 'g']);
  });

  it('se recoloca al entrar en la ronda, y al volver atrás vuelve a su sitio', () => {
    const xs = [e('a', 15), e('b', 10)];
    const round2 = mapOf(lair, ...xs);
    const s3 = nextTurn({ order: ['g', 'a', 'b'], round: 2, currentId: 'b' }, round2);
    expect(s3).toEqual({ order: ['a', 'g', 'b'], round: 3, currentId: 'a' });
    const round3 = mapOf({ ...lair, initiative: 12 }, ...xs);
    expect(nextTurn(s3, round3).currentId).toBe('g');
    expect(previousTurn(s3, round3)).toEqual({ order: ['g', 'a', 'b'], round: 2, currentId: 'b' });
  });

  it('mientras su iniciativa no cambie, se queda donde el máster la haya arrastrado', () => {
    const s = nextTurn({ order: ['a', 'g'], round: 1, currentId: 'g' }, mapOf(lair, e('a', 5)));
    expect(s.order).toEqual(['a', 'g']);
  });
});

describe('la guarida con la partida en marcha: nadie pierde ni repite turno', () => {
  const people = [e('a', 20), e('b', 15), e('c', 10), e('d', 5)];
  const lairAt = (initiative: number): OrderEntry => ({ id: 'g', initiative, dexMod: LAIR_DEX_MOD, lair: { initiative } });
  const slots = [22, 20, 17, 12, 7, 2];
  const pairs = slots.flatMap((from) => slots.filter((to) => to !== from).map((to) => [from, to] as const));
  /** Quién juega, en orden, desde después del turno de ahora hasta que acaba la ronda. */
  const restOfRound = (s: TurnState, byId: Map<string, OrderEntry>) => {
    const out: string[] = [];
    for (let t = nextTurn(s, byId); t.round === s.round && out.length < 20; t = nextTurn(t, byId)) out.push(t.currentId!);
    return out;
  };
  const sorted = (xs: string[]) => [...xs].sort();

  it.each(slots)('añadirla a %i en cualquier turno: los demás siguen igual, y ella entra en esta ronda solo si aún no ha pasado su sitio', (at) => {
    const all = mapOf(...people, lairAt(at));
    const order = ['a', 'b', 'c', 'd'];
    for (const currentId of order) {
      const before: TurnState = { order, round: 2, currentId };
      const after = { ...before, order: placeInOrder(order, lairAt(at), all) };
      const rest = restOfRound(after, all);
      expect(rest.filter((x) => x !== 'g')).toEqual(restOfRound(before, mapOf(...people)));
      expect(rest.includes('g')).toBe(at <= people.find((x) => x.id === currentId)!.initiative!);
      expect(after.order).toEqual(autoOrder([...all.values()]));
    }
  });

  it.each(pairs)('cambiarla de %i a %i en cualquier turno: juegan los que faltaban, y en la ronda siguiente está en su sitio', (from, to) => {
    const before = mapOf(...people, lairAt(from));
    const order = autoOrder([...before.values()]);
    const final = autoOrder([...people, lairAt(to)]);
    for (const currentId of order) {
      const state: TurnState = { order, round: 2, currentId };
      const moved = moveLair(state, lairAt(to), mapOf(...people, lairAt(to)));
      // Mientras espera, conserva su número viejo y ya lleva la regla nueva.
      const now = mapOf(...people, moved ? lairAt(to) : { ...lairAt(from), lair: { initiative: to } });
      let s: TurnState = { ...state, order: moved ?? order };
      if (moved) expect(moved).toEqual(final);
      expect([currentId, sorted(restOfRound(s, now))]).toEqual([currentId, sorted(restOfRound(state, before))]);
      while (s.round === 2) s = nextTurn(s, now);
      expect(s).toEqual({ order: final, round: 3, currentId: final[0] });
    }
  });

  it('solo espera si hace falta: si no cruza el turno, se mueve ya', () => {
    const at = (currentId: string, to: number) => moveLair({ order: ['a', 'g', 'b', 'c', 'd'], round: 2, currentId }, lairAt(to), mapOf(...people, lairAt(to)));
    expect(at('a', 7)).toEqual(['a', 'b', 'c', 'g', 'd']);
    expect(at('d', 22)).toEqual(['g', 'a', 'b', 'c', 'd']);
    expect(at('a', 22)).toBeNull();
    expect(at('b', 7)).toBeNull();
    expect(at('g', 7)).toBeNull();
    const idle = { order: ['g', 'a', 'b', 'c', 'd'], round: 0, currentId: null };
    expect(moveLair(idle, lairAt(7), mapOf(...people, lairAt(7)))).toEqual(['a', 'b', 'c', 'g', 'd']);
  });

  it.each(slots)('quitarla estando a %i, sea de quien sea el turno: siguen los que faltaban, en su orden', (at) => {
    const all = mapOf(...people, lairAt(at));
    const order = autoOrder([...all.values()]);
    for (const currentId of order) {
      const state: TurnState = { order, round: 2, currentId };
      const expected = restOfRound(state, all).filter((x) => x !== 'g');
      const after = removeFromTurns(state, 'g', all);
      if (currentId !== 'g') {
        expect(after.currentId).toBe(currentId);
        expect([after.round, ...restOfRound(after, mapOf(...people))]).toEqual([2, ...expected]);
      } else if (expected.length) {
        expect([after.round, after.currentId, ...restOfRound(after, mapOf(...people))]).toEqual([2, ...expected]);
      } else {
        expect([after.round, after.currentId]).toEqual([3, 'a']);
      }
    }
  });

  it('quien no ha tirado no marca sitio, aunque lo hayan arrastrado al medio', () => {
    const waiting = e('p', null);
    const place = (order: string[], at: number) => placeInOrder(order, lairAt(at), mapOf(...people, waiting, lairAt(at)));
    expect(place(['a', 'p', 'b', 'c', 'd'], 7)).toEqual(['a', 'p', 'b', 'c', 'g', 'd']);
    expect(place(['a', 'p', 'b', 'c', 'd'], 2)).toEqual(['a', 'p', 'b', 'c', 'd', 'g']);
    expect(place(['a', 'b', 'c', 'd', 'p'], 2)).toEqual(['a', 'b', 'c', 'd', 'g', 'p']);
    expect(placeInOrder(['p'], lairAt(2), mapOf(waiting, lairAt(2)))).toEqual(['g', 'p']);
  });
});

describe('bajar en el orden a quien está jugando', () => {
  const xs = [e('a', 20), e('b', 15), e('c', 10), e('d', 5)];
  const turn = (currentId: string | null, order: string[], down: string[] = [], round = 2) =>
    turnAfterReorder({ order: ['a', 'b', 'c', 'd'], round, currentId }, order, mapOf(...xs.map((x) => ({ ...x, down: down.includes(x.id) }))));

  it('el turno pasa al que iba detrás; los que suben no lo pierden', () => {
    expect(turn('a', ['b', 'c', 'd', 'a'])).toBe('b');
    expect(turn('b', ['a', 'c', 'b', 'd'])).toBe('c');
    expect(turn('a', ['b', 'c', 'a', 'd'], ['b'])).toBe('c');
    expect(turn('a', ['b', 'a', 'c', 'd'], ['b'])).toBe('a');
  });

  it('mover a otro, subir al que juega o reordenar antes de empezar no cambia el turno', () => {
    expect(turn('b', ['a', 'd', 'b', 'c'])).toBe('b');
    expect(turn('c', ['c', 'a', 'b', 'd'])).toBe('c');
    expect(turn('b', ['a', 'b', 'c', 'd'])).toBe('b');
    expect(turn(null, ['b', 'a', 'c', 'd'], [], 0)).toBeNull();
  });
});
