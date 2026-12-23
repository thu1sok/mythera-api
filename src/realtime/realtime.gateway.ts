import { Logger } from '@nestjs/common';
import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  OnGatewayDisconnect,
  OnGatewayInit,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import { Types } from 'mongoose';
import { SocketAuthService } from '../auth/socket-auth.service';
import { AuthenticatedUser } from '../auth/active-user';
import { campaignRoom, gameDayMemberRoom, gameDayRoom, userRoom } from './realtime.rooms';
import { RealtimeService } from './realtime.service';

export type AuthedSocket = Socket & { data: { user?: AuthedUserData; gameDayIds?: Set<string> } };
type AuthedUserData = AuthenticatedUser;

type Ack<T> = { ok: true; data: T } | { ok: false; error: string };

const isId = (v: unknown): v is string => typeof v === 'string' && Types.ObjectId.isValid(v);

/**
 * El socket solo transporta: autentica al conectar, mete a cada cual en sus salas y reparte
 * lo que el servidor emite. Los cambios entran por REST (mismo guard, mismas validaciones)
 * y quedan en Mongo antes de salir por aquí; nada importante vive en memoria.
 */
@WebSocketGateway({ cors: { origin: '*' } })
export class RealtimeGateway implements OnGatewayInit, OnGatewayConnection, OnGatewayDisconnect {
  private readonly logger = new Logger(RealtimeGateway.name);

  @WebSocketServer()
  server!: Server;

  constructor(
    private readonly socketAuth: SocketAuthService,
    private readonly realtime: RealtimeService,
  ) {}

  afterInit(server: Server): void {
    this.realtime.attach(server);
    // Middleware del handshake: si el token no vale, la conexión ni se abre (connect_error).
    server.use((socket, next) => {
      const token = SocketAuthService.tokenFromHandshake(socket.handshake);
      this.socketAuth
        .authenticate(token)
        .then((user) => {
          if (!user) return next(new Error('unauthorized'));
          (socket as AuthedSocket).data.user = user;
          (socket as AuthedSocket).data.gameDayIds = new Set();
          next();
        })
        .catch(() => next(new Error('unauthorized')));
    });
  }

  handleConnection(client: AuthedSocket): void {
    if (client.data.user) void client.join(userRoom(client.data.user.userId));
    this.logger.debug(`conectado ${client.data.user?.username ?? '?'} (${client.id})`);
  }

  async handleDisconnect(client: AuthedSocket): Promise<void> {
    const user = client.data.user;
    const ids = [...(client.data.gameDayIds ?? [])];
    if (!user) return;
    for (const gameDayId of ids) {
      // Al apagarse el servidor la base puede estar cerrándose: no pasa nada, al arrancar se
      // marca a todos desconectados.
      await this.realtime.presenceLeft(gameDayId, user.userId, client.id).catch((e: Error) => this.logger.warn(`presencia: ${e.message}`));
    }
  }

  /** Señal de prueba: devuelve quién eres y rebota a la sala si estás en una partida. */
  @SubscribeMessage('realtime:ping')
  ping(@ConnectedSocket() client: AuthedSocket, @MessageBody() body: { gameDayId?: string } | undefined): Ack<{ userId: string; at: string }> {
    const user = client.data.user!;
    const at = new Date().toISOString();
    if (body?.gameDayId && isId(body.gameDayId) && client.rooms.has(gameDayRoom(body.gameDayId))) {
      client.to(gameDayRoom(body.gameDayId)).emit('realtime:ping', { userId: user.userId, username: user.username, at });
    }
    return { ok: true, data: { userId: user.userId, at } };
  }

  /** Escuchar los avisos de una campaña (se ha abierto una partida). */
  @SubscribeMessage('campaign:watch')
  async watchCampaign(@ConnectedSocket() client: AuthedSocket, @MessageBody() body: { campaignId?: string } | undefined): Promise<Ack<null>> {
    if (!isId(body?.campaignId)) return { ok: false, error: 'campaignId no válido' };
    await client.join(campaignRoom(body.campaignId));
    return { ok: true, data: null };
  }

  @SubscribeMessage('campaign:unwatch')
  async unwatchCampaign(@ConnectedSocket() client: AuthedSocket, @MessageBody() body: { campaignId?: string } | undefined): Promise<Ack<null>> {
    if (isId(body?.campaignId)) await client.leave(campaignRoom(body.campaignId));
    return { ok: true, data: null };
  }

  /**
   * Entrar en la sala de una partida. Es lo que hace el cliente al conectar y al reconectar;
   * el estado lo vuelve a leer por REST, aquí no se reenvía nada perdido.
   */
  @SubscribeMessage('game-day:enter')
  async enterGameDay(@ConnectedSocket() client: AuthedSocket, @MessageBody() body: { gameDayId?: string } | undefined): Promise<Ack<null>> {
    if (!isId(body?.gameDayId)) return { ok: false, error: 'gameDayId no válido' };
    const gameDayId = body.gameDayId;
    await client.join([gameDayRoom(gameDayId), gameDayMemberRoom(gameDayId, client.data.user!.userId)]);
    client.data.gameDayIds?.add(gameDayId);
    await this.realtime.presenceEntered(gameDayId, client.data.user!.userId, client.id);
    return { ok: true, data: null };
  }

  @SubscribeMessage('game-day:leave')
  async leaveGameDay(@ConnectedSocket() client: AuthedSocket, @MessageBody() body: { gameDayId?: string } | undefined): Promise<Ack<null>> {
    if (!isId(body?.gameDayId)) return { ok: false, error: 'gameDayId no válido' };
    await client.leave(gameDayRoom(body.gameDayId));
    await client.leave(gameDayMemberRoom(body.gameDayId, client.data.user!.userId));
    client.data.gameDayIds?.delete(body.gameDayId);
    await this.realtime.presenceLeft(body.gameDayId, client.data.user!.userId, client.id);
    return { ok: true, data: null };
  }
}
