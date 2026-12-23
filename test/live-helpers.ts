import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { io, Socket } from 'socket.io-client';
import * as bcrypt from 'bcrypt';
import { Connection, Types } from 'mongoose';
import { getConnectionToken } from '@nestjs/mongoose';

/**
 * Base de pruebas: SIEMPRE local y aparte de la de desarrollo. Se borra al acabar. Una por
 * proceso de jest, para que las suites puedan ir a la vez sin pisarse.
 * Si alguien apunta esto a otro sitio, el test se niega a arrancar.
 */
export const E2E_URI = process.env.E2E_MONGODB_URI || `mongodb://127.0.0.1:27017/mythera_e2e_${process.env.JEST_WORKER_ID ?? '1'}`;
if (!/^mongodb:\/\/(127\.0\.0\.1|localhost)(:\d+)?\/mythera_e2e(_\w+)?$/.test(E2E_URI)) {
  throw new Error(`Los e2e solo corren contra una base local mythera_e2e, no contra ${E2E_URI}`);
}
process.env.MONGODB_URI = E2E_URI;

export interface Live {
  app: INestApplication;
  base: string;
  db: Connection;
  close(): Promise<void>;
}

export async function startApp(): Promise<Live> {
  return startAppOn(0);
}

export async function startAppOn(port: number): Promise<Live> {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { AppModule } = require('../src/app.module');
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = moduleRef.createNestApplication();
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
  await app.listen(port);
  const url = await app.getUrl();
  const base = url.replace('[::1]', 'localhost');
  const db = app.get<Connection>(getConnectionToken());
  return { app, base, db, close: async () => { await app.close().catch(() => undefined); } };
}

export async function seedUser(db: Connection, username: string): Promise<string> {
  const users = db.collection('users');
  const existing = await users.findOne({ username });
  if (existing) return String(existing._id);
  const res = await users.insertOne({ username, displayName: username, password: await bcrypt.hash('pw', 4), authProvider: 'local', status: 'active' });
  return String(res.insertedId);
}

export async function login(base: string, username: string): Promise<string> {
  const r = await fetch(`${base}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username, password: 'pw' }) });
  const j = (await r.json()) as { access_token: string };
  return j.access_token;
}

export async function api<T = any>(base: string, token: string, method: string, path: string, body?: unknown): Promise<{ status: number; body: T }> {
  const r = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  let json: unknown = text;
  try { json = JSON.parse(text); } catch { /* texto */ }
  return { status: r.status, body: json as T };
}

export function connect(base: string, token: string | null, reconnection = false): Socket {
  return io(base, { auth: token ? { token } : {}, transports: ['websocket'], reconnection, reconnectionDelay: 100, reconnectionDelayMax: 300, forceNew: true });
}

export function next<T = any>(s: Socket, ev: string, ms = 3000, pred: (x: T) => boolean = () => true): Promise<T> {
  return new Promise((res, rej) => {
    const t = setTimeout(() => { s.off(ev, h); rej(new Error(`timeout esperando ${ev}`)); }, ms);
    const h = (x: T) => { if (!pred(x)) return; clearTimeout(t); s.off(ev, h); res(x); };
    s.on(ev, h);
  });
}

export async function seedCampaign(db: Connection, ownerUserId: string, extra: Record<string, unknown> = {}): Promise<string> {
  const r = await db.collection('campaigns').insertOne({ ownerUserId, title: 'Campaña e2e', status: 'active', adventures: [], playerCharacterIds: [], ...extra });
  return String(r.insertedId);
}

/** Un personaje con su jugador y su ficha. Con `campaignId`, además en el grupo de esa campaña. */
export async function seedCharacter(
  db: Connection,
  name: string,
  opts: { campaignId?: string; userId?: string; withoutPlayer?: boolean; playerId?: string; level?: number; state?: Record<string, unknown> } = {},
): Promise<{ characterId: string; sheetId: string; playerId: string | null }> {
  const playerId = opts.withoutPlayer
    ? null
    : opts.playerId ?? String((await db.collection('players').insertOne({ name: `Jugador de ${name}`, ...(opts.userId ? { userId: opts.userId } : {}) })).insertedId);
  const c = await db.collection('characters').insertOne({ characterName: name, playerName: `Jugador de ${name}`, ...(playerId ? { playerId: new Types.ObjectId(playerId) } : {}) });
  const s = await db.collection('charactersheets').insertOne({ characterId: c.insertedId, completed: true, build: { level: opts.level ?? 1 }, state: opts.state ?? { hpCurrent: 10, conditions: [] }, equipment: [] });
  const characterId = String(c.insertedId);
  if (opts.campaignId) await db.collection('campaigns').updateOne({ _id: new Types.ObjectId(opts.campaignId) }, { $addToSet: { playerCharacterIds: characterId } } as never);
  return { characterId, sheetId: String(s.insertedId), playerId };
}

export const oid = () => new Types.ObjectId().toHexString();
