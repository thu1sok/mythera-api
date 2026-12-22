import { Injectable } from '@nestjs/common';

/**
 * Aviso dentro del proceso de que una ficha ha cambiado. Quien guarda la ficha no sabe nada
 * de partidas; quien lleva las partidas decide a qué sala avisar. Solo viaja el id: el
 * cliente vuelve a leer la ficha (y así no se cuela nada que no deba, como las tiradas).
 */
@Injectable()
export class SheetChangesService {
  private readonly listeners: Array<(sheetId: string) => void | Promise<void>> = [];

  subscribe(fn: (sheetId: string) => void | Promise<void>): void {
    this.listeners.push(fn);
  }

  notify(sheetId: string): void {
    for (const fn of this.listeners) {
      Promise.resolve(fn(sheetId)).catch(() => undefined);
    }
  }
}
