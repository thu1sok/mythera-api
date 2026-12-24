import { Socket } from 'socket.io-client';
import { api, connect, Live, login, next, seedCampaign, seedCharacter, seedUser, startApp } from './live-helpers';

jest.setTimeout(30000);

describe('Partida del día (API + socket, contra Mongo local mythera_e2e)', () => {
  let live: Live;
  let dmToken: string;
  let ana: string;
  let bea: string;
  let dmId: string;
  let campaignId: string;
  const sockets: Socket[] = [];
  const sock = (t: string | null) => { const s = connect(live.base, t); sockets.push(s); return s; };

  beforeAll(async () => {
    live = await startApp();
    await live.db.dropDatabase();
    dmId = await seedUser(live.db, 'dm');
    await seedUser(live.db, 'ana');
    await seedUser(live.db, 'bea');
    dmToken = await login(live.base, 'dm');
    ana = await login(live.base, 'ana');
    bea = await login(live.base, 'bea');
    campaignId = await seedCampaign(live.db, dmId);
  });

  afterAll(async () => {
    sockets.forEach((s) => s.close());
    await live.db.dropDatabase();
    await live.close();
  });

  it('el socket rechaza la conexión sin token o con uno malo', async () => {
    const s = sock('basura');
    await expect(next(s, 'connect_error')).resolves.toEqual(expect.objectContaining({ message: 'unauthorized' }));
  });

  it('solo el máster abre partida, y solo una abierta por campaña', async () => {
    expect((await api(live.base, ana, 'POST', `/campaigns/${campaignId}/game-days`, {})).status).toBe(403);
    const watcher = sock(ana);
    await next(watcher, 'connect');
    await watcher.emitWithAck('campaign:watch', { campaignId });
    const aviso = next(watcher, 'campaign:game-day');
    const opened = await api(live.base, dmToken, 'POST', `/campaigns/${campaignId}/game-days`, { title: 'La emboscada del puerto' });
    expect(opened.status).toBe(201);
    expect(await aviso).toEqual(expect.objectContaining({ status: 'open', gameDayId: opened.body._id }));
    expect((await api(live.base, dmToken, 'POST', `/campaigns/${campaignId}/game-days`, {})).status).toBe(409);
    const cur = await api(live.base, ana, 'GET', `/campaigns/${campaignId}/game-days/open`);
    expect(cur.body.gameDay._id).toBe(opened.body._id);
  });

  it('unirse: una vez por tarde, con un personaje que no tenga otro; el máster mete a un manual; el otro lo ve en vivo', async () => {
    const { gameDay } = (await api(live.base, ana, 'GET', `/campaigns/${campaignId}/game-days/open`)).body;
    const id = gameDay._id;
    const papaya = await seedCharacter(live.db, 'Papaya', { campaignId });
    const grog = await seedCharacter(live.db, 'Grog', { campaignId });

    const dmSock = sock(dmToken);
    await next(dmSock, 'connect');
    await dmSock.emitWithAck('game-day:enter', { gameDayId: id });

    const seen = next<any>(dmSock, 'game-day:state', 3000, (s) => s.gameDay.players.length === 1);
    // El menú y la ficha, que miran la campaña y no la partida, también se enteran.
    await dmSock.emitWithAck('campaign:watch', { campaignId });
    const aviso = next(dmSock, 'campaign:game-day');
    const j = await api(live.base, ana, 'POST', `/game-days/${id}/join`, { characterId: papaya.characterId });
    expect(await aviso).toEqual(expect.objectContaining({ gameDayId: id, status: 'open' }));
    expect(j.status).toBe(201);
    const state = await seen;
    expect(state.gameDay.players[0]).toEqual(expect.objectContaining({ kind: 'user', name: 'Papaya', sheetId: papaya.sheetId }));

    expect((await api(live.base, ana, 'POST', `/game-days/${id}/join`, { characterId: papaya.characterId })).status).toBe(201);
    expect((await api(live.base, ana, 'POST', `/game-days/${id}/join`, { characterId: grog.characterId })).status).toBe(409);
    expect((await api(live.base, bea, 'POST', `/game-days/${id}/join`, { characterId: papaya.characterId })).status).toBe(409);
    expect((await api(live.base, bea, 'POST', `/game-days/${id}/players`, { name: 'Tuno (papel)' })).status).toBe(403);
    expect((await api(live.base, dmToken, 'POST', `/game-days/${id}/players`, { name: 'Tuno (papel)' })).status).toBe(201);

    const after = (await api(live.base, bea, 'GET', `/game-days/${id}/state`)).body;
    expect(after.gameDay.players.map((p: any) => [p.kind, p.name])).toEqual([['user', 'Papaya'], ['manual', 'Tuno (papel)']]);
    const log = (await api(live.base, bea, 'GET', `/game-days/${id}/log`)).body;
    expect(log.map((e: any) => e.type)).toEqual(['game-day-opened', 'player-joined', 'player-joined']);
  });

  it('chat: se guarda, llega a la sala, y al reconectar se vuelve a leer en orden', async () => {
    const { gameDay } = (await api(live.base, ana, 'GET', `/campaigns/${campaignId}/game-days/open`)).body;
    const id = gameDay._id;
    const beaSock = sock(bea);
    await next(beaSock, 'connect');
    await beaSock.emitWithAck('game-day:enter', { gameDayId: id });
    const got = next<any>(beaSock, 'chat:message');
    expect((await api(live.base, ana, 'POST', `/game-days/${id}/chat`, { text: '  ¿Atacamos ya?  ' })).status).toBe(201);
    expect(await got).toEqual(expect.objectContaining({ text: '¿Atacamos ya?', authorName: 'ana' }));
    await api(live.base, dmToken, 'POST', `/game-days/${id}/chat`, { text: 'Tirad iniciativa' });
    expect((await api(live.base, ana, 'POST', `/game-days/${id}/chat`, { text: '' })).status).toBe(400);
    const st = (await api(live.base, bea, 'GET', `/game-days/${id}/state`)).body;
    expect(st.chat.map((m: any) => m.text)).toEqual(['¿Atacamos ya?', 'Tirad iniciativa']);
    beaSock.close();
  });

  it('presencia: entrar en la sala marca conectado; al cortarse, desconectado; sigue en la lista', async () => {
    const { gameDay } = (await api(live.base, ana, 'GET', `/campaigns/${campaignId}/game-days/open`)).body;
    const id = gameDay._id;
    const watcher = sock(dmToken);
    await next(watcher, 'connect');
    await watcher.emitWithAck('game-day:enter', { gameDayId: id });
    const anaSock = sock(ana);
    await next(anaSock, 'connect');
    const on = next<any>(watcher, 'game-day:state', 3000, (s) => s.gameDay.players[0].connected === true);
    await anaSock.emitWithAck('game-day:enter', { gameDayId: id });
    await on;
    const off = next<any>(watcher, 'game-day:state', 3000, (s) => s.gameDay.players[0].connected === false);
    anaSock.close();
    const st = await off;
    expect(st.gameDay.players[0].name).toBe('Papaya');
  });

  it('mover al grupo: el máster guarda su campaña y la mesa recibe la casilla, sin nada de la aventura', async () => {
    const { gameDay } = (await api(live.base, ana, 'GET', `/campaigns/${campaignId}/game-days/open`)).body;
    const id = gameDay._id;
    expect((await api(live.base, ana, 'GET', `/game-days/${id}/state`)).body.party).toBeNull();
    const anaSock = sock(ana);
    await next(anaSock, 'connect');
    await anaSock.emitWithAck('game-day:enter', { gameDayId: id });
    const moved = next<any>(anaSock, 'game-day:state', 3000, (s) => !!s.party);
    const travelClock = { day: 2, partyPosition: { col: 114, row: 162, adventureId: 'adv-secreta', hexId: 'hex_114_162' } };
    expect((await api(live.base, ana, 'PATCH', `/campaigns/${campaignId}`, { travelClock })).status).toBe(404);
    expect((await api(live.base, dmToken, 'PATCH', `/campaigns/${campaignId}`, { travelClock })).status).toBe(200);
    expect((await moved).party).toEqual({ col: 114, row: 162 });
    expect((await api(live.base, ana, 'GET', `/game-days/${id}/state`)).body.party).toEqual({ col: 114, row: 162 });
    anaSock.close();
  });

  it('la lista del menú: la abierta delante, con quién se sienta; un borrador ajeno no sale', async () => {
    const draft = await seedCampaign(live.db, dmId, { title: 'En borrador', status: 'draft' });
    const other = await seedCampaign(live.db, dmId, { title: 'La otra' });
    const enBorrador = (await api(live.base, dmToken, 'POST', `/campaigns/${draft}/game-days`, { title: 'Secreta' })).body._id;
    const vieja = (await api(live.base, dmToken, 'POST', `/campaigns/${other}/game-days`, { title: 'La semana pasada' })).body._id;
    await api(live.base, dmToken, 'POST', `/game-days/${vieja}/close`);

    const mine = (await api(live.base, ana, 'GET', '/game-days')).body;
    expect(mine.campaigns.map((c: any) => c.title).sort()).toEqual(['Campaña e2e', 'La otra']);
    expect(mine.gameDays.map((g: any) => [g.title, g.status])).toEqual([['La emboscada del puerto', 'open'], ['La semana pasada', 'closed']]);
    expect(mine.gameDays[0].players[0]).toEqual({ name: 'Papaya', userId: expect.any(String), sheetId: expect.any(String) });

    const dms = (await api(live.base, dmToken, 'GET', '/game-days')).body;
    expect(dms.gameDays.map((g: any) => g._id)).toContain(enBorrador);
  });

  it('cerrar: solo el máster; después ya no se escribe en ella', async () => {
    const { gameDay } = (await api(live.base, ana, 'GET', `/campaigns/${campaignId}/game-days/open`)).body;
    const id = gameDay._id;
    expect((await api(live.base, ana, 'POST', `/game-days/${id}/close`)).status).toBe(403);
    const closed = await api(live.base, dmToken, 'POST', `/game-days/${id}/close`);
    expect(closed.body.status).toBe('closed');
    expect((await api(live.base, dmToken, 'POST', `/game-days/${id}/players`, { name: 'Tarde' })).status).toBe(409);
    expect((await api(live.base, ana, 'POST', `/game-days/${id}/chat`, { text: 'hola?' })).status).toBe(409);
    expect((await api(live.base, ana, 'GET', `/campaigns/${campaignId}/game-days/open`)).body.gameDay).toBeNull();
    const list = (await api(live.base, ana, 'GET', `/campaigns/${campaignId}/game-days`)).body;
    expect(list).toHaveLength(1);
    // La campaña sigue andando: una partida de otro día no enseña la casilla de hoy.
    expect((await api(live.base, ana, 'GET', `/game-days/${id}/state`)).body.party).toBeNull();
  });
});
