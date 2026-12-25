import { autoOrder, enterTurns, LAIR_DEX_MOD, lairInitiativeAt, moveByInitiative, nextTurn, OrderEntry, placeInOrder, playedByPosition, previousTurn, removeFromTurns, startCombat, TurnState, validateManualOrder } from './encounter-rules';

const e = (id: string, initiative: number | null, dexMod = 0): OrderEntry => ({ id, initiative, dexMod });
const mapOf = (...xs: OrderEntry[]) => new Map(xs.map((x) => [x.id, x]));
/** Lo que hace la pantalla al arrastrar una fila. */
const drag = (order: string[], from: number, to: number) => {
  const out = [...order];
  out.splice(to, 0, ...out.splice(from, 1));
  return out;
};
/** Un turno cualquiera; si no se dice otra cosa, han jugado los que van delante. */
const st = (order: string[], round: number, currentId: string | null, played = playedByPosition(order, currentId)): TurnState => ({ order, round, currentId, played });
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
  const base: TurnState = st(['a', 'b', 'c'], 0, null);

  it('empezar: ronda 1, le toca al primero', () => {
    expect(startCombat(base, byId)).toEqual(st(['a', 'b', 'c'], 1, 'a'));
  });

  it('siguiente avanza y al dar la vuelta sube la ronda', () => {
    let s = startCombat(base, byId);
    s = nextTurn(s, byId);
    expect(s.currentId).toBe('b');
    s = nextTurn(nextTurn(s, byId), byId);
    expect(s).toEqual(expect.objectContaining({ currentId: 'a', round: 2 }));
  });

  it('atrás deshace, también cruzando la ronda; en la ronda 1 no baja de ahí', () => {
    let s = st(base.order, 2, 'a');
    s = previousTurn(s, byId);
    expect(s).toEqual(expect.objectContaining({ currentId: 'c', round: 1 }));
    s = previousTurn(previousTurn(s, byId), byId);
    expect(s).toEqual(expect.objectContaining({ currentId: 'a', round: 1 }));
    expect(previousTurn(s, byId)).toEqual(expect.objectContaining({ currentId: 'a', round: 1 }));
  });

  it('los que no tienen iniciativa no juegan turno', () => {
    const withPending = mapOf(...xs, e('p', null));
    let s: TurnState = st(['a', 'b', 'c', 'p'], 1, 'c');
    s = nextTurn(s, withPending);
    expect(s).toEqual(expect.objectContaining({ currentId: 'a', round: 2 }));
  });

  it('un pendiente que el máster arrastró al medio no descoloca el turno de los demás', () => {
    const withPending = mapOf(...xs, e('p', null));
    const s: TurnState = st(['a', 'p', 'b', 'c'], 1, 'b');
    expect(nextTurn(s, withPending)).toEqual(expect.objectContaining({ currentId: 'c', round: 1 }));
    expect(previousTurn(s, withPending)).toEqual(expect.objectContaining({ currentId: 'a', round: 1 }));
    expect(nextTurn({ ...s, currentId: 'a' }, withPending).currentId).toBe('b');
  });

  it('quitar a alguien que va ANTES del turno actual no cambia a quién le toca', () => {
    const s: TurnState = st(['a', 'b', 'c'], 3, 'b');
    const after = removeFromTurns(s, 'a', byId);
    expect(after).toEqual(st(['b', 'c'], 3, 'b'));
  });

  it('quitar a quien le toca pasa el turno al siguiente; si era el último, nueva ronda', () => {
    expect(removeFromTurns(st(['a', 'b', 'c'], 2, 'b'), 'b', byId)).toEqual(st(['a', 'c'], 2, 'c'));
    expect(removeFromTurns(st(['a', 'b', 'c'], 2, 'c'), 'c', byId)).toEqual(st(['a', 'b'], 3, 'a'));
  });

  it('quitar al último que queda deja el combate sin turno, sin romperse', () => {
    expect(removeFromTurns(st(['a'], 1, 'a'), 'a', mapOf(e('a', 5)))).toEqual(st([], 1, null));
  });

  it('antes de empezar el combate no hay turno, quites a quien quites', () => {
    expect(removeFromTurns(base, 'a', byId)).toEqual(st(['b', 'c'], 0, null));
  });

  it('unirse a medias: con iniciativa por encima del turno actual espera a la ronda siguiente; por debajo, actúa en esta', () => {
    let s: TurnState = st(['a', 'b', 'c'], 2, 'b');
    const high = e('alto', 18);
    const low = e('bajo', 12);
    const all = mapOf(...xs, high, low);
    s = enterTurns(enterTurns(s, high, all), low, all);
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
  const at = (currentId: string | null, round = 2): TurnState => st(['a', 'b', 'c', 'd'], round, currentId);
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
    expect(removeFromTurns(at('a'), 'a', withFallen('b'))).toEqual(st(['b', 'c', 'd'], 2, 'c'));
    expect(removeFromTurns(at('d'), 'd', withFallen('a'))).toEqual(st(['a', 'b', 'c'], 3, 'b'));
    expect(removeFromTurns(at('a'), 'a', withFallen('b', 'c', 'd'))).toEqual(st(['b', 'c', 'd'], 2, null));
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
    const s3 = nextTurn(st(['g', 'a', 'b'], 2, 'b'), round2);
    expect(s3).toEqual(st(['a', 'g', 'b'], 3, 'a'));
    const round3 = mapOf({ ...lair, initiative: 12 }, ...xs);
    expect(nextTurn(s3, round3).currentId).toBe('g');
    expect(previousTurn(s3, round3)).toEqual(st(['g', 'a', 'b'], 2, 'b'));
  });

  it('mientras su iniciativa no cambie, se queda donde el máster la haya arrastrado', () => {
    const s = nextTurn(st(['a', 'g'], 1, 'g'), mapOf(lair, e('a', 5)));
    expect(s.order).toEqual(['a', 'g']);
  });
});

