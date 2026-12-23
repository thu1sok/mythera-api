import { Socket } from 'socket.io-client';
import { Types } from 'mongoose';
import { api, connect, Live, login, next, seedCampaign, seedCharacter, seedUser, startApp } from './live-helpers';

jest.setTimeout(60000);

type Pj = Awaited<ReturnType<typeof seedCharacter>>;
interface P { id: string; name: string; kind: string; userId?: string; characterId?: string; initiative: number | null; armorClass: number | null; hpCurrent: number | null; hpMax: number | null }

const SECRETOS = ['Que no se enteren', 'Temblor de raíces', 'Espada de la reina', 'Amuleto sin nombre'];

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
    const lobo = await live.db.collection('compendium_creatures').insertOne({ name: 'Lobo', slug: 'lobo-e2e', armorClass: 13, hitPoints: 11, challengeRating: '1/4', xp: 200, abilityScores: { dex: 15 } });
    const espada = await live.db.collection('compendiumitems').insertOne({ name: 'Espada de la reina', slug: 'espada-e2e', category: 'WEAPON' });
    block.creatures = [{ creatureId: String(lobo.insertedId), quantity: 2 }, { creatureId: String(new Types.ObjectId()), quantity: 3 }];
    block.treasureItems = [{ itemId: String(espada.insertedId), quantity: 1 }];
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
    expect(await live.db.collection('gamedays').countDocuments()).toBe(0);
  });

  it('entran solos los del grupo y las criaturas, y a los jugadores les llega el aviso', async () => {
    const [ana, cris] = [await socket('ana'), await socket('cris')];
    const colado = jest.fn();
    cris.on('encounter:room-opened', colado);
    const aviso = next(ana, 'encounter:room-opened');
    const r = await open();
    expect(r.status).toBe(201);
    expect(r.body.missingCreatures).toBe(3);
    ({ encounterId: enc, gameDayId: gd } = r.body);
    expect(await aviso).toEqual({ gameDayId: gd, encounterId: enc, title: 'La cueva', campaignTitle: 'Campaña e2e' });
    expect(colado).not.toHaveBeenCalled();

    const s = await state();
    expect(s.encounter.participants.map((p: P) => p.name).sort()).toEqual(['Cueva viva', 'Lobo 1', 'Lobo 2', 'Papaya', 'Vinicius']);
    expect(await person('Lobo 2')).toEqual(expect.objectContaining({ armorClass: 13, hpCurrent: 11, hpMax: 11, initiative: expect.any(Number) }));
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

  it('a la mesa no le llega nada de lo del máster, ni por la API ni por el socket', async () => {
    const ana = await socket('ana');
    const visto: unknown[] = [];
    ana.onAny((_e, x) => visto.push(x));
    await ana.emitWithAck('game-day:enter', { gameDayId: gd });
    const lobo = await person('Lobo 1');
    await call('dm', 'POST', `/encounters/${enc}/participants/${lobo.id}/hp`, { delta: -1 });
    await call('dm', 'POST', `/encounters/${enc}/notes`, { text: 'Que no se enteren tampoco de esta' });
    await new Promise((r) => setTimeout(r, 300));
    visto.push(await state('ana'), (await call('ana', 'GET', `/game-days/${gd}/state`)).body);
    expect(visto.length).toBeGreaterThan(2);
    for (const s of SECRETOS) expect(JSON.stringify(visto)).not.toContain(s);
    expect((await call('ana', 'GET', `/encounters/${enc}/master`)).status).toBe(403);
    const m = await master();
    expect(m.lair.blocks[0].title).toBe('Temblor de raíces');
    expect(m.notes.map((n: { text: string }) => n.text)).toEqual(['Que no se enteren', 'Que no se enteren tampoco de esta']);
    expect(m.treasures.map((t: { name: string; left: number }) => [t.name, t.left])).toEqual([['Espada de la reina', 1], ['Amuleto sin nombre', 2], ['Piezas de oro', 120]]);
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
    const rutas: [string, string, unknown?][] = [
      ['POST', 'combat'], ['POST', 'next'], ['POST', 'previous'], ['POST', 'restart'], ['POST', 'end', {}],
      ['PUT', 'order', { order: [] }], ['POST', 'creatures', { creatureId: block.creatures[0].creatureId, count: 1 }],
      ['POST', 'notes', { text: 'x' }], ['DELETE', `notes/${(await master()).notes[0].id}`],
      ['POST', `treasures/${t.id}/give`, { participantId: to }],
      ['POST', `participants/${(await person('Lobo 1')).id}/hp`, { delta: -5 }],
      ['POST', `participants/${(await person('Lobo 1')).id}/conditions`, { add: 'cegado' }],
      ['POST', 'initiative', { participantId: (await person('Cueva viva')).id, value: 1, method: 'typed' }],
      ['DELETE', `participants/${(await person('Lobo 1')).id}`],
    ];
    const antes = JSON.stringify([(await state()).encounter, await master()]);
    for (const [m, ruta, body] of rutas) expect([ruta, (await call('ana', m, `/encounters/${enc}/${ruta}`, body)).status]).toEqual([ruta, 403]);
    expect(JSON.stringify([(await state()).encounter, await master()])).toBe(antes);
  });

  describe('los turnos', () => {
    const post = (path: string, body?: unknown) => call('dm', 'POST', `/encounters/${enc}/${path}`, body);
    const turno = (e: { round: number; currentId: string; participants: P[] }) => [e.round, e.participants.find((p) => p.id === e.currentId)?.name];
    const ini = async (name: string, value: number) => post('initiative', { participantId: (await person(name)).id, value, method: 'typed' });

    it('se salta a una criatura y a un personaje a 0, y la guarida cambia de sitio en su ronda', async () => {
      await ini('Vinicius', 18); await ini('Papaya', 15); await ini('Lobo 1', 12); await ini('Lobo 2', 10);
      expect(turno((await post('combat')).body)).toEqual([1, 'Cueva viva']);
      await post(`participants/${(await person('Lobo 1')).id}/hp`, { delta: -99 });
      await call('ana', 'POST', `/character-sheets/${vini.sheetId}/hp`, { delta: -99, hpMax: 20 });
      expect(turno((await post('next')).body)).toEqual([1, 'Papaya']);
      expect(turno((await post('next')).body)).toEqual([1, 'Lobo 2']);
      // Ronda 2: la guarida pasa a actuar la última, en la -5.
      expect(turno((await post('next')).body)).toEqual([2, 'Papaya']);
      expect((await person('Cueva viva')).initiative).toBe(-5);
      await post('next');
      expect(turno((await post('next')).body)).toEqual([2, 'Cueva viva']);
      expect(turno((await post('next')).body)).toEqual([3, 'Papaya']);
      for (let i = 0; i < 3; i++) await post('previous');
      expect(turno((await post('previous')).body)).toEqual([1, 'Lobo 2']);
      expect((await person('Cueva viva')).initiative).toBe(20);
    });

    it('quien se levanta vuelve a jugar', async () => {
      await call('ana', 'POST', `/character-sheets/${vini.sheetId}/hp`, { delta: 5, hpMax: 20 });
      await post('previous');
      expect(turno((await post('previous')).body)).toEqual([1, 'Vinicius']);
    });

    it('la guarida no tiene vida ni estados, y su iniciativa a mano vale para lo que queda', async () => {
      const g = (await person('Cueva viva')).id;
      expect((await post(`participants/${g}/hp`, { delta: -5 })).status).toBe(400);
      expect((await post(`participants/${g}/conditions`, { add: 'cegado' })).status).toBe(400);
      await ini('Cueva viva', 11);
      expect((await person('Cueva viva')).initiative).toBe(11);
    });

    it('reiniciar vuelve a la ronda 1 sin curar a nadie', async () => {
      for (let i = 0; i < 6; i++) await post('next');
      const r = await post('restart');
      expect(turno(r.body)).toEqual([1, 'Vinicius']);
      expect((await person('Lobo 1')).hpCurrent).toBe(0);
      expect((await sheet(vini)).state.hpCurrent).toBe(5);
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

    it('«dar a un jugador» entra en la ficha una vez aunque se pulse dos', async () => {
      const [espada, , oro] = (await master()).treasures;
      const give = (t: string, participantId: string, quantity?: number) => call('dm', 'POST', `/encounters/${enc}/treasures/${t}/give`, { participantId, quantity });
      const v = (await person('Vinicius')).id;
      const antes = (await sheet(vini)).equipment.length;
      expect((await give(espada.id, (await person('Lobo 1')).id)).status).toBe(400);
      const dos = await Promise.all([give(espada.id, v), give(espada.id, v)]);
      expect(dos.map((r) => r.status).sort()).toEqual([201, 409]);
      expect((await sheet(vini)).equipment).toHaveLength(antes + 1);
      expect((await give(oro.id, v, 121)).status).toBe(409);
      expect((await give(oro.id, v, 100)).status).toBe(201);
      expect((await sheet(vini)).currency.po).toBe(112);
      const t = (await master()).treasures;
      expect([t[0].left, t[0].given[0].name, t[2].left]).toEqual([0, 'Vinicius', 20]);
    });
  });

  describe('desvincular', () => {
    const unlink = (who: string, camp: string, pj: Pj) => call(who, 'DELETE', `/campaigns/${camp}/links/${pj.characterId}`);

    it('solo el máster de la campaña donde se unió, aunque otro lo meta en la suya', async () => {
      const trampa = await seedCampaign(live.db, id.otrodm, { playerCharacterIds: [papaya.characterId] });
      expect((await unlink('otrodm', trampa, papaya)).status).toBe(403);
      expect((await unlink('otrodm', campaignId, papaya)).status).toBe(403);
      expect((await unlink('cris', campaignId, papaya)).status).toBe(403);
      expect((await call('ana', 'GET', `/campaigns/${campaignId}/links`)).status).toBe(403);
      const links = (await call('dm', 'GET', `/campaigns/${campaignId}/links`)).body;
      expect(links).toEqual(expect.arrayContaining([{ characterId: papaya.characterId, userName: 'cris', canUnlink: true }]));
    });

    it('la suelta, deja constancia y otra persona puede elegirlo', async () => {
      expect((await unlink('dm', campaignId, papaya)).status).toBe(200);
      const jugador = await live.db.collection('players').findOne({ _id: new Types.ObjectId(papaya.playerId!) });
      expect(jugador!.userId).toBeUndefined();
      expect(jugador!.unlinks).toEqual([expect.objectContaining({ userId: id.cris, userName: 'cris', byUserId: id.dm, byName: 'dm', characterId: papaya.characterId, campaignId, at: expect.any(Date) })]);
      expect(JSON.stringify((await call('ana', 'GET', '/players')).body)).not.toContain('unlinks');
      expect((await person('Papaya')).userId).toBeUndefined();
      expect((await call('dm', 'GET', `/game-days/${gd}/log`)).body.some((l: { type: string }) => l.type === 'player-unlinked')).toBe(true);
      expect((await unlink('dm', campaignId, papaya)).status).toBe(409);
      expect((await call('bea', 'POST', `/game-days/${gd}/join`, { characterId: papaya.characterId })).status).toBe(201);
      expect((await person('Papaya')).userId).toBe(id.bea);
    });
  });

  it('terminado y abierto otra vez: encuentro nuevo, mismos asientos y nadie más puede abrirlo', async () => {
    await call('dm', 'POST', `/encounters/${enc}/end`, {});
    expect((await open('otrodm')).status).toBe(403);
    const r = await open();
    expect([r.status, r.body.gameDayId]).toEqual([201, gd]);
    expect(r.body.encounterId).not.toBe(enc);
    const s = await state();
    expect(s.gameDay.players).toHaveLength(2);
    expect(s.encounter.participants).toHaveLength(5);
  });
});
