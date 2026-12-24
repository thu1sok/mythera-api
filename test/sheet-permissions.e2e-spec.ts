import { Socket } from 'socket.io-client';
import { Types } from 'mongoose';
import { api, connect, Live, login, next, seedCampaign, seedCharacter, seedUser, startApp } from './live-helpers';

jest.setTimeout(60000);

type Pj = Awaited<ReturnType<typeof seedCharacter>>;

describe('Quién puede escribir en una ficha (API contra Mongo local mythera_e2e)', () => {
  let live: Live;
  const id: Record<string, string> = {};
  const token: Record<string, string> = {};
  let campaignId: string;
  let deAna: Pj;
  let deBea: Pj;
  let free: Pj;
  let outsider: Pj;
  const sockets: Socket[] = [];

  const call = (who: string, method: string, path: string, body?: unknown) => api(live.base, token[who], method, path, body);
  const sheet = async (pj: Pj) => (await live.db.collection('charactersheets').findOne({ _id: new Types.ObjectId(pj.sheetId) }))!;
  const hit = (who: string, pj: Pj, delta: number) => call(who, 'POST', `/character-sheets/${pj.sheetId}/hp`, { delta, hpMax: 20 });

  beforeAll(async () => {
    live = await startApp();
    await live.db.dropDatabase();
    await live.app.get('PlayerModel').syncIndexes();
    for (const u of ['dm', 'otrodm', 'ana', 'bea', 'cris', 'dani']) {
      id[u] = await seedUser(live.db, u);
      token[u] = await login(live.base, u);
    }
    campaignId = await seedCampaign(live.db, id.dm);
    const other = await seedCampaign(live.db, id.otrodm, { title: 'La de otro máster' });
    deAna = await seedCharacter(live.db, 'Vinicius', { campaignId, userId: id.ana, state: { hpCurrent: 20, conditions: [] } });
    deBea = await seedCharacter(live.db, 'Papaya', { campaignId, userId: id.bea });
    free = await seedCharacter(live.db, 'La Ágil', { campaignId });
    outsider = await seedCharacter(live.db, 'Forastero', { campaignId: other });
  });

  afterAll(async () => {
    sockets.forEach((s) => s.close());
    await live.db.dropDatabase();
    await live.close();
  });

  describe('todas las rutas de escritura', () => {
    const routes: [string, (pj: Pj) => [string, string, unknown?]][] = [
      ['el estado', (p) => ['PATCH', `/character-sheets/${p.sheetId}`, { state: { hpCurrent: 1 } }]],
      ['el equipo', (p) => ['PATCH', `/character-sheets/${p.sheetId}`, { equipment: [] }]],
      ['la construcción', (p) => ['PATCH', `/character-sheets/${p.sheetId}/build`, { build: { level: 9 } }]],
      ['la vida', (p) => ['POST', `/character-sheets/${p.sheetId}/hp`, { delta: -1, hpMax: 20 }]],
      ['los estados', (p) => ['POST', `/character-sheets/${p.sheetId}/conditions`, { add: 'cegado' }]],
      ['la experiencia', (p) => ['POST', `/character-sheets/${p.sheetId}/experience`, { amount: 100 }]],
      ['borrarla', (p) => ['DELETE', `/character-sheets/${p.sheetId}`]],
      ['borrar el personaje', (p) => ['DELETE', `/characters/${p.characterId}`]],
      ['cambiarlo de jugador', (p) => ['PATCH', `/characters/${p.characterId}`, { playerId: deBea.playerId }]],
      ['cambiarlo de jugador con un $set', (p) => ['PATCH', `/characters/${p.characterId}`, { $set: { playerId: deBea.playerId } }]],
    ];
    it.each(routes)('otro jugador no puede tocar %s', async (_n, r) => {
      const before = await sheet(deAna);
      const [m, path, body] = r(deAna);
      const res = await call('bea', m, path, body);
      if (!path.startsWith('/characters/') || !JSON.stringify(body ?? '').includes('$set')) expect(res.status).toBe(403);
      expect(await sheet(deAna)).toEqual(before);
      const pj = await live.db.collection('characters').findOne({ _id: new Types.ObjectId(deAna.characterId) });
      expect(String(pj!.playerId)).toBe(deAna.playerId);
    });
    it.each(routes.slice(0, 3).concat(routes.slice(6, 9)))('el máster tampoco puede tocar %s: no es ni vida, ni estados ni experiencia', async (_n, r) => {
      const [m, path, body] = r(deAna);
      expect((await call('dm', m, path, body)).status).toBe(403);
    });
    it('nadie crea una ficha para el personaje de otro', async () => {
      const c = await live.db.collection('characters').insertOne({ characterName: 'Sin ficha', playerName: 'ana', playerId: new Types.ObjectId(deAna.playerId!) });
      const body = { characterId: String(c.insertedId) };
      expect((await call('bea', 'POST', '/character-sheets', body)).status).toBe(403);
      expect((await call('ana', 'POST', '/character-sheets', body)).status).toBe(201);
    });
    it('sin sesión, 401', async () => {
      const r = await fetch(`${live.base}/character-sheets/${deAna.sheetId}/hp`, { method: 'POST' });
      expect(r.status).toBe(401);
    });
  });

  it('su jugador puede con todo', async () => {
    expect((await call('ana', 'PATCH', `/character-sheets/${deAna.sheetId}`, { state: { hpCurrent: 20, conditions: [] } })).status).toBe(200);
    expect((await call('ana', 'PATCH', `/character-sheets/${deAna.sheetId}/build`, { build: { level: 4 } })).status).toBe(200);
    expect((await hit('ana', deAna, -1)).status).toBe(201);
    expect((await hit('ana', deAna, 1)).status).toBe(201);
  });

  it('el máster, sobre los de su campaña: vida, estados y experiencia. El de otra campaña, nada', async () => {
    const p = `/character-sheets/${deAna.sheetId}`;
    for (const [path, body] of [['hp', { delta: -2, hpMax: 20 }], ['conditions', { add: 'derribado' }], ['experience', { amount: 150 }]] as const) {
      expect((await call('otrodm', 'POST', `${p}/${path}`, body)).status).toBe(403);
      expect((await call('dm', 'POST', `${p}/${path}`, body)).status).toBe(201);
    }
    const s = await sheet(deAna);
    expect(s.state.hpCurrent).toBe(18);
    expect(s.state.conditions).toEqual(['derribado']);
    // Nivel 4 sin experiencia guardada = 2700: se suma encima, no desde 0.
    expect(s.state.experience).toBe(2850);
    expect((await call('dm', 'POST', `${p}/conditions`, { remove: 'derribado' })).status).toBe(201);
    expect((await sheet(deAna)).state.conditions).toEqual([]);
  });

  it('seis golpes a la vez suman los seis, y no pisan lo que no es vida', async () => {
    await live.db.collection('charactersheets').updateOne({ _id: new Types.ObjectId(deAna.sheetId) }, { $set: { 'state.hpCurrent': 20, 'state.heroicInspiration': true } });
    const rs = await Promise.all(Array.from({ length: 6 }, () => hit('dm', deAna, -2)));
    expect(rs.map((r) => r.status)).toEqual(Array(6).fill(201));
    const s = await sheet(deAna);
    expect(s.state.hpCurrent).toBe(8);
    expect(s.state.heroicInspiration).toBe(true);
    const xp = s.state.experience;
    await Promise.all(Array.from({ length: 6 }, () => call('dm', 'POST', `/character-sheets/${deAna.sheetId}/experience`, { amount: 10 })));
    expect((await sheet(deAna)).state.experience).toBe(xp + 60);
  });

  it.each([
    ['sin gastar', []],
    ['gastados', [{ slug: 'rudo/rudo', used: 1 }, { slug: 'otro/rasgo', used: 2 }]],
  ])('una ficha guardada entera, con recursos %s, también recibe golpes', async (_n, resources) => {
    const state = { hpCurrent: 10, hpTemp: 0, resources, conditions: [], exhaustion: 0, deathSaves: { successes: 0, failures: 0 }, stable: false, falls: 0 };
    expect((await call('ana', 'PATCH', `/character-sheets/${deAna.sheetId}`, { state })).status).toBe(200);
    expect((await hit('dm', deAna, -2)).status).toBe(201);
    expect((await sheet(deAna)).state).toEqual(expect.objectContaining({ hpCurrent: 8, resources }));
  });

  it('una ficha cuyo jugador no ha entrado nunca se sigue escribiendo como siempre', async () => {
    expect((await call('bea', 'PATCH', `/character-sheets/${free.sheetId}`, { state: { hpCurrent: 9 } })).status).toBe(200);
  });

  it('el usuario de un jugador no se puede cambiar por la ruta de jugadores, ni con operadores', async () => {
    for (const body of [{ userId: id.bea }, { $set: { userId: id.bea } }]) await call('bea', 'PATCH', `/players/${deAna.playerId}`, body);
    const p = await live.db.collection('players').findOne({ _id: new Types.ObjectId(deAna.playerId!) });
    expect(p!.userId).toBe(id.ana);
    const fresh = await call('cris', 'POST', '/players', { name: 'Colado', userId: id.cris });
    expect(fresh.body.userId).toBeUndefined();
    expect((await call('bea', 'DELETE', `/players/${deAna.playerId}`)).status).toBe(403);
  });

  describe('sentarse: «este soy yo»', () => {
    let gameDayId: string;
    const optionsFor = async (who: string) => (await call(who, 'GET', `/game-days/${gameDayId}/join-options`)).body;
    const join = (who: string, pj: Pj) => call(who, 'POST', `/game-days/${gameDayId}/join`, { characterId: pj.characterId });
    beforeAll(async () => {
      gameDayId = (await call('dm', 'POST', `/campaigns/${campaignId}/game-days`, {})).body._id;
    });

    it('a quien ya es un jugador se le ofrecen los suyos; a quien no, los que no tienen dueño', async () => {
      expect(await optionsFor('ana')).toEqual({ linked: true, options: [expect.objectContaining({ characterId: deAna.characterId })] });
      expect(await optionsFor('cris')).toEqual({ linked: false, options: [expect.objectContaining({ characterId: free.characterId })] });
    });

    it('no se puede entrar con el de otro ni con uno que no está en la campaña', async () => {
      expect((await join('cris', deAna)).status).toBe(403);
      expect((await join('ana', free)).status).toBe(403);
      expect((await join('cris', outsider)).status).toBe(403);
      expect((await optionsFor('cris')).linked).toBe(false);
    });

    it('elegir une la cuenta una vez; si dos eligen a la vez, gana uno; después la ficha ya es suya', async () => {
      const rs = await Promise.all([join('cris', free), join('dani', free)]);
      expect(rs.filter((r) => r.status === 201)).toHaveLength(1);
      const [winner, loser] = rs[0].status === 201 ? ['cris', 'dani'] : ['dani', 'cris'];
      expect(await optionsFor(winner)).toEqual({ linked: true, options: [expect.objectContaining({ characterId: free.characterId })] });
      expect(await optionsFor(loser)).toEqual({ linked: false, options: [] });
      expect((await call(loser, 'PATCH', `/character-sheets/${free.sheetId}`, { state: { hpCurrent: 1 } })).status).toBe(403);
      expect((await call(winner, 'PATCH', `/character-sheets/${free.sheetId}`, { state: { hpCurrent: 9 } })).status).toBe(200);

      // Un personaje antiguo, sin jugador: se le crea uno.
      const old = await seedCharacter(live.db, 'Milo', { campaignId, withoutPlayer: true });
      expect((await join(loser, old)).status).toBe(201);
      expect((await optionsFor(loser)).options.map((o: any) => o.name)).toEqual(['Milo']);
      expect((await call(winner, 'POST', `/character-sheets/${old.sheetId}/experience`, { amount: 1 })).status).toBe(403);
    });

    it('en el encuentro: el máster hiere a un personaje, sale en el registro y a su jugador le llega el cambio', async () => {
      await join('ana', deAna);
      const enc = (await call('dm', 'POST', `/game-days/${gameDayId}/encounters`, {})).body;
      const p = enc.participants.find((x: any) => x.sheetId === deAna.sheetId);
      const ana = connect(live.base, token.ana);
      sockets.push(ana);
      await next(ana, 'connect');
      await ana.emitWithAck('game-day:enter', { gameDayId });
      const notice = next<any>(ana, 'sheet:changed');
      const path = `/encounters/${enc._id}/participants/${p.id}`;
      await call('dm', 'POST', `/encounters/${enc._id}/combat`);
      expect((await call('bea', 'POST', `${path}/hp`, { delta: -3, sheet: { hpMax: 20 } })).status).toBe(403);
      expect((await call('dm', 'POST', `${path}/hp`, { delta: -3 })).status).toBe(400);
      expect((await call('dm', 'POST', `${path}/hp`, { delta: -3, sheet: { hpMax: 20 } })).status).toBe(201);
      expect(await notice).toEqual({ sheetId: deAna.sheetId, change: { by: id.dm, before: { hpCurrent: 8 }, after: { hpCurrent: 5 } } });
      expect((await call('dm', 'POST', `${path}/conditions`, { add: 'cegado', label: 'Cegado' })).status).toBe(201);
      expect((await sheet(deAna)).state).toEqual(expect.objectContaining({ hpCurrent: 5, conditions: ['cegado'] }));
      const log = (await call('ana', 'GET', `/game-days/${gameDayId}/log?encounterId=${enc._id}`)).body;
      expect(log.slice(-2).map((e: any) => [e.type, e.participantName, e.data])).toEqual([
        ['damage', 'Vinicius', { amount: 3, before: 8, after: 5, max: 20, kind: 'character' }],
        ['condition-added', 'Vinicius', { condition: 'Cegado' }],
      ]);
    });
  });

  it('comprobación 6: un usuario limpio no recibe campañas ajenas en su listado, ni puede abrirlas', async () => {
    id.nuevo = await seedUser(live.db, 'nuevo');
    token.nuevo = await login(live.base, 'nuevo');
    expect((await call('nuevo', 'GET', '/campaigns')).body).toEqual([]);
    expect((await call('nuevo', 'GET', `/campaigns/${campaignId}`)).status).toBe(404);
    // Pero estos dos sí las enseñan, a propósito: los Arcos Narrativos y el menú «Partida».
    expect((await call('nuevo', 'GET', '/campaigns/public')).body.map((c: any) => c.title).sort()).toEqual(['Campaña e2e', 'La de otro máster']);
    expect((await call('nuevo', 'GET', '/game-days')).body.campaigns).toHaveLength(2);
  });
});