describe('con la partida en marcha nadie pierde ni repite turno', () => {
  const people = [e('a', 20), e('b', 15), e('c', 10), e('d', 5)];
  const KINDS: [string, (initiative: number) => OrderEntry][] = [
    ['personaje o criatura', (initiative) => e('x', initiative, 3)],
    ['guarida', (initiative) => ({ ...e('x', initiative, LAIR_DEX_MOD), lair: { initiative } })],
  ];
  const slots = [22, 17, 12, 7, 2];
  const pairs = slots.flatMap((from) => slots.filter((to) => to !== from).map((to) => [from, to] as const));
  /** Quién juega, en orden, desde después del turno de ahora hasta que acaba la ronda. */
  const restOfRound = (s: TurnState, byId: Map<string, OrderEntry>) => {
    const out: string[] = [];
    for (let t = nextTurn(s, byId); t.round === s.round && out.length < 20; t = nextTurn(t, byId)) out.push(t.currentId!);
    return out;
  };
  const sorted = (xs: string[]) => [...xs].sort();

  describe.each(KINDS)('%s', (_kind, mover) => {
    it.each([...slots, 15])('entra a %i en cualquier turno: los demás siguen igual, y juega en esta ronda solo si su sitio no ha pasado', (at) => {
      const all = mapOf(...people, mover(at));
      for (const currentId of ['a', 'b', 'c', 'd']) {
        const before = st(['a', 'b', 'c', 'd'], 2, currentId);
        const after = enterTurns(before, mover(at), all);
        const rest = restOfRound(after, all);
        const final = autoOrder([...all.values()]);
        expect([after.currentId, after.round, after.order]).toEqual([currentId, 2, final]);
        expect(rest.filter((x) => x !== 'x')).toEqual(restOfRound(before, mapOf(...people)));
        expect(rest.includes('x')).toBe(final.indexOf('x') > final.indexOf(currentId));
      }
    });

    // Los 20 cambios, en el turno de cada uno de los cinco: las 100 combinaciones.
    it.each(pairs)('de %i a %i en cualquier turno: juegan los que faltaban, y en la ronda siguiente está en su sitio', (from, to) => {
      const before = mapOf(...people, mover(from));
      const order = autoOrder([...before.values()]);
      const final = autoOrder([...people, mover(to)]);
      for (const currentId of order) {
        const state = st(order, 2, currentId);
        const moved = moveByInitiative(state, mover(to), before);
        // Mientras espera, conserva su número y lleva apuntado el nuevo.
        const now = mapOf(...people, moved ? mover(to) : { ...mover(to), initiative: from, nextInitiative: to });
        if (moved) expect(moved).toEqual(final);
        if (currentId === 'x') expect(moved).toBeNull();
        let s: TurnState = { ...state, order: moved ?? order };
        expect([currentId, sorted(restOfRound(s, now))]).toEqual([currentId, sorted(restOfRound(state, before))]);
        for (let i = 0; i < 20 && s.round === 2; i++) s = nextTurn(s, now);
        expect(s).toEqual(st(final, 3, final[0]));
      }
    });

    it.each(slots)('quitarlo estando a %i, sea de quien sea el turno: siguen los que faltaban, en su orden', (at) => {
      const all = mapOf(...people, mover(at));
      const order = autoOrder([...all.values()]);
      for (const currentId of order) {
        const state = st(order, 2, currentId);
        const expected = restOfRound(state, all).filter((x) => x !== 'x');
        const after = removeFromTurns(state, 'x', all);
        expect([...after.order, ...after.played]).not.toContain('x');
        const turns = [after.currentId, ...restOfRound(after, mapOf(...people))];
        if (currentId !== 'x') expect([after.round, ...turns]).toEqual([2, currentId, ...expected]);
        else if (expected.length) expect([after.round, ...turns]).toEqual([2, ...expected]);
        else expect(after).toEqual(st(['a', 'b', 'c', 'd'], 3, 'a'));
      }
    });
  });

  it('solo espera si hace falta: si no le cambia el turno a nadie, se mueve ya', () => {
    const move = (currentId: string | null, to: number, round = 2) => moveByInitiative(st(['a', 'x', 'b', 'c', 'd'], round, currentId), e('x', to), mapOf(...people, e('x', 17)));
    expect(move('a', 7)).toEqual(['a', 'b', 'c', 'x', 'd']);
    expect(move('d', 22)).toEqual(['x', 'a', 'b', 'c', 'd']);
    expect(move('a', 22)).toBeNull();
    expect(move('b', 7)).toBeNull();
    expect(move('x', 7)).toBeNull();
    expect(move('x', 17)).toBeNull();
    expect(move(null, 7, 0)).toEqual(['a', 'b', 'c', 'x', 'd']);
  });

  it('dos cambios esperando a la vez entran los dos, bien colocados', () => {
    const byId = mapOf(e('a', 20), { ...e('b', 15), nextInitiative: 2 }, e('c', 10), { ...e('d', 5), nextInitiative: 25 });
    let s = st(['a', 'b', 'c', 'd'], 2, 'b');
    for (let i = 0; i < 20 && s.round === 2; i++) s = nextTurn(s, byId);
    expect(s).toEqual(st(['d', 'a', 'c', 'b'], 3, 'd'));
  });

  it('quien no ha tirado no marca sitio, aunque lo hayan arrastrado al medio', () => {
    const waiting = e('p', null);
    const place = (order: string[], at: number) => placeInOrder(order, e('x', at), mapOf(...people, waiting, e('x', at)));
    expect(place(['a', 'p', 'b', 'c', 'd'], 7)).toEqual(['a', 'p', 'b', 'c', 'x', 'd']);
    expect(place(['a', 'p', 'b', 'c', 'd'], 2)).toEqual(['a', 'p', 'b', 'c', 'd', 'x']);
    expect(place(['a', 'b', 'c', 'd', 'p'], 2)).toEqual(['a', 'b', 'c', 'd', 'x', 'p']);
    expect(placeInOrder(['p'], e('x', 2), mapOf(waiting, e('x', 2)))).toEqual(['x', 'p']);
  });
});

