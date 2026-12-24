import { Socket } from 'socket.io-client';
import { api, connect, Live, login, next, seedCampaign, seedCharacter, seedUser, startApp } from './live-helpers';

jest.setTimeout(60000);

describe('Encuentro en vivo (API + socket, contra Mongo local mythera_e2e)', () => {
  let live: Live;
  let dm: string;
  let ana: string;
  let bea: string;
  let gameDayId: string;
  let campaignId: string;
  let encId: string;
  let wolfId: string;
  const sockets: Socket[] = [];
  const get = async () => (await api(live.base, ana, 'GET', `/game-days/${gameDayId}/state`)).body;
  const names = (enc: any) => enc.order.map((id: string) => enc.participants.find((p: any) => p.id === id).name);
  const current = (enc: any) => enc.participants.find((p: any) => p.id === enc.currentId)?.name ?? null;
  const pid = (enc: any, name: string) => enc.participants.find((p: any) => p.name === name).id;

  beforeAll(async () => {
    live = await startApp();
    await live.db.dropDatabase();
    const dmId = await seedUser(live.db, 'dm');
    await seedUser(live.db, 'ana');
    await seedUser(live.db, 'bea');
    [dm, ana, bea] = [await login(live.base, 'dm'), await login(live.base, 'ana'), await login(live.base, 'bea')];
    campaignId = await seedCampaign(live.db, dmId);
    gameDayId = (await api(live.base, dm, 'POST', `/campaigns/${campaignId}/game-days`, {})).body._id;
    const papaya = await seedCharacter(live.db, 'Papaya', { campaignId });
    await api(live.base, ana, 'POST', `/game-days/${gameDayId}/join`, { characterId: papaya.characterId });
    await api(live.base, dm, 'POST', `/game-days/${gameDayId}/players`, { name: 'Tuno' });
    // Una criatura de prueba, solo en la base e2e: DES 15 (+2), competente en iniciativa con BC 2 → +4.
    const w = await live.db.collection('compendium_creatures').insertOne({
      name: 'Lobo', size: 'Medium', creatureType: 'beast', armorClass: 13, hitPoints: 11, challengeRating: '1/4', proficiencyBonus: 2,
      initiativeProficiency: 'proficient', abilityScores: { str: 12, dex: 15, withFallen: 12, int: 3, wis: 12, cha: 6 }, isPrivate: false,
    });
    wolfId = String(w.insertedId);
  });

  afterAll(async () => {
    sockets.forEach((s) => s.close());
    await live.db.dropDatabase();
    await live.close();
  });

  it('empezar: solo el máster; entran los de la mesa sin iniciativa; uno activo a la vez', async () => {
    expect((await api(live.base, ana, 'POST', `/game-days/${gameDayId}/encounters`, {})).status).toBe(403);
    const r = await api(live.base, dm, 'POST', `/game-days/${gameDayId}/encounters`, { title: 'Muelle' });
    expect(r.status).toBe(201);
    encId = r.body._id;
    expect(r.body.participants.map((p: any) => [p.kind, p.name, p.initiative])).toEqual([['character', 'Papaya', null], ['manual', 'Tuno', null]]);
    expect((await api(live.base, dm, 'POST', `/game-days/${gameDayId}/encounters`, {})).status).toBe(409);
  });

  it('iniciativa: el jugador da la suya (no la de otro), el máster la de cualquiera; las criaturas se tiran solas', async () => {
    const enc = (await get()).encounter;
    expect((await api(live.base, bea, 'POST', `/encounters/${encId}/initiative`, { participantId: pid(enc, 'Papaya'), value: 15, method: 'typed' })).status).toBe(403);
    expect((await api(live.base, ana, 'POST', `/encounters/${encId}/initiative`, { participantId: pid(enc, 'Tuno'), value: 15, method: 'typed' })).status).toBe(403);
    expect((await api(live.base, ana, 'POST', `/encounters/${encId}/initiative`, { participantId: pid(enc, 'Papaya'), value: 15, method: 'rolled', dexMod: 1 })).status).toBe(201);
    expect((await api(live.base, dm, 'POST', `/encounters/${encId}/initiative`, { participantId: pid(enc, 'Tuno'), value: 15, method: 'typed', dexMod: 3 })).status).toBe(201);
    const c = await api(live.base, dm, 'POST', `/encounters/${encId}/creatures`, { creatureId: wolfId, count: 2 });
    expect(c.status).toBe(201);
    const wolves = c.body.participants.filter((p: any) => p.kind === 'creature');
    expect(wolves.map((w: any) => w.name)).toEqual(['Lobo 1', 'Lobo 2']);
    for (const w of wolves) {
      expect(w.initiative).toBeGreaterThanOrEqual(5);
      expect(w.initiative).toBeLessThanOrEqual(24);
      expect([w.armorClass, w.hpCurrent, w.hpMax, w.dexMod, w.initiativeMethod]).toEqual([null, null, null, 2, 'auto']);
    }
    // Empate a 15: Tuno (DES +3) va antes que Papaya (DES +1).
    const order = names(c.body);
    expect(order.indexOf('Tuno')).toBeLessThan(order.indexOf('Papaya'));
  });

  it('el máster reordena a mano y eso manda; el orden tiene que traerlos a todos', async () => {
    const enc = (await get()).encounter;
    const fixed = ['Papaya', 'Tuno', 'Lobo 1', 'Lobo 2'].map((n) => pid(enc, n));
    expect((await api(live.base, ana, 'PUT', `/encounters/${encId}/order`, { order: fixed })).status).toBe(403);
    expect((await api(live.base, dm, 'PUT', `/encounters/${encId}/order`, { order: fixed.slice(1) })).status).toBe(400);
    // Lobos con números fijos, para que el orden del máster (Papaya antes que Tuno, que le gana
    // por DES) sea distinto del de la regla pase lo que pase con los dados.
    await api(live.base, dm, 'POST', `/encounters/${encId}/initiative`, { participantId: pid(enc, 'Lobo 1'), value: 10, method: 'typed' });
    await api(live.base, dm, 'POST', `/encounters/${encId}/initiative`, { participantId: pid(enc, 'Lobo 2'), value: 8, method: 'typed' });
    let r = await api(live.base, dm, 'PUT', `/encounters/${encId}/order`, { order: fixed });
    expect(names(r.body)).toEqual(['Papaya', 'Tuno', 'Lobo 1', 'Lobo 2']);
    // Colocar a otro después no deshace lo arrastrado.
    r = await api(live.base, dm, 'POST', `/encounters/${encId}/initiative`, { participantId: pid(enc, 'Lobo 2'), value: 8, method: 'typed' });
    expect(names(r.body)).toEqual(['Papaya', 'Tuno', 'Lobo 1', 'Lobo 2']);
  });

  it('turnero: empezar, siguiente, la vuelta sube la ronda, atrás deshace', async () => {
    let r = await api(live.base, dm, 'POST', `/encounters/${encId}/combat`);
    expect([r.body.round, current(r.body)]).toEqual([1, 'Papaya']);
    const wolf = r.body.participants.find((p: any) => p.name === 'Lobo 1');
    expect([wolf.armorClass, wolf.hpCurrent, wolf.hpMax]).toEqual([13, 11, 11]);
    for (let i = 0; i < 4; i++) r = await api(live.base, dm, 'POST', `/encounters/${encId}/next`);
    expect([r.body.round, current(r.body)]).toEqual([2, 'Papaya']);
    r = await api(live.base, dm, 'POST', `/encounters/${encId}/previous`);
    expect([r.body.round, current(r.body)]).toEqual([1, 'Lobo 2']);
    r = await api(live.base, dm, 'POST', `/encounters/${encId}/next`);
    r = await api(live.base, dm, 'POST', `/encounters/${encId}/next`);
    expect([r.body.round, current(r.body)]).toEqual([2, 'Tuno']);
    expect((await api(live.base, ana, 'POST', `/encounters/${encId}/next`)).status).toBe(403);
  });

  it('quitar a alguien que va antes del turno actual no cambia a quién le toca', async () => {
    const enc = (await get()).encounter;
    const r = await api(live.base, dm, 'DELETE', `/encounters/${encId}/participants/${pid(enc, 'Papaya')}`);
    expect(names(r.body)).toEqual(['Tuno', 'Lobo 1', 'Lobo 2']);
    expect([r.body.round, current(r.body)]).toEqual([2, 'Tuno']);
  });

  it('daño y curación solo en criaturas y manuales con PG, sin pasar de 0 ni del máximo; estados', async () => {
    const enc = (await get()).encounter;
    const wolf = pid(enc, 'Lobo 1');
    await api(live.base, dm, 'POST', `/encounters/${encId}/participants/${wolf}/hp`, { delta: -4 });
    let r = await api(live.base, dm, 'POST', `/encounters/${encId}/participants/${wolf}/hp`, { delta: -20 });
    expect(r.body.participants.find((p: any) => p.id === wolf).hpCurrent).toBe(0);
    r = await api(live.base, dm, 'POST', `/encounters/${encId}/participants/${wolf}/hp`, { delta: 50 });
    expect(r.body.participants.find((p: any) => p.id === wolf).hpCurrent).toBe(11);
    // La tirada queda en el registro, no solo la cifra; y lo que no es una tirada no entra.
    const roll = { expression: '4d6+2', dice: [1, 1, 3, 2] };
    await api(live.base, dm, 'POST', `/encounters/${encId}/participants/${wolf}/hp`, { delta: -9, roll });
    await api(live.base, dm, 'POST', `/encounters/${encId}/participants/${wolf}/hp`, { delta: 9, roll });
    for (const who of [dm, ana]) {
      const log = (await api(live.base, who, 'GET', `/game-days/${gameDayId}/log`)).body;
      expect(log.slice(-2).map((l: any) => [l.type, l.data.amount, l.data.roll])).toEqual([['damage', 9, roll], ['healing', 9, roll]]);
    }
    for (const bad of [{ expression: '<b>', dice: [1] }, { expression: '1d6', dice: ['x'] }, { expression: '1d6', dice: [] }]) {
      expect((await api(live.base, dm, 'POST', `/encounters/${encId}/participants/${wolf}/hp`, { delta: -1, roll: bad })).status).toBe(400);
    }
    expect((await api(live.base, dm, 'POST', `/encounters/${encId}/participants/${pid(enc, 'Tuno')}/hp`, { delta: -1 })).status).toBe(400);
    expect((await api(live.base, ana, 'POST', `/encounters/${encId}/participants/${wolf}/hp`, { delta: -1 })).status).toBe(403);
    r = await api(live.base, dm, 'POST', `/encounters/${encId}/participants/${wolf}/conditions`, { add: 'Derribado' });
    expect(r.body.participants.find((p: any) => p.id === wolf).conditions).toEqual(['Derribado']);
    r = await api(live.base, dm, 'POST', `/encounters/${encId}/participants/${wolf}/conditions`, { remove: 'Derribado' });
    expect(r.body.participants.find((p: any) => p.id === wolf).conditions).toEqual([]);
  });

  it('unirse a medias: quien se sienta con el combate en marcha entra en el encuentro, sin iniciativa', async () => {
    const grog = await seedCharacter(live.db, 'Grog', { campaignId });
    await api(live.base, bea, 'POST', `/game-days/${gameDayId}/join`, { characterId: grog.characterId });
    const enc = (await get()).encounter;
    const g = enc.participants.find((p: any) => p.name === 'Grog');
    expect(g).toEqual(expect.objectContaining({ kind: 'character', initiative: null }));
    expect(enc.order[enc.order.length - 1]).toBe(g.id);
  });

  it('MATAR EL SERVIDOR a mitad del encuentro: los dos clientes se reconectan solos y leen la misma ronda y el mismo turno', async () => {
    const before = (await get()).encounter;
    const dmSock = connect(live.base, dm, true);
    const anaSock = connect(live.base, ana, true);
    sockets.push(dmSock, anaSock);
    // Lo que hace el cliente al (re)conectar: entrar en la sala y volver a leer.
    const reread = (s: Socket, token: string) => new Promise<any>((res) => s.on('connect', async () => {
      await s.emitWithAck('game-day:enter', { gameDayId });
      res((await api(live.base, token, 'GET', `/game-days/${gameDayId}/state`)).body);
    }));
    await Promise.all([reread(dmSock, dm), reread(anaSock, ana)]);

    const port = new URL(live.base).port;
    await live.close();
    // Mismo puerto, proceso nuevo: como un reinicio de Render.
    const { startAppOn } = await import('./live-helpers');
    const dmBack = reread(dmSock, dm);
    const anaBack = reread(anaSock, ana);
    live = await startAppOn(Number(port));
    const [a, b] = await Promise.all([dmBack, anaBack]);
    for (const st of [a, b]) {
      expect(st.encounter._id).toBe(before._id);
      expect([st.encounter.round, st.encounter.currentId, st.encounter.order]).toEqual([before.round, before.currentId, before.order]);
    }
    // Y la sala vuelve a funcionar: lo que hace el máster le llega al jugador.
    const seen = next<any>(anaSock, 'game-day:state', 3000, (s) => s.encounter?.currentId !== before.currentId);
    await api(live.base, dm, 'POST', `/encounters/${encId}/next`);
    expect((await seen).encounter.round).toBeGreaterThanOrEqual(before.round);
  });

  it('la vida del personaje en vivo: cuando su jugador guarda la ficha, la mesa recibe el aviso (solo el id)', async () => {
    const st = await get();
    const grog = st.gameDay.players.find((p: any) => p.name === 'Grog');
    const s = connect(live.base, dm);
    sockets.push(s);
    await next(s, 'connect');
    await s.emitWithAck('game-day:enter', { gameDayId });
    const got = next<any>(s, 'sheet:changed');
    expect((await api(live.base, bea, 'PATCH', `/character-sheets/${grog.sheetId}`, { state: { hpCurrent: 3, conditions: [] } })).status).toBe(200);
    expect(await got).toEqual({ sheetId: grog.sheetId });
  });

  it('terminar con una línea de resumen: queda en la partida y libera el encuentro activo', async () => {
    expect((await api(live.base, ana, 'POST', `/encounters/${encId}/end`, { summary: 'x' })).status).toBe(403);
    const r = await api(live.base, dm, 'POST', `/encounters/${encId}/end`, { summary: 'Los lobos huyen hacia el puerto' });
    expect(r.body.status).toBe('ended');
    const st = await get();
    expect(st.encounter).toBeNull();
    expect(st.endedEncounters.map((e: any) => e.summary)).toEqual(['Los lobos huyen hacia el puerto']);
    expect((await api(live.base, dm, 'POST', `/encounters/${encId}/next`)).status).toBe(409);
  });

  it('el registro tiene lo que pasó y ninguna tirada de jugador (solo el número y cómo se dio)', async () => {
    await api(live.base, dm, 'POST', `/game-days/${gameDayId}/notes`, { text: 'El capitán se rinde' });
    expect((await api(live.base, ana, 'POST', `/game-days/${gameDayId}/notes`, { text: 'x' })).status).toBe(403);
    const log = (await api(live.base, ana, 'GET', `/game-days/${gameDayId}/log?encounterId=${encId}`)).body;
    const types = new Set(log.map((e: any) => e.type));
    for (const t of ['encounter-started', 'initiative-set', 'participant-added', 'order-changed', 'combat-started', 'round-started', 'participant-removed', 'damage', 'healing', 'condition-added', 'condition-removed', 'encounter-ended']) {
      expect(types).toContain(t);
    }
    const papayaInit = log.find((e: any) => e.type === 'initiative-set' && e.participantName === 'Papaya');
    expect(papayaInit.data).toEqual({ value: 15, method: 'rolled', midCombat: false });
    const all = (await api(live.base, ana, 'GET', `/game-days/${gameDayId}/log`)).body;
    expect(all[all.length - 1]).toEqual(expect.objectContaining({ type: 'note', text: 'El capitán se rinde' }));
  });
});
