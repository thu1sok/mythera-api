import { Injectable } from '@nestjs/common';
import { Server } from 'socket.io';
import { campaignRoom, gameDayMemberRoom, gameDayRoom, userRoom } from './realtime.rooms';

/** Quien quiera saber cuándo alguien entra o sale de la sala de una partida. */
export interface PresenceListener {
  onPresence(gameDayId: string, userId: string, connected: boolean): Promise<void>;
}

/**
 * Lo único que el resto de la API ve del socket: emitir a una sala. Si el gateway aún no
 * está montado (tests, arranque), emitir no hace nada: lo importante ya está en Mongo.
 */
@Injectable()
export class RealtimeService {
  private server: Server | null = null;
  private presenceListener: PresenceListener | null = null;

  attach(server: Server): void {
    this.server = server;
  }

  setPresenceListener(listener: PresenceListener): void {
    this.presenceListener = listener;
  }

  toGameDay(gameDayId: string, event: string, payload: unknown): void {
    this.server?.to(gameDayRoom(gameDayId)).emit(event, payload);
  }

  /**
   * A la mesa, con una versión para el máster y otra para los demás. A quien no se reconoce
   * como el máster le llega siempre la de la mesa.
   */
  toGameDaySplit(gameDayId: string, masterUserId: string, event: string, forMaster: unknown, forTable: unknown): void {
    const master = gameDayMemberRoom(gameDayId, masterUserId);
    this.server?.to(gameDayRoom(gameDayId)).except(master).emit(event, forTable);
    this.server?.to(master).emit(event, forMaster);
  }

  /** A una persona, esté en la pantalla que esté mientras tenga el socket abierto. */
  toUser(userId: string, event: string, payload: unknown): void {
    this.server?.to(userRoom(userId)).emit(event, payload);
  }

  toCampaign(campaignId: string, event: string, payload: unknown): void {
    this.server?.to(campaignRoom(campaignId)).emit(event, payload);
  }

  /** Cuántas conexiones de este usuario siguen en la sala (un usuario puede tener dos pestañas). */
  private async socketsOfUserInRoom(gameDayId: string, userId: string, exceptSocketId?: string): Promise<number> {
    if (!this.server) return 0;
    const sockets = await this.server.in(gameDayRoom(gameDayId)).fetchSockets();
    return sockets.filter((s) => s.id !== exceptSocketId && (s.data as { user?: { userId?: string } })?.user?.userId === userId).length;
  }

  /** Si el usuario tiene ahora alguna conexión en la sala de la partida. */
  async isUserInGameDay(gameDayId: string, userId: string): Promise<boolean> {
    return (await this.socketsOfUserInRoom(gameDayId, userId)) > 0;
  }

  async presenceEntered(gameDayId: string, userId: string, _socketId: string): Promise<void> {
    await this.presenceListener?.onPresence(gameDayId, userId, true);
  }

  async presenceLeft(gameDayId: string, userId: string, socketId: string): Promise<void> {
    if ((await this.socketsOfUserInRoom(gameDayId, userId, socketId)) > 0) return;
    await this.presenceListener?.onPresence(gameDayId, userId, false);
  }
}