describe('arrastrar: el orden cambia, los turnos no', () => {
  const ids = ['a', 'b', 'c', 'd', 'f'];
  const byId = mapOf(...ids.map((id, i) => e(id, 25 - 5 * i)));

  it('a cualquiera, a cualquier sitio, en el turno de cualquiera: juegan los que faltaban, una vez, en el orden nuevo', () => {
    let tried = 0;
    for (const currentId of ids) {
      for (let from = 0; from < 5; from++) {
        for (let to = 0; to < 5; to++) {
          if (from === to) continue;
          tried++;
          const order = drag(ids, from, to);
          const left = ids.slice(ids.indexOf(currentId) + 1);
          let s: TurnState = { ...st(ids, 2, currentId), order };
          const turns: string[] = [];
          for (let i = 0; i < left.length; i++) turns.push((s = nextTurn(s, byId)).currentId!);
          expect([currentId, from, to, s.round, turns]).toEqual([currentId, from, to, 2, order.filter((x) => left.includes(x))]);
          expect(nextTurn(s, byId)).toEqual(st(order, 3, order[0]));
        }
      }
    }
    expect(tried).toBe(100);
  });

  it('subir a quien está jugando no hace repetir a los que quedan debajo; «atrás» vuelve a quien jugó antes, no al de arriba', () => {
    const s = { ...st(['a', 'b', 'c', 'd'], 2, 'c'), order: ['c', 'a', 'b', 'd'] };
    const people = mapOf(e('a', 20), e('b', 15), e('c', 10), e('d', 5));
    expect(nextTurn(s, people)).toEqual(st(['c', 'a', 'b', 'd'], 2, 'd', ['a', 'b', 'c']));
    expect(previousTurn(s, people)).toEqual(st(['c', 'a', 'b', 'd'], 2, 'b', ['a']));
    expect(previousTurn(nextTurn(s, people), people)).toEqual(s);
  });

  it('entrar con el orden arrastrado: espera solo si su sitio ya ha pasado', () => {
    const people = [e('a', 20), e('b', 15), e('c', 10), e('d', 5)];
    const enter = (order: string[], currentId: string, played: string[], initiative: number) => {
      const s = enterTurns(st(order, 2, currentId, played), e('x', initiative), mapOf(...people, e('x', initiative)));
      return s.played.includes('x') ? 'espera' : 'juega';
    };
    // Quien juega se fue al final: b, c y d aún no han jugado.
    expect(enter(['b', 'c', 'd', 'a'], 'a', [], 12)).toBe('juega');
    expect(enter(['b', 'c', 'd', 'a'], 'a', [], 22)).toBe('espera');
    // Quien juega subió arriba del todo: a y b ya han jugado.
    expect(enter(['c', 'a', 'b', 'd'], 'c', ['a', 'b'], 17)).toBe('espera');
    expect(enter(['c', 'a', 'b', 'd'], 'c', ['a', 'b'], 7)).toBe('juega');
    expect(enter(['a', 'b', 'c', 'd'], 'd', ['a', 'b', 'c'], 12)).toBe('espera');
  });
});

