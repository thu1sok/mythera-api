import { Injectable } from '@nestjs/common';

/**
 * Aviso dentro del proceso de que el máster ha tocado el reloj de viaje de una campaña, que
 * es donde vive la casilla del grupo. Como con las fichas: quien guarda la campaña no sabe
 * nada de partidas, y quien lleva las partidas decide a qué sala avisar.
 */
@Injectable()
export class PartyMovesService {
  private readonly listeners: Array<(campaignId: string) => void | Promise<void>> = [];

  subscribe(fn: (campaignId: string) => void | Promise<void>): void {
    this.listeners.push(fn);
  }

  notify(campaignId: string): void {
    for (const fn of this.listeners) {
      Promise.resolve(fn(campaignId)).catch(() => undefined);
    }
  }
}
