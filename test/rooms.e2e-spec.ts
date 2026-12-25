import { Socket } from 'socket.io-client';
import { Types } from 'mongoose';
import { api, connect, Live, login, next, seedCampaign, seedCharacter, seedUser, startApp } from './live-helpers';

jest.setTimeout(60000);

type Pj = Awaited<ReturnType<typeof seedCharacter>>;
interface P { id: string; name: string; kind: string; userId?: string; characterId?: string; initiative: number | null; armorClass: number | null; hpCurrent: number | null; hpMax: number | null }

const SECRETS = ['Que no se enteren', 'Temblor de raíces', 'Espada de la reina', 'Amuleto sin nombre'];

describe('Salas: abrir un encuentro preparado, tesoros y desvincular (Mongo local mythera_e2e)', () => {
  let live: Live;
  const id: Record<string, string> = {};
  const token: Record<string, string> = {};
  let campaignId: string;
  let vini: Pj;
  let papaya: Pj;
  let enc: string;
  let gd: string;
  const sockets: Socket[] = [];

  const call = (who: string, method: string, path: string, body?: unknown) => api(live.base, token[who], method, path, body);
  const sheet = async (pj: Pj) => (await live.db.collection('charactersheets').findOne({ _id: new Types.ObjectId(pj.sheetId) }))!;
  const state = async (who = 'dm') => (await call(who, 'GET', `/game-days/${gd}/state`)).body;
  const person = async (name: string): Promise<P> => (await state()).encounter.participants.find((p: P) => p.name === name);
  const master = async () => (await call('dm', 'GET', `/encounters/${enc}/master`)).body;
  const open = (who = 'dm', blockId = 'b1') => call(who, 'POST', `/campaigns/${campaignId}/encounters/open`, { blockId });
  const socket = async (who: string) => {
    const s = connect(live.base, token[who]);
    sockets.push(s);
    await next(s, 'connect');
    return s;
  };

  const block = {
    id: 'b1', type: 'encounter', title: 'La cueva', descriptionHtml: '', completed: false,
    creatures: [] as { creatureId: string; quantity: number }[],
    lair: { title: 'Cueva viva', initiative: 20, fromRound: 2, laterInitiative: -5, blocks: [{ title: 'Temblor de raíces', checkKind: 'save', checkTarget: 'dex', dc: 14, successText: 'Nada', failureText: 'Derribado' }] },
    encounterNotes: [{ text: 'Que no se enteren' }, { text: '   ' }],
    looseTreasures: [{ name: 'Amuleto sin nombre', quantity: 2 }],
    treasureItems: [] as { itemId: string; quantity: number }[],
    goldAmount: 120,
  };

  beforeAll(async () => {
    live = await startApp();
    await live.db.dropDatabase();
    await live.app.get('PlayerModel').syncIndexes();
    for (const u of ['dm', 'otrodm', 'ana', 'bea', 'cris']) {
      id[u] = await seedUser(live.db, u);
      token[u] = await login(live.base, u);
    }
    campaignId = await seedCampaign(live.db, id.dm);
    vini = await seedCharacter(live.db, 'Vinicius', { campaignId, userId: id.ana, state: { hpCurrent: 20, conditions: [] } });
    papaya = await seedCharacter(live.db, 'Papaya', { campaignId, state: { hpCurrent: 10, conditions: [] } });
    const wolf = await live.db.collection('compendium_creatures').insertOne({ name: 'Lobo', slug: 'lobo-e2e', armorClass: 13, hitPoints: 11, challengeRating: '1/4', xp: 200, abilityScores: { dex: 15 } });
    const sword = await live.db.collection('compendiumitems').insertOne({ name: 'Espada de la reina', slug: 'espada-e2e', category: 'WEAPON' });
    block.creatures = [{ creatureId: String(wolf.insertedId), quantity: 2 }, { creatureId: String(new Types.ObjectId()), quantity: 3 }];
    block.treasureItems = [{ itemId: String(sword.insertedId), quantity: 1 }];
  });

  afterAll(async () => {
    sockets.forEach((s) => s.close());
    await live.db.dropDatabase();
    await live.close();
  });

  it('los PX viejos de 200 se leen con los de su valor de desafío', async () => {
    expect((await call('dm', 'GET', `/compendium/creatures/${block.creatures[0].creatureId}`)).body.xp).toBe(50);
  });

  it('la aventura guarda guarida, notas y tesoros, y rechaza lo que no cuadra', async () => {
    const adventures = (b: unknown) => ({ adventures: [{ id: 'a1', title: 'El bosque', hexes: [{ id: 'h1', row: 0, col: 0, events: [{ id: 'e1', type: 'encounter', title: 'Emboscada', blockGroups: [{ id: 'g1', title: 'G', blocks: [b] }] }] }] }] });
    const r = await call('dm', 'PATCH', `/campaigns/${campaignId}`, adventures(block));
    expect(r.status).toBe(200);
    const saved = r.body.adventures[0].hexes[0].events[0].blockGroups[0].blocks[0];
    expect(saved.lair).toEqual(expect.objectContaining({ title: 'Cueva viva', initiative: 20, fromRound: 2, laterInitiative: -5 }));
    expect(saved.lair.blocks[0]).toEqual(expect.objectContaining({ checkTarget: 'dex', dc: 14, failureText: 'Derribado' }));
    expect(saved.encounterNotes).toEqual([{ id: expect.any(String), text: 'Que no se enteren' }]);
    expect(saved.looseTreasures).toEqual([{ id: expect.any(String), name: 'Amuleto sin nombre', quantity: 2, notes: '' }]);
    expect((await call('dm', 'PATCH', `/campaigns/${campaignId}`, adventures({ ...block, lair: { ...block.lair, fromRound: 1 } }))).status).toBe(400);
  });

  it('solo la abre el máster de esa campaña', async () => {
    expect((await open('ana')).status).toBe(403);
    expect((await open('otrodm')).status).toBe(403);
    expect((await open('dm', 'no-existe')).status).toBe(404);
    expect(await live.db.collection('game_days').countDocuments()).toBe(0);
  });

  it('abrir partida a secas, sin encuentro, tampoco puede nadie más', async () => {
    for (const who of ['ana', 'otrodm']) expect((await call(who, 'POST', `/campaigns/${campaignId}/game-days`, {})).status).toBe(403);
    expect(await live.db.collection('game_days').countDocuments()).toBe(0);
  });

  it('entran solos los del grupo y las criaturas, y a los jugadores les llega el aviso', async () => {
    const [ana, cris] = [await socket('ana'), await socket('cris')];
    const intruder = jest.fn();
    cris.on('encounter:room-opened', intruder);
    const notice = next(ana, 'encounter:room-opened');
    const r = await open();
    expect(r.status).toBe(201);
    expect(r.body.missingCreatures).toBe(3);
    ({ encounterId: enc, gameDayId: gd } = r.body);
    expect(await notice).toEqual({ gameDayId: gd, encounterId: enc, title: 'La cueva', campaignTitle: 'Campaña e2e' });
    expect(intruder).not.toHaveBeenCalled();

    const s = await state();
    expect(s.encounter.participants.map((p: P) => p.name).sort()).toEqual(['Cueva viva', 'Lobo 1', 'Lobo 2', 'Papaya', 'Vinicius']);
    expect(await person('Lobo 2')).toEqual(expect.objectContaining({ kind: 'creature', initiative: null }));
    expect(await person('Cueva viva')).toEqual(expect.objectContaining({ kind: 'lair', initiative: 20, armorClass: null, hpMax: null }));
    expect((await person('Vinicius')).userId).toBe(id.ana);
    expect((await person('Papaya')).userId).toBeUndefined();
  });

  it('pulsarlo otra vez lleva a la misma, sin duplicar a nadie', async () => {
    const r = await open();
    expect([r.body.encounterId, r.body.gameDayId]).toEqual([enc, gd]);
    expect((await state()).encounter.participants).toHaveLength(5);
    for (const who of ['ana', 'otrodm']) expect((await open(who)).status).toBe(403);
  });

  it('tirando iniciativas: ni vidas, ni CA, ni estados a nadie, tampoco al máster, ni por la API ni por el socket', async () => {
    const [ana, dm] = [await socket('ana'), await socket('dm')];
    const seen: Record<string, unknown[]> = { ana: [], dm: [] };
    ana.onAny((...x) => seen.ana.push(x));
    dm.onAny((...x) => seen.dm.push(x));
    for (const s of [ana, dm]) await s.emitWithAck('game-day:enter', { gameDayId: gd });
    const wolf = (await person('Lobo 1')).id;
    const setNumbers = (ca: number, max: number, pg: number, conditions: string[]) => live.db.collection('encounters').updateOne({ _id: new Types.ObjectId(enc), 'participants.id': wolf }, { $set: { 'participants.$.armorClass': ca, 'participants.$.hpMax': max, 'participants.$.hpCurrent': pg, 'participants.$.conditions': conditions } });
    await setNumbers(99717, 99718, 0, ['Aturdidísimo']);
    const theirs = (await person('Vinicius')).id;

    for (const [who, id] of [['dm', wolf], ['ana', theirs], ['dm', theirs]]) {
      expect((await call(who, 'POST', `/encounters/${enc}/participants/${id}/hp`, { delta: -1, sheet: { hpMax: 20 } })).status).toBe(409);
    }
    seen.ana.push(await call('ana', 'POST', `/encounters/${enc}/initiative`, { participantId: theirs, value: 9, method: 'rolled' }));
    seen.dm.push(await call('dm', 'POST', `/encounters/${enc}/initiative`, { participantId: wolf, value: 7, method: 'typed' }));
    expect((await call('ana', 'POST', `/encounters/${enc}/initiative/roll`)).status).toBe(403);
    const rolled = await call('dm', 'POST', `/encounters/${enc}/initiative/roll`);
    seen.dm.push(rolled);
    for (const who of ['ana', 'dm']) seen[who].push(await state(who), await call(who, 'GET', `/game-days/${gd}/log`));
    await new Promise((r) => setTimeout(r, 300));

    for (const who of ['ana', 'dm']) {
      const all = JSON.stringify(seen[who]);
      expect(all).toContain('game-day:state');
      expect(all).toContain('"phase":"initiative"');
      expect(all).not.toContain('"phase":"combat"');
      for (const x of ['99717', '99718', 'Aturdidísimo', '"down":true']) expect(all).not.toContain(x);
      expect(all).not.toMatch(/"(armorClass|hpCurrent|hpMax)":\d/);
    }
    // Las criaturas se tiran solas; la que el máster escribió se queda como la puso, y nadie tira por un jugador.
    const byName = (name: string) => rolled.body.participants.find((p: P) => p.name === name);
    expect(byName('Lobo 1')).toEqual(expect.objectContaining({ initiative: 7, initiativeMethod: 'typed' }));
    expect(byName('Lobo 2')).toEqual(expect.objectContaining({ initiative: expect.any(Number), initiativeMethod: 'auto' }));
    expect(byName('Papaya').initiative).toBeNull();
    expect(byName('Cueva viva').initiative).toBe(20);

    // Al empezar la partida aparecen, y a cada cual lo suyo.
    await setNumbers(13, 11, 11, []);
    expect((await call('dm', 'POST', `/encounters/${enc}/combat`)).body.phase).toBe('combat');
    expect(await person('Lobo 1')).toEqual(expect.objectContaining({ armorClass: 13, hpCurrent: 11, hpMax: 11 }));
    expect((await state('ana')).encounter).toEqual(expect.objectContaining({ phase: 'combat', participants: expect.arrayContaining([expect.objectContaining({ name: 'Lobo 1', hpCurrent: null, armorClass: null })]) }));
  });

  it('a la mesa no le llega nada de lo del máster, ni por la API ni por el socket', async () => {
    const ana = await socket('ana');
    const seen: unknown[] = [];
    ana.onAny((_e, x) => seen.push(x));
    await ana.emitWithAck('game-day:enter', { gameDayId: gd });
    const wolf = await person('Lobo 1');
    await call('dm', 'POST', `/encounters/${enc}/participants/${wolf.id}/hp`, { delta: -1 });
    await call('dm', 'POST', `/encounters/${enc}/notes`, { text: 'Que no se enteren tampoco de esta' });
    await new Promise((r) => setTimeout(r, 300));
    seen.push(await state('ana'), (await call('ana', 'GET', `/game-days/${gd}/state`)).body);
    expect(seen.length).toBeGreaterThan(2);
    for (const s of SECRETS) expect(JSON.stringify(seen)).not.toContain(s);
    expect((await call('ana', 'GET', `/encounters/${enc}/master`)).status).toBe(403);
    const m = await master();
    expect(m.lair.blocks[0].title).toBe('Temblor de raíces');
    expect(m.notes.map((n: { text: string }) => n.text)).toEqual(['Que no se enteren', 'Que no se enteren tampoco de esta']);
    expect(m.treasures.map((t: { name: string; left: number }) => [t.name, t.left])).toEqual([['Espada de la reina', 1], ['Amuleto sin nombre', 2], ['Piezas de oro', 120]]);
  });

  it('la CA y la vida de las criaturas no salen de la API hacia un jugador; al máster sí', async () => {
    const [ana, dm] = [await socket('ana'), await socket('dm')];
    const seen: unknown[] = [];
    const seenByDm: any[] = [];
    ana.onAny((...x) => seen.push(x));
    dm.on('game-day:state', (x) => seenByDm.push(x));
    for (const s of [ana, dm]) await s.emitWithAck('game-day:enter', { gameDayId: gd });
    const wolf = (await person('Lobo 1')).id;
    // Uno con cifras que no se puedan confundir con nada.
    const setNumbers = (ca: number, max: number, pg: number) => live.db.collection('encounters').updateOne({ _id: new Types.ObjectId(enc), 'participants.id': wolf }, { $set: { 'participants.$.armorClass': ca, 'participants.$.hpMax': max, 'participants.$.hpCurrent': pg } });
    await setNumbers(99717, 99718, 99718);
    await call('dm', 'POST', `/encounters/${enc}/participants/${wolf}/hp`, { delta: -5 });
    await call('dm', 'POST', `/encounters/${enc}/creatures`, { creatureId: block.creatures[0].creatureId, count: 1 });
    const theirs = (await person('Vinicius')).id;
    seen.push(await call('ana', 'POST', `/encounters/${enc}/initiative`, { participantId: theirs, value: 9, method: 'typed' }));
    seen.push(await call('ana', 'POST', `/encounters/${enc}/participants/${theirs}/hp`, { delta: -1, sheet: { hpMax: 20 } }));
    seen.push(await call('ana', 'POST', `/encounters/${enc}/participants/${theirs}/conditions`, { add: 'cegado' }));
    seen.push(await state('ana'), await call('ana', 'GET', `/game-days/${gd}/log`), await call('ana', 'GET', `/campaigns/${campaignId}/game-days/open`), await call('ana', 'GET', '/game-days'));
    // Reconectar lo vuelve a pedir todo: tampoco entonces.
    ana.disconnect();
    const other = await socket('ana');
    other.onAny((...x) => seen.push(x));
    await other.emitWithAck('game-day:enter', { gameDayId: gd });
    await call('dm', 'POST', `/encounters/${enc}/participants/${wolf}/hp`, { delta: 1 });
    await new Promise((r) => setTimeout(r, 300));

    const all = JSON.stringify(seen);
    expect(all).toContain('Lobo 1');
    expect(all.match(/game-day:state/g)!.length).toBeGreaterThanOrEqual(4);
    expect(all).toContain('log:entries');
    for (const x of ['99717', '99718', '99713', '99714', 'creatureId']) expect(all).not.toContain(x);
    for (const e of [...all.matchAll(/"kind":"creature"[^}]*/g)]) expect(e[0]).not.toMatch(/"(armorClass|hpCurrent|hpMax)":\d/);
    // Los personajes no cambian: su golpe se lee con la vida que le queda.
    const golpe = (await call('ana', 'GET', `/game-days/${gd}/log`)).body.find((l: any) => l.type === 'damage' && l.participantName === 'Vinicius');
    expect(golpe.data).toEqual(expect.objectContaining({ after: 19, max: 20 }));

    expect(seenByDm[seenByDm.length - 1].encounter.participants.find((x: P) => x.id === wolf)).toEqual(expect.objectContaining({ armorClass: 99717, hpCurrent: 99714 }));
    expect((await call('dm', 'GET', `/game-days/${gd}/log`)).body.some((l: any) => l.type === 'damage' && l.data.max === 99718)).toBe(true);

    // Todo como estaba, para lo que sigue.
    await setNumbers(13, 11, 10);
    await call('dm', 'DELETE', `/encounters/${enc}/participants/${(await person('Lobo 3')).id}`);
    await live.db.collection('charactersheets').updateOne({ _id: new Types.ObjectId(vini.sheetId) }, { $set: { 'state.hpCurrent': 20, 'state.conditions': [] } });
  });

  it('elegir personaje ocupa el asiento que ya tenía, también en el encuentro', async () => {
    expect((await call('cris', 'POST', `/game-days/${gd}/join`, { characterId: vini.characterId })).status).toBe(409);
    expect((await call('cris', 'POST', `/game-days/${gd}/join`, { characterId: papaya.characterId })).status).toBe(201);
    const s = await state();
    expect(s.gameDay.players).toHaveLength(2);
    expect(s.encounter.participants).toHaveLength(5);
    expect((await person('Papaya')).userId).toBe(id.cris);
  });

  it('un jugador solo mira: turno, guarida, notas, tesoros y reiniciar son del máster', async () => {
    const t = (await master()).treasures[0];
    const to = (await person('Vinicius')).id;
    const routes: [string, string, unknown?][] = [
      ['POST', 'combat'], ['POST', 'initiative/roll'], ['POST', 'next'], ['POST', 'previous'], ['POST', 'restart'], ['POST', 'end', {}],
      ['PUT', 'order', { order: [] }], ['POST', 'creatures', { creatureId: block.creatures[0].creatureId, count: 1 }],
      ['PUT', 'lair', { lair: null }], ['PUT', 'lair', { lair: { initiative: 5 } }],
      ['POST', 'notes', { text: 'x' }], ['DELETE', `notes/${(await master()).notes[0].id}`],
      ['POST', `treasures/${t.id}/give`, { participantId: to }],
      ['POST', `participants/${(await person('Lobo 1')).id}/hp`, { delta: -5 }],
      ['POST', `participants/${(await person('Lobo 1')).id}/conditions`, { add: 'cegado' }],
      ['POST', 'initiative', { participantId: (await person('Cueva viva')).id, value: 1, method: 'typed' }],
      ['DELETE', `participants/${(await person('Lobo 1')).id}`],
    ];
    const before = JSON.stringify([(await state()).encounter, await master()]);
    for (const [m, route, body] of routes) expect([route, (await call('ana', m, `/encounters/${enc}/${route}`, body)).status]).toEqual([route, 403]);
    expect(JSON.stringify([(await state()).encounter, await master()])).toBe(before);
  });

  describe('los turnos', () => {
    const post = (path: string, body?: unknown) => call('dm', 'POST', `/encounters/${enc}/${path}`, body);
    const turn = (e: { round: number; currentId: string; participants: P[] }) => [e.round, e.participants.find((p) => p.id === e.currentId)?.name];
    const setIni = async (name: string, value: number) => post('initiative', { participantId: (await person(name)).id, value, method: 'typed' });
    /** Reiniciar vuelve a pedir iniciativas: las mismas de antes, y a jugar. */
    const startOver = async () => {
      await post('restart');
      await setIni('Vinicius', 18); await setIni('Papaya', 15); await setIni('Lobo 1', 12); await setIni('Lobo 2', 10);
      return post('combat');
    };

    it('se salta a una criatura a 0 pero no a un personaje a 0, y la guarida cambia de sitio en su ronda', async () => {
      expect(turn((await startOver()).body)).toEqual([1, 'Cueva viva']);
      await post(`participants/${(await person('Lobo 1')).id}/hp`, { delta: -99 });
      await call('ana', 'POST', `/character-sheets/${vini.sheetId}/hp`, { delta: -99, hpMax: 20 });
      // Vinicius está a 0: le toca igual, que es cuando tira su salvación contra muerte.
      expect((await sheet(vini)).state.hpCurrent).toBe(0);
      expect(turn((await post('next')).body)).toEqual([1, 'Vinicius']);
      expect(turn((await post('next')).body)).toEqual([1, 'Papaya']);
      expect(turn((await post('next')).body)).toEqual([1, 'Lobo 2']);
      // Ronda 2: la guarida pasa a actuar la última, en la -5.
      expect(turn((await post('next')).body)).toEqual([2, 'Vinicius']);
      expect((await person('Cueva viva')).initiative).toBe(-5);
      await post('next');
      await post('next');
      expect(turn((await post('next')).body)).toEqual([2, 'Cueva viva']);
      expect(turn((await post('next')).body)).toEqual([3, 'Vinicius']);
      for (let i = 0; i < 4; i++) await post('previous');
      expect(turn((await post('previous')).body)).toEqual([1, 'Lobo 2']);
      expect((await person('Cueva viva')).initiative).toBe(20);
    });

    it('muerto del todo (tres fallos, o Agotamiento 6) ya no juega', async () => {
      const put = (x: Record<string, unknown>) => live.db.collection('charactersheets').updateOne({ _id: new Types.ObjectId(vini.sheetId) }, { $set: x });
      for (const [dead, alive] of [
        [{ 'state.deathSaves': { successes: 1, failures: 3 } }, { 'state.deathSaves': { successes: 1, failures: 2 } }],
        [{ 'state.exhaustion': 6 }, { 'state.exhaustion': 5 }],
      ]) {
        await put(dead);
        await startOver();
        expect(turn((await post('next')).body)).toEqual([1, 'Papaya']);
        await put(alive);
        await startOver();
        expect(turn((await post('next')).body)).toEqual([1, 'Vinicius']);
      }
      await put({ 'state.exhaustion': 0 });
      await call('ana', 'POST', `/character-sheets/${vini.sheetId}/hp`, { delta: 5, hpMax: 20 });
      expect((await sheet(vini)).state.hpCurrent).toBe(5);
    });

    it('la guarida no tiene vida ni estados, y su iniciativa a mano, dada en su turno, espera a la ronda siguiente', async () => {
      const g = (await person('Cueva viva')).id;
      expect((await post(`participants/${g}/hp`, { delta: -5 })).status).toBe(400);
      expect((await post(`participants/${g}/conditions`, { add: 'cegado' })).status).toBe(400);
      await setIni('Cueva viva', 11);
      expect(await person('Cueva viva')).toEqual(expect.objectContaining({ initiative: 20, lair: expect.objectContaining({ initiative: 11 }) }));
    });

    it('reiniciar vuelve a tirar iniciativas, con la guarida en la suya, sin curar a nadie', async () => {
      for (let i = 0; i < 6; i++) await post('next');
      expect((await person('Cueva viva')).initiative).toBe(-5);
      const r = (await post('restart')).body;
      expect([r.phase, r.round, r.currentId, r.combatStartedAt]).toEqual(['initiative', 0, null, undefined]);
      expect(r.participants.map((p: P) => [p.name, p.initiative]).sort()).toEqual([['Cueva viva', 11], ['Lobo 1', null], ['Lobo 2', null], ['Papaya', null], ['Vinicius', null]]);
      expect(r.participants.find((p: P) => p.id === r.order[0]).name).toBe('Cueva viva');
      for (const p of r.participants) expect([p.armorClass, p.hpCurrent, p.hpMax]).toEqual([null, null, null]);
      for (const route of ['next', 'previous', 'restart']) expect((await post(route)).status).toBe(409);
      // Se empieza sin haber tirado: las criaturas entran con la suya, y los jugadores cuando la den.
      const c = (await post('combat')).body;
      expect(c.participants.filter((p: P) => p.initiative === null).map((p: P) => p.name).sort()).toEqual(['Papaya', 'Vinicius']);
      expect((await startOver()).status).toBe(201);
      expect(turn((await state()).encounter)).toEqual([1, 'Vinicius']);
      expect((await person('Lobo 1')).hpCurrent).toBe(0);
      expect((await sheet(vini)).state.hpCurrent).toBe(5);
    });
  });

  describe('la guarida desde dentro', () => {
    const put = (lair: unknown, who = 'dm') => call(who, 'PUT', `/encounters/${enc}/lair`, { lair });
    const orderOf = (e: { order: string[]; participants: P[] }) => e.order.map((x) => e.participants.find((p) => p.id === x)!.name);
    let original: any;

    it('quitarla con el turno suyo pasa al siguiente', async () => {
      original = (await master()).lair;
      let e = (await state()).encounter;
      const lairId = (await person(original.title)).id;
      for (let i = 0; i < 6 && e.currentId !== lairId; i++) e = (await call('dm', 'POST', `/encounters/${enc}/next`)).body;
      expect(e.currentId).toBe(lairId);
      expect((await put(null)).body.lair).toBeNull();
      e = (await state()).encounter;
      expect(e.participants.map((p: P) => p.kind)).not.toContain('lair');
      expect(e.order).toHaveLength(4);
      expect(e.order).toContain(e.currentId);
      expect((await master()).lair).toBeNull();
    });

    it('se añade a mitad de partida, en su sitio de esta ronda, sin mover el turno; a la mesa solo le llega cuándo actúa', async () => {
      const before = (await state()).encounter;
      const ana = await socket('ana');
      const seen: unknown[] = [];
      ana.onAny((...x) => seen.push(x));
      await ana.emitWithAck('game-day:enter', { gameDayId: gd });
      const plan = { title: 'Cripta', initiative: 16, fromRound: null, laterInitiative: null, blocks: [{ title: 'Manos frías', descriptionHtml: '<p>Suben del suelo</p>', checkKind: 'save', checkTarget: 'Fuerza', dc: 13, successText: 'Nada', failureText: 'Apresado' }] };
      const r = await put(plan);
      expect(r.status).toBe(200);
      expect(r.body.lair).toEqual(expect.objectContaining({ title: 'Cripta', blocks: [expect.objectContaining({ title: 'Manos frías', dc: 13 })] }));
      const e = (await state()).encounter;
      expect([e.round, e.currentId]).toEqual([before.round, before.currentId]);
      expect(orderOf(e)).toEqual(['Vinicius', 'Cripta', 'Papaya', 'Lobo 1', 'Lobo 2']);
      await new Promise((x) => setTimeout(x, 200));
      seen.push(await state('ana'), await call('ana', 'GET', `/game-days/${gd}/log`));
      expect(JSON.stringify(seen)).toContain('Cripta');
      for (const x of ['Manos frías', 'Suben del suelo', 'Apresado']) expect(JSON.stringify(seen)).not.toContain(x);
    });

    it('cambiarla no la duplica: el texto no la mueve de donde está, la iniciativa sí', async () => {
      const ids = (await state()).encounter.order;
      const lair = (await person('Cripta')).id;
      const dragged = [lair, ...ids.filter((x: string) => x !== lair)];
      await call('dm', 'PUT', `/encounters/${enc}/order`, { order: dragged });
      await put({ title: 'Cripta helada', initiative: 16 });
      expect((await state()).encounter.order).toEqual(dragged);
      await put({ title: 'Cripta helada', initiative: 11 });
      expect(orderOf((await state()).encounter)).toEqual(['Vinicius', 'Papaya', 'Lobo 1', 'Cripta helada', 'Lobo 2']);
      for (const bad of [undefined, 'x', { title: 'sin iniciativa' }, { initiative: 99 }]) expect([bad, (await put(bad)).status]).toEqual([bad, 400]);
    });

    it('con la ronda pasada entra ya en su segunda iniciativa', async () => {
      for (let i = 0; i < 6 && (await state()).encounter.round < 2; i++) await call('dm', 'POST', `/encounters/${enc}/next`);
      expect((await state()).encounter.round).toBe(2);
      await put({ title: 'Tarde', initiative: 20, fromRound: 2, laterInitiative: -5 });
      expect((await person('Tarde')).initiative).toBe(-5);
      await put(original);
      expect((await master()).lair.blocks[0].title).toBe('Temblor de raíces');
    });
  });

  describe('la guarida con la partida en marcha: a quién le toca después', () => {
    const post = (path: string, body?: unknown) => call('dm', 'POST', `/encounters/${enc}/${path}`, body);
    const put = async (lair: unknown) => {
      expect((await call('dm', 'PUT', `/encounters/${enc}/lair`, { lair })).status).toBe(200);
      return (await state()).encounter;
    };
    type E = { round: number; currentId: string; order: string[]; participants: P[] };
    const nameOf = (e: E, x: string) => e.participants.find((p) => p.id === x)?.name;
    const names = (e: E) => e.order.map((x) => nameOf(e, x));
    /** «2 Papaya», y así hasta haber pasado `n` turnos. */
    const pass = async (n: number) => {
      const out: string[] = [];
      for (let i = 0; i < n; i++) {
        const e = (await post('next')).body;
        out.push(`${e.round} ${nameOf(e, e.currentId)}`);
      }
      return out;
    };
    const now = async () => {
      const e = (await state()).encounter;
      return `${e.round} ${nameOf(e, e.currentId)}`;
    };
    let before: unknown;

    beforeAll(async () => {
      before = (await master()).lair;
    });
    afterAll(() => put(before));
    /** Vinicius 18, Papaya 15, Lobo 1 12, Lobo 2 10, todos en pie y sin guarida; juega el primero. */
    beforeEach(async () => {
      await put(null);
      await post('restart');
      await live.db.collection('charactersheets').updateMany({}, { $set: { 'state.hpCurrent': 10 } });
      for (const [name, value] of [['Vinicius', 18], ['Papaya', 15], ['Lobo 1', 12], ['Lobo 2', 10]] as const) await post('initiative', { participantId: (await person(name)).id, value, method: 'typed' });
      await post('combat');
      for (const name of ['Lobo 1', 'Lobo 2']) await post(`participants/${(await person(name)).id}/hp`, { delta: 99 });
      expect(await now()).toBe('1 Vinicius');
    });

    it('añadida a media ronda: por debajo del turno juega en esta; por encima, en la siguiente', async () => {
      await pass(1);
      const e = await put({ title: 'Cueva', initiative: 11 });
      expect(names(e)).toEqual(['Vinicius', 'Papaya', 'Lobo 1', 'Cueva', 'Lobo 2']);
      expect(await now()).toBe('1 Papaya');
      expect(await pass(4)).toEqual(['1 Lobo 1', '1 Cueva', '1 Lobo 2', '2 Vinicius']);
      await put(null);
      await pass(2);
      expect(names(await put({ title: 'Cueva', initiative: 20 }))[0]).toBe('Cueva');
      expect(await now()).toBe('2 Lobo 1');
      expect(await pass(3)).toEqual(['2 Lobo 2', '3 Cueva', '3 Vinicius']);
    });

    it('con un «sin tirar» arrastrado al medio, entra en su sitio y no pegada a él', async () => {
      const added = (await post('manual', { name: 'Tarde' })).body;
      const late = added.participants.find((p: P) => p.name === 'Tarde').id;
      const rest = added.order.filter((x: string) => x !== late);
      await call('dm', 'PUT', `/encounters/${enc}/order`, { order: [rest[0], late, ...rest.slice(1)] });
      expect(names(await put({ title: 'Cueva', initiative: 11 }))).toEqual(['Vinicius', 'Tarde', 'Papaya', 'Lobo 1', 'Cueva', 'Lobo 2']);
      await call('dm', 'DELETE', `/encounters/${enc}/participants/${late}`);
    });

    it('editarle los bloques no mueve nada, ni siquiera en su turno', async () => {
      await put({ title: 'Cueva', initiative: 16 });
      await pass(1);
      const old = (await state()).encounter;
      expect(await now()).toBe('1 Cueva');
      const e = await put({ title: 'Cueva helada', initiative: 16, blocks: [{ title: 'Hielo', checkKind: 'save', checkTarget: 'Destreza', dc: 15 }] });
      expect([e.round, e.currentId, e.order]).toEqual([old.round, old.currentId, old.order]);
      expect((await master()).lair.blocks[0].title).toBe('Hielo');
      expect(await pass(1)).toEqual(['1 Papaya']);
    });

    it('cambiarle la iniciativa en su turno: los demás juegan, y ella se mueve en la ronda siguiente', async () => {
      await put({ title: 'Cueva', initiative: 16 });
      await pass(1);
      const e = await put({ title: 'Cueva', initiative: 5 });
      expect([await now(), names(e)]).toEqual(['1 Cueva', ['Vinicius', 'Cueva', 'Papaya', 'Lobo 1', 'Lobo 2']]);
      expect(await person('Cueva')).toEqual(expect.objectContaining({ initiative: 16, lair: expect.objectContaining({ initiative: 5 }) }));
      expect(await pass(4)).toEqual(['1 Papaya', '1 Lobo 1', '1 Lobo 2', '2 Vinicius']);
      expect((await person('Cueva')).initiative).toBe(5);
      expect(await pass(5)).toEqual(['2 Papaya', '2 Lobo 1', '2 Lobo 2', '2 Cueva', '3 Vinicius']);
      // De la última a la primera, también en su turno: nadie repite.
      await pass(4);
      await put({ title: 'Cueva', initiative: 20 });
      expect(await pass(2)).toEqual(['4 Cueva', '4 Vinicius']);
    });

    it('si ya ha jugado no repite; si aún no, no se queda sin turno; y si no cruza el turno, se mueve ya', async () => {
      await put({ title: 'Cueva', initiative: 16 });
      await pass(2);
      await post('initiative', { participantId: (await person('Cueva')).id, value: 11, method: 'typed' });
      expect(await pass(3)).toEqual(['1 Lobo 1', '1 Lobo 2', '2 Vinicius']);
      await pass(1);
      await put({ title: 'Cueva', initiative: 20 });
      expect(await pass(4)).toEqual(['2 Lobo 1', '2 Cueva', '2 Lobo 2', '3 Cueva']);
      expect(names(await put({ title: 'Cueva', initiative: 20 }))[0]).toBe('Cueva');
      await pass(1);
      await put(null);
      await put({ title: 'Cueva', initiative: 13 });
      expect(names(await put({ title: 'Cueva', initiative: 5 }))).toEqual(['Vinicius', 'Papaya', 'Lobo 1', 'Lobo 2', 'Cueva']);
    });

    it('quitada en su turno pasa al siguiente, que no se salta; quitada fuera de él, nadie se mueve', async () => {
      await put({ title: 'Cueva', initiative: 16 });
      await pass(1);
      await put(null);
      expect(await now()).toBe('1 Papaya');
      await put({ title: 'Cueva', initiative: 16 });
      await put(null);
      expect([await now(), ...(await pass(2))]).toEqual(['1 Papaya', '1 Lobo 1', '1 Lobo 2']);
      // La última de la ronda, en su turno: ya han jugado todos, empieza la siguiente.
      await put({ title: 'Cueva', initiative: 5 });
      expect(await pass(1)).toEqual(['1 Cueva']);
      await put(null);
      expect(await now()).toBe('2 Vinicius');
    });

    const give = async (name: string, value: number) => (await post('initiative', { participantId: (await person(name)).id, value, method: 'typed' })).body;
    const order = async (...who: string[]) => {
      const e = (await state()).encounter;
      const r = await call('dm', 'PUT', `/encounters/${enc}/order`, { order: who.map((n) => e.participants.find((p: P) => p.name === n).id) });
      expect(r.status).toBe(200);
      return r.body;
    };
    const raw = async () => (await live.db.collection('encounters').findOne({ _id: new Types.ObjectId(enc) }))!;

    it('arrastrar a quien está jugando, arriba o abajo: conserva el turno y los demás juegan una vez', async () => {
      await order('Papaya', 'Lobo 1', 'Lobo 2', 'Vinicius');
      expect([await now(), ...(await pass(4))]).toEqual(['1 Vinicius', '1 Papaya', '1 Lobo 1', '1 Lobo 2', '2 Papaya']);
      await pass(1);
      await order('Lobo 1', 'Papaya', 'Lobo 2', 'Vinicius');
      expect([await now(), ...(await pass(3))]).toEqual(['2 Lobo 1', '2 Lobo 2', '2 Vinicius', '3 Lobo 1']);
    });

    it('pasar a otro de un lado al otro del turno: ni lo pierde ni lo repite', async () => {
      await pass(1);
      await order('Vinicius', 'Lobo 2', 'Papaya', 'Lobo 1');
      expect(await pass(3)).toEqual(['1 Lobo 2', '1 Lobo 1', '2 Vinicius']);
      await pass(1);
      await order('Lobo 2', 'Papaya', 'Vinicius', 'Lobo 1');
      expect(await pass(3)).toEqual(['2 Papaya', '2 Lobo 1', '3 Lobo 2']);
    });

    it('la que espera a la ronda siguiente la ve toda la mesa, sea de quien sea, y se quita escribiendo la de antes', async () => {
      const seen = async (who: string, name: string) => {
        const p = (await state(who)).encounter.participants.find((x: P) => x.name === name);
        return [p.initiative, p.nextInitiative];
      };
      await give('Vinicius', 5);
      await give('Lobo 2', 25);
      for (const who of ['dm', 'ana']) expect([await seen(who, 'Vinicius'), await seen(who, 'Lobo 2'), await seen(who, 'Papaya')]).toEqual([[18, 5], [10, 25], [15, null]]);
      await give('Lobo 2', 10);
      expect(await seen('dm', 'Lobo 2')).toEqual([10, null]);
      expect(await pass(4)).toEqual(['1 Papaya', '1 Lobo 1', '1 Lobo 2', '2 Papaya']);
      expect(await seen('ana', 'Vinicius')).toEqual([5, null]);
      // Aplicada, tampoco se queda en la base.
      expect((await raw()).participants.map((p: { nextInitiative: unknown }) => p.nextInitiative)).toEqual([null, null, null, null]);
      // La guarida con cambio previsto en su plan lo dice igual, una ronda antes.
      await put({ title: 'Cueva', initiative: 20, fromRound: 3, laterInitiative: 1 });
      expect([await seen('ana', 'Cueva'), await seen('dm', 'Cueva')]).toEqual([[20, 1], [20, 1]]);
    });

    it.each([['un personaje', 'Vinicius', 18], ['una criatura', 'Lobo 2', 10]])('las 100 combinaciones con %s: juegan los que faltaban, y en la ronda siguiente está en su sitio', async (_what, mover) => {
      const slots = [22, 17, 12, 7, 2];
      const rest: [string, number][] = [['Papaya', 20], ['Lobo 1', 15], ['Vinicius', 10], ['Lobo 2', 10], ['Cueva', 5]].filter(([n]) => n !== mover) as [string, number][];
      await put({ title: 'Cueva', initiative: 5 });
      const ids = new Map<string, string>((await state()).encounter.participants.map((p: P) => [p.name, p.id]));
      const ini = (n: string, value: number) => post('initiative', { participantId: ids.get(n), value, method: 'typed' });
      const sorted = (xs: [string, number][]) => [...xs].sort((a, b) => b[1] - a[1]).map(([n]) => n);
      const wrong: string[] = [];
      let tried = 0;
      for (const from of slots) {
        const before = sorted([...rest, [mover, from]]);
        for (const to of slots.filter((x) => x !== from)) {
          const after = sorted([...rest, [mover, to]]);
          for (let turn = 0; turn < 5; turn++) {
            tried++;
            await post('restart');
            for (const [n, v] of [...rest.filter(([n]) => n !== 'Cueva'), [mover, from] as [string, number]]) await ini(n, v);
            await post('combat');
            for (let k = 0; k < turn; k++) await post('next');
            await ini(mover, to);
            const got = await pass(5 - turn);
            const left = got.slice(0, -1).map((x) => x.slice(2));
            const e = (await state()).encounter;
            const good = [...left].sort().join() === before.slice(turn + 1).sort().join() && got[got.length - 1] === `2 ${after[0]}` && names(e).join() === after.join();
            if (!good) wrong.push(`${from}->${to}, turno de ${before[turn]}: ${got.join(', ')}`);
          }
        }
      }
      expect([tried, wrong]).toEqual([100, []]);
    });

    describe('quién ha jugado ya no se queda viejo', () => {
      it('reconectar, o reiniciar el servidor, a media ronda: sigue por donde iba', async () => {
        await pass(1);
        await order('Lobo 2', 'Papaya', 'Vinicius', 'Lobo 1');
        await give('Papaya', 3);
        const ana = await socket('ana');
        const back = next(ana, 'game-day:state');
        await ana.emitWithAck('game-day:enter', { gameDayId: gd });
        ana.close();
        const again = await socket('ana');
        await again.emitWithAck('game-day:enter', { gameDayId: gd });
        await back.catch(() => undefined);
        expect((await raw()).playedIds).toEqual([(await person('Vinicius')).id]);

        sockets.splice(0).forEach((x) => x.close());
        await live.close();
        live = await startApp();
        expect([await now(), (await person('Papaya'))]).toEqual(['1 Papaya', expect.objectContaining({ initiative: 15, nextInitiative: 3 })]);
        expect(await pass(1)).toEqual(['1 Lobo 2']);
        expect(await pass(2)).toEqual(['1 Lobo 1', '2 Lobo 2']);
        expect((await raw()).playedIds).toEqual([]);
      });

      it('reiniciar el encuentro a media ronda no arrastra ni quién jugó ni las iniciativas que esperaban', async () => {
        await pass(2);
        await give('Lobo 1', 25);
        expect((await raw()).playedIds).toHaveLength(2);
        await post('restart');
        const e = await raw();
        expect([e.playedIds, e.currentId, e.participants.map((p: { nextInitiative: unknown }) => p.nextInitiative)]).toEqual([[], null, [null, null, null, null]]);
        for (const [n, v] of [['Lobo 1', 12], ['Vinicius', 18], ['Lobo 2', 10], ['Papaya', 15]] as const) await give(n, v);
        await post('combat');
        expect([await now(), ...(await pass(4))]).toEqual(['1 Vinicius', '1 Papaya', '1 Lobo 1', '1 Lobo 2', '2 Vinicius']);
      });

      it('un encuentro de antes de guardarlo se deduce del orden, aunque lo primero sea arrastrar', async () => {
        await pass(2);
        await live.db.collection('encounters').updateOne({ _id: new Types.ObjectId(enc) }, { $unset: { playedIds: 1 } });
        await order('Lobo 1', 'Vinicius', 'Papaya', 'Lobo 2');
        expect([await now(), ...(await pass(2))]).toEqual(['1 Lobo 1', '1 Lobo 2', '2 Lobo 1']);
        await pass(1);
        await live.db.collection('encounters').updateOne({ _id: new Types.ObjectId(enc) }, { $unset: { playedIds: 1 } });
        expect(await pass(3)).toEqual(['2 Papaya', '2 Lobo 2', '3 Lobo 1']);
      });

      it('quien sale no se queda apuntado, y quien entra a media ronda no hereda nada', async () => {
        await pass(2);
        const papaya = (await person('Papaya')).id;
        const e = (await post('manual', { name: 'Tarde', initiative: 16 })).body;
        const late = e.participants.find((p: P) => p.name === 'Tarde').id;
        expect(await pass(2)).toEqual(['1 Lobo 2', '2 Vinicius']);
        expect(await pass(2)).toEqual(['2 Tarde', '2 Papaya']);
        await call('dm', 'DELETE', `/encounters/${enc}/participants/${late}`);
        const r = await raw();
        expect(r.playedIds).not.toContain(late);
        expect(r.currentId).toBe(papaya);
        expect(await pass(3)).toEqual(['2 Lobo 1', '2 Lobo 2', '3 Vinicius']);
      });
    });
  });

  describe('recibir un objeto', () => {
    const items = (who: string, pj: Pj, body: unknown) => call(who, 'POST', `/character-sheets/${pj.sheetId}/items`, body);

    it('lo puede dar el máster o cogerlo quien la lleva; nadie más, y sin tocar lo que ya había', async () => {
      await live.db.collection('charactersheets').updateOne({ _id: new Types.ObjectId(vini.sheetId) }, { $set: { equipment: [{ itemSlug: 'daga', quantity: 1, equipped: true }], currency: { po: 5, pp: 1, pc: 0 } } });
      for (const who of ['cris', 'otrodm']) expect((await items(who, vini, { name: 'Trampa' })).status).toBe(403);
      expect((await items('dm', vini, {})).status).toBe(400);
      expect((await items('dm', vini, { name: 'x', quantity: 0 })).status).toBe(400);
      expect((await items('dm', vini, { itemSlug: 'espada-e2e', name: 'Espada de la reina' })).status).toBe(201);
      expect((await items('ana', vini, { name: 'Piedra rara', quantity: 3 })).status).toBe(201);
      expect((await items('dm', vini, { po: 7 })).status).toBe(201);
      const s = await sheet(vini);
      expect(s.equipment).toEqual([
        { itemSlug: 'daga', quantity: 1, equipped: true },
        { itemSlug: 'espada-e2e', quantity: 1, equipped: false },
        { itemSlug: expect.stringMatching(/^custom-/), quantity: 3, equipped: false, custom: true, customName: 'Piedra rara', customCategory: 'GEAR' },
      ]);
      expect(s.currency).toEqual({ po: 12, pp: 1, pc: 0 });
    });

    it('el máster sigue sin poder escribir la ficha entera', async () => {
      expect((await call('dm', 'PATCH', `/character-sheets/${vini.sheetId}`, { equipment: [] })).status).toBe(403);
    });

    it('dos que dan lo mismo a la vez, habiendo leído los dos que quedaba: solo entra uno', async () => {
      const amulet = (await master()).treasures[1];
      const v = (await person('Vinicius')).id;
      const model = live.app.get('EncounterModel');
      const real = model.updateOne.bind(model);
      let arrived = 0;
      let open!: () => void;
      const together = new Promise<void>((ok) => (open = ok));
      // Se retiene al primero hasta que el segundo también ha leído y va a escribir.
      const spy = jest.spyOn(model, 'updateOne').mockImplementation(((...a: unknown[]) => ({
        exec: async () => {
          if (++arrived === 2) open();
          await together;
          return real(...a).exec();
        },
      })) as never);
      const before = (await sheet(vini)).equipment.length;
      const give = () => call('dm', 'POST', `/encounters/${enc}/treasures/${amulet.id}/give`, { participantId: v, quantity: 2 });
      const both = await Promise.all([give(), give()]).finally(() => spy.mockRestore());
      expect(both.map((x) => x.status).sort()).toEqual([201, 409]);
      expect((await sheet(vini)).equipment).toHaveLength(before + 1);
      expect((await master()).treasures[1].left).toBe(0);
    });

    it('«dar a un jugador» entra en la ficha una vez aunque se pulse dos', async () => {
      const [sword, , gold] = (await master()).treasures;
      const give = (t: string, participantId: string, quantity?: number) => call('dm', 'POST', `/encounters/${enc}/treasures/${t}/give`, { participantId, quantity });
      const v = (await person('Vinicius')).id;
      const before = (await sheet(vini)).equipment.length;
      expect((await give(sword.id, (await person('Lobo 1')).id)).status).toBe(400);
      const both = await Promise.all([give(sword.id, v), give(sword.id, v)]);
      expect(both.map((r) => r.status).sort()).toEqual([201, 409]);
      expect((await sheet(vini)).equipment).toHaveLength(before + 1);
      expect((await give(gold.id, v, 121)).status).toBe(409);
      expect((await give(gold.id, v, 100)).status).toBe(201);
      expect((await sheet(vini)).currency.po).toBe(112);
      const t = (await master()).treasures;
      expect([t[0].left, t[0].given[0].name, t[2].left]).toEqual([0, 'Vinicius', 20]);
    });
  });

  describe('desvincular', () => {
    const unlink = (who: string, camp: string, pj: Pj) => call(who, 'DELETE', `/campaigns/${camp}/links/${pj.characterId}`);

    it('solo el máster de la campaña donde se unió, aunque otro lo meta en la suya', async () => {
      const cheat = await seedCampaign(live.db, id.otrodm, { playerCharacterIds: [papaya.characterId] });
      expect((await unlink('otrodm', cheat, papaya)).status).toBe(403);
      expect((await unlink('otrodm', campaignId, papaya)).status).toBe(403);
      expect((await unlink('cris', campaignId, papaya)).status).toBe(403);
      expect((await call('ana', 'GET', `/campaigns/${campaignId}/links`)).status).toBe(403);
      const links = (await call('dm', 'GET', `/campaigns/${campaignId}/links`)).body;
      expect(links).toEqual(expect.arrayContaining([{ characterId: papaya.characterId, userName: 'cris', canUnlink: true }]));
    });

    it('la suelta, deja constancia y otra persona puede elegirlo', async () => {
      expect((await unlink('dm', campaignId, papaya)).status).toBe(200);
      const player = await live.db.collection('players').findOne({ _id: new Types.ObjectId(papaya.playerId!) });
      expect(player!.userId).toBeUndefined();
      expect(player!.unlinks).toEqual([expect.objectContaining({ userId: id.cris, userName: 'cris', byUserId: id.dm, byName: 'dm', characterId: papaya.characterId, campaignId, at: expect.any(Date) })]);
      expect(JSON.stringify((await call('ana', 'GET', '/players')).body)).not.toContain('unlinks');
      expect((await person('Papaya')).userId).toBeUndefined();
      expect((await call('dm', 'GET', `/game-days/${gd}/log`)).body.some((l: { type: string }) => l.type === 'player-unlinked')).toBe(true);
      expect((await unlink('dm', campaignId, papaya)).status).toBe(409);
      expect((await call('bea', 'POST', `/game-days/${gd}/join`, { characterId: papaya.characterId })).status).toBe(201);
      expect((await person('Papaya')).userId).toBe(id.bea);
    });
  });

  it('al máster no le llega su propio aviso, aunque lleve un personaje en la campaña', async () => {
    const [theirs, dora] = [await seedCampaign(live.db, id.otrodm), await seedUser(live.db, 'dora')];
    token.dora = await login(live.base, 'dora');
    await seedCharacter(live.db, 'El del máster', { campaignId: theirs, userId: id.otrodm });
    await seedCharacter(live.db, 'Dorita', { campaignId: theirs, userId: dora });
    await live.db.collection('campaigns').updateOne({ _id: new Types.ObjectId(theirs) }, { $set: { adventures: [{ id: 'a', title: 'A', hexes: [{ id: 'h', row: 0, col: 0, events: [{ id: 'e', type: 'encounter', title: 'E', blockGroups: [{ id: 'g', title: 'G', blocks: [{ id: 'bx', type: 'encounter', title: 'Otra' }] }] }] }] }] } });
    const [m, d] = [await socket('otrodm'), await socket('dora')];
    const own = jest.fn();
    m.on('encounter:room-opened', own);
    const notice = next(d, 'encounter:room-opened');
    expect((await call('otrodm', 'POST', `/campaigns/${theirs}/encounters/open`, { blockId: 'bx' })).status).toBe(201);
    await notice;
    // El suyo habría salido antes que la respuesta a esto.
    await m.emitWithAck('campaign:watch', { campaignId: theirs });
    expect(own).not.toHaveBeenCalled();
  });

  describe('terminar', () => {
    const post = (path: string, body: unknown = {}, who = 'dm') => call(who, 'POST', `/encounters/${enc}/${path}`, body);
    const shares = async () => (await call('dm', 'GET', `/encounters/${enc}/xp`)).body;
    const px = async (pj: Pj) => (await sheet(pj)).state.experience;
    const logOf = async (type: string) => (await call('ana', 'GET', `/game-days/${gd}/log?encounterId=${enc}`)).body.filter((l: any) => l.type === type);

    it('cerrar la PARTIDA con el encuentro a medias: al reabrir sale lo que quedaba por dar', async () => {
      await call('dm', 'POST', `/game-days/${gd}/close`, {});
      const r = await open();
      expect([r.status, r.body.treasuresClosed]).toEqual([201, false]);
      expect(r.body.encounterId).not.toBe(enc);
      ({ encounterId: enc, gameDayId: gd } = r.body);
      expect((await master()).treasures.map((t: any) => [t.name, t.left])).toEqual([['Espada de la reina', 0], ['Amuleto sin nombre', 0], ['Piezas de oro', 20]]);
      expect((await state()).encounter.participants).toHaveLength(5);
    });

    it('el reparto que se propone: cada criatura con sus PX y si cayó, también la que ya se quitó', async () => {
      const idOf = async (n: string) => (await person(n)).id;
      await post('combat');
      await post(`participants/${await idOf('Lobo 1')}/hp`, { delta: -99 });
      await call('dm', 'DELETE', `/encounters/${enc}/participants/${await idOf('Lobo 1')}`);
      await post(`participants/${await idOf('Lobo 2')}/hp`, { delta: -3 });
      await post('manual', { name: 'Bandido', hpMax: 5 });
      const sinVd = await live.db.collection('compendium_creatures').insertOne({ name: 'Sombra', slug: 'sombra-e2e', armorClass: 10, hitPoints: 5, xp: 900, abilityScores: { dex: 10 } });
      await post('creatures', { creatureId: String(sinVd.insertedId), count: 1 });
      const r = await shares();
      expect(r.creatures.map((c: any) => [c.name, c.defeated, c.xp, c.without]).sort()).toEqual([
        ['Bandido', false, 0, 'manual'], ['Lobo 1', true, 50, null], ['Lobo 2', false, 50, null], ['Sombra', false, 0, 'no-challenge'],
      ]);
      expect(r.characters.map((c: any) => [c.name, c.hasSheet]).sort()).toEqual([['Papaya', true], ['Vinicius', true]]);
    });

    it('el reparto y terminar son del máster', async () => {
      const xp = [{ participantId: (await person('Vinicius')).id, amount: 999 }];
      for (const who of ['ana', 'otrodm']) {
        expect((await call(who, 'GET', `/encounters/${enc}/xp`)).status).toBe(403);
        expect((await post('end', { xp }, who)).status).toBe(403);
      }
      expect((await state()).encounter.status).toBe('active');
      expect(await px(vini)).toBeUndefined();
    });

    it('un reparto que no cuadra no cierra nada ni da nada', async () => {
      const v = (await person('Vinicius')).id;
      const wolf = (await person('Lobo 2')).id;
      const bad = [[{ participantId: v, amount: 5 }, { participantId: v, amount: 5 }], [{ participantId: v, amount: 5 }, { participantId: wolf, amount: 5 }], [{ participantId: v, amount: -5 }], [{ participantId: v, amount: 1.5 }]];
      for (const xp of bad) expect((await post('end', { xp })).status).toBe(400);
      expect((await post('end', { xp: [{ participantId: 'nadie', amount: 5 }] })).status).toBe(404);
      expect((await state()).encounter.status).toBe('active');
      expect(await px(vini)).toBeUndefined();
    });

    it('cada cual recibe su cifra una sola vez aunque se pulse dos; el nivel no se toca y queda en el registro', async () => {
      await live.db.collection('charactersheets').updateOne({ _id: new Types.ObjectId(vini.sheetId) }, { $set: { 'state.experience': 290 } });
      const [v, p] = [(await person('Vinicius')).id, (await person('Papaya')).id];
      const gold = (await master()).treasures[2];
      await post(`treasures/${gold.id}/give`, { participantId: p, quantity: 5 });
      const body = { summary: 'Huyen', xp: [{ participantId: v, amount: 25 }, { participantId: p, amount: 40 }] };
      const both = await Promise.all([post('end', body), post('end', body)]);
      expect(both.map((r) => [r.status, r.body.status, r.body.xpFailed])).toEqual([[201, 'ended', []], [201, 'ended', []]]);
      expect([await px(vini), await px(papaya)]).toEqual([315, 40]);
      expect((await sheet(vini)).build.level).toBe(1);
      expect((await logOf('xp-awarded')).map((l: any) => l.data)).toEqual([{ shares: [{ name: 'Vinicius', amount: 25 }, { name: 'Papaya', amount: 40 }] }]);
      const [closing, ...mas] = await logOf('treasures-closed');
      expect(mas).toEqual([]);
      expect(closing.data.given).toEqual([
        { name: 'Espada de la reina', kind: 'item', quantity: 1, to: 'Vinicius' },
        { name: 'Amuleto sin nombre', kind: 'item', quantity: 2, to: 'Vinicius' },
        { name: 'Piezas de oro', kind: 'gold', quantity: 100, to: 'Vinicius' },
        { name: 'Piezas de oro', kind: 'gold', quantity: 5, to: 'Papaya' },
      ]);
      expect((await post(`treasures/${gold.id}/give`, { participantId: p })).status).toBe(409);
    });

    it('ya terminado, sus notas, su guarida y sus tesoros siguen sin llegar a la mesa', async () => {
      const s = await state('ana');
      expect(s.endedEncounters.map((e: any) => e.summary)).toContain('Huyen');
      for (const x of [...SECRETS, 'armorClass', 'creatureId']) expect(JSON.stringify(s)).not.toContain(x);
      expect((await call('ana', 'GET', `/encounters/${enc}/master`)).status).toBe(403);
      expect((await master()).notes[0].text).toBe('Que no se enteren');
    });

    it('abierto otra vez: encuentro nuevo, mismos asientos y sin tesoros, para siempre', async () => {
      expect((await open('otrodm')).status).toBe(403);
      for (let vuelta = 0; vuelta < 2; vuelta++) {
        const r = await open();
        expect([r.status, r.body.treasuresClosed]).toEqual([201, true]);
        if (!vuelta) expect(r.body.gameDayId).toBe(gd);
        expect(r.body.encounterId).not.toBe(enc);
        ({ encounterId: enc, gameDayId: gd } = r.body);
        expect((await master()).treasures).toEqual([]);
        const s = await state();
        expect(s.gameDay.players).toHaveLength(2);
        expect(s.encounter.participants).toHaveLength(5);
        // La segunda vez, tras cerrar la partida en lugar del encuentro: tampoco vuelven.
        if (!vuelta) await call('dm', 'POST', `/game-days/${gd}/close`, {});
      }
    });

    it('si la experiencia no puede entrar en una ficha, se dice de quién y no sale en el registro', async () => {
      const [v, p] = [(await person('Vinicius')).id, (await person('Papaya')).id];
      await live.db.collection('campaigns').updateOne({ _id: new Types.ObjectId(campaignId) }, { $pull: { playerCharacterIds: papaya.characterId } } as never);
      const r = await post('end', { xp: [{ participantId: v, amount: 10 }, { participantId: p, amount: 10 }] });
      expect(r.body.xpFailed).toEqual(['Papaya']);
      expect([await px(vini), await px(papaya)]).toEqual([325, 40]);
      expect((await logOf('xp-awarded'))[0].data.shares).toEqual([{ name: 'Vinicius', amount: 10 }]);
    });

    it('terminar sin repartir no toca ninguna ficha', async () => {
      const r = await call('dm', 'POST', `/game-days/${gd}/encounters`, { title: 'Improvisado' });
      // Lo que devuelve es el encuentro como lo lee la pantalla: lo del máster (guarida, notas, tesoros) va aparte.
      expect(r.body).toEqual((await state()).encounter);
      enc = r.body._id;
      await post('end');
      expect(await px(vini)).toBe(325);
      expect(await logOf('xp-awarded')).toEqual([]);
      expect(await logOf('treasures-closed')).toEqual([]);
    });
  });
});