describe('quién ha jugado ya es de la ronda', () => {
  const people = [e('a', 20), e('b', 15), e('c', 10), e('d', 5)];
  const byId = mapOf(...people);

  it('se llena al pasar turno, se vacía en cada ronda nueva, y «atrás» lo deshace', () => {
    let s = startCombat(st(['a', 'b', 'c', 'd'], 0, null), byId);
    const trail: TurnState[] = [s];
    const seen: string[] = [];
    for (let i = 0; i < 8; i++) {
      s = nextTurn(s, byId);
      trail.push(s);
      seen.push(`${s.round}${s.currentId}:${s.played.join('')}`);
    }
    expect(seen).toEqual(['1b:a', '1c:ab', '1d:abc', '2a:', '2b:a', '2c:ab', '2d:abc', '3a:']);
    for (let i = trail.length - 2; i >= 0; i--) expect((s = previousTurn(s, byId))).toEqual(trail[i]);
  });

  it('a quien se saltó por estar a 0 se le ha pasado el turno: si lo curan, juega en la ronda siguiente', () => {
    const down = mapOf(e('a', 20), { ...e('b', 15), down: true }, e('c', 10), e('d', 5));
    const s = nextTurn(st(['a', 'b', 'c', 'd'], 2, 'a'), down);
    expect(s).toEqual(st(['a', 'b', 'c', 'd'], 2, 'c', ['a', 'b']));
    expect(nextTurn(s, byId).currentId).toBe('d');
    // Si lo curan antes de llegar a él, juega en esta.
    expect(nextTurn(st(['a', 'b', 'c', 'd'], 2, 'a'), byId).currentId).toBe('b');
    // Y el primero de la ronda, igual que los demás.
    const first = nextTurn(st(['a', 'b', 'c', 'd'], 2, 'd'), mapOf({ ...e('a', 20), down: true }, ...people.slice(1)));
    expect(first).toEqual(st(['a', 'b', 'c', 'd'], 3, 'b', ['a']));
  });

  it('un «sin tirar» arrastrado al medio y ya pasado: si su tirada va por debajo del turno, juega en esta ronda', () => {
    const waiting = mapOf(...people, e('p', null));
    const s = nextTurn(st(['a', 'p', 'b', 'c', 'd'], 2, 'a'), waiting);
    expect(s).toEqual(st(['a', 'p', 'b', 'c', 'd'], 2, 'b', ['a', 'p']));
    const rolled = mapOf(...people, e('p', 7));
    expect(enterTurns(s, e('p', 7), rolled)).toEqual(st(['a', 'b', 'c', 'p', 'd'], 2, 'b', ['a']));
    expect(enterTurns(s, e('p', 17), rolled).played.sort()).toEqual(['a', 'p']);
  });

  it('«atrás» vuelve a quien jugó, no a quien entró después por encima y aún no ha jugado', () => {
    const all = mapOf(...people, e('x', 17));
    const s = enterTurns(st(['a', 'b', 'c', 'd'], 2, 'b'), e('x', 17), all);
    expect(s.order).toEqual(['a', 'x', 'b', 'c', 'd']);
    expect(previousTurn(s, all).currentId).toBe('a');
  });

  it('un caído que va por delante no cuenta como que falte alguien por jugar', () => {
    const down = mapOf(e('a', 20), { ...e('b', 15), down: true }, e('c', 10), e('d', 5), e('x', 12));
    expect(enterTurns(st(['b', 'c', 'd', 'a'], 2, 'a', []), e('x', 12), down).played).toEqual(['x']);
    expect(enterTurns(st(['c', 'd', 'a'], 2, 'a', []), e('x', 12), down).played).toEqual(['x']);
  });

  it('entrar antes de empezar o sin nadie jugando', () => {
    expect(enterTurns(st(['b'], 0, null), e('a', 20), byId)).toEqual(st(['a', 'b'], 0, null));
    expect(enterTurns(st([], 2, null), e('a', 20), byId)).toEqual(st(['a'], 2, 'a'));
    expect(enterTurns(st(['a', 'b'], 2, 'b'), e('p', null), byId)).toEqual(st(['a', 'b', 'p'], 2, 'b'));
  });

  /** Partidas largas con todo mezclado; los mismos números cada vez. */
  it.each([1, 2, 3, 4, 5, 6, 7, 8])('partida al azar %i: en cada ronda, cada uno de los que estaban juega exactamente una vez', (seed) => {
    let x = seed * 7919;
    const rnd = (n: number) => (x = (x * 48271) % 2147483647) % n;
    const all = mapOf(...['a', 'b', 'c', 'd', 'f'].map((id) => e(id, 1 + rnd(25), rnd(4))));
    let s = startCombat(st(autoOrder([...all.values()]), 0, null), all);
    let turns = [s.currentId!];
    let atStart = [...s.order];
    let rounds = 0;
    for (let step = 0; step < 3000; step++) {
      const id = s.order[rnd(s.order.length)];
      const what = rnd(10);
      if (what < 3) {
        s = { ...s, order: drag(s.order, rnd(s.order.length), rnd(s.order.length)) };
      } else if (what < 6) {
        const entry = { ...all.get(id)!, initiative: 1 + rnd(25), nextInitiative: null };
        const order = moveByInitiative(s, entry, all);
        all.set(id, order ? entry : { ...all.get(id)!, nextInitiative: entry.initiative });
        if (order) s = { ...s, order };
      } else {
        const before = s.round;
        s = nextTurn(s, all);
        if (s.round !== before) {
          expect([...turns].sort()).toEqual([...atStart].sort());
          expect(s.round).toBe(before + 1);
          for (const [k, v] of all) all.set(k, { ...v, initiative: v.nextInitiative ?? v.initiative, nextInitiative: null });
          turns = [];
          atStart = [...s.order];
          rounds++;
        }
        turns.push(s.currentId!);
      }
    }
    expect(rounds).toBeGreaterThan(100);
  });
});
