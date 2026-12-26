import { EncounterTreasure } from '../schema/game-days/encounter.schema';

/** Terminar un encuentro: qué se dio, qué queda y cuánta experiencia hay. Sin Mongo ni Nest. */

const sameTreasure = (a: Pick<EncounterTreasure, 'kind' | 'name' | 'itemSlug'>, b: Pick<EncounterTreasure, 'kind' | 'name' | 'itemSlug'>) =>
  a.kind === b.kind && (a.itemSlug || a.name) === (b.itemSlug || b.name);

/**
 * La partida se cerró a mitad y el encuentro se abre otro día: lo que ya se dio, dado está. Se
 * parte del bloque de la aventura, que el máster puede haber cambiado entre medias.
 */
export function carryOver(fresh: EncounterTreasure[], before: EncounterTreasure[]): EncounterTreasure[] {
  const pool = before.map((t) => ({ ...t, given: [...(t.given ?? [])] }));
  return fresh.map((t) => {
    const at = pool.findIndex((b) => sameTreasure(b, t));
    if (at === -1) return t;
    const [old] = pool.splice(at, 1);
    const out = old.given.reduce((n, g) => n + g.quantity, 0);
    return { ...t, left: Math.max(0, t.quantity - out), given: old.given };
  });
}

export interface GivenTreasure {
  name: string;
  kind: 'item' | 'gold';
  quantity: number;
  to: string;
}

/** Qué se dio y a quién, sumando lo que una misma persona recibió en varias veces. */
export function givenSummary(treasures: Pick<EncounterTreasure, 'name' | 'kind' | 'given'>[]): GivenTreasure[] {
  const out: GivenTreasure[] = [];
  for (const { name, kind, given } of treasures) {
    for (const g of given ?? []) {
      const row = out.find((r) => r.name === name && r.kind === kind && r.to === g.name);
      if (row) row.quantity += g.quantity;
      else out.push({ name, kind, quantity: g.quantity, to: g.name });
    }
  }
  return out;
}
