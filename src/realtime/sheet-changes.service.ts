import { Injectable } from '@nestjs/common';
import { Currency, EquippedItem } from '../schema/wiki/character-sheet.schema';

/**
 * Lo que el máster ha cambiado en la ficha de otro. Va como diferencia, para que la ficha
 * abierta del jugador lo aplique sobre lo que tenga a medio guardar en vez de pisarlo.
 */
export interface SheetChange {
  by: string;
  before?: Record<string, unknown>;
  after?: Record<string, unknown>;
  addedCondition?: string;
  removedCondition?: string;
  /** Lo que acaba de entrar en el inventario, y en la bolsa (se suma a lo que haya). */
  receivedItem?: EquippedItem;
  receivedCoins?: Partial<Currency>;
}

/**
 * Aviso dentro del proceso de que una ficha ha cambiado. Quien guarda la ficha no sabe nada
 * de partidas; quien lleva las partidas decide a qué sala avisar. Cuando guarda el jugador
 * solo viaja el id y el cliente vuelve a leer la ficha (y así no se cuela nada que no deba,
 * como las tiradas); cuando escribe el máster, además, qué ha cambiado.
 */
@Injectable()
export class SheetChangesService {
  private readonly listeners: Array<(sheetId: string, change?: SheetChange) => void | Promise<void>> = [];

  subscribe(fn: (sheetId: string, change?: SheetChange) => void | Promise<void>): void {
    this.listeners.push(fn);
  }

  notify(sheetId: string, change?: SheetChange): void {
    for (const fn of this.listeners) {
      Promise.resolve(fn(sheetId, change)).catch(() => undefined);
    }
  }
}
