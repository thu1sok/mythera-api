import { Connection } from 'mongoose';
import { CompendiumDoc } from '../compendium/choice-options';
import { LostReference, sheetChecker } from './sheet-references';

export interface SheetReport {
  /** Cuántas fichas se han mirado. */
  total: number;
  /** Solo las que guardan algo que ya no existe. */
  affected: { id: string; name: string; completed: boolean; lost: LostReference[] }[];
}

/**
 * Mira todas las fichas de una base contra su compendio. SOLO LEE: ni una
 * escritura, para poder pasarlo contra producción.
 *
 * Va a las colecciones y no a CompendiumService a propósito: aquel esconde los
 * objetos que solo ve el máster, y aquí saldrían como perdidos.
 */
export async function checkSheets(
  db: Pick<Connection, 'collection'>,
): Promise<SheetReport> {
  const all = (name: string, filter = {}) =>
    db.collection<CompendiumDoc>(name).find(filter).toArray();
  const [races, traits, originFeats, generalFeats, combatTechniques, styles, archetypes, items] =
    await Promise.all([
      all('compendiumraces'),
      all('humantraits'),
      all('compendiumfeats', { category: 'ORIGIN' }),
      all('compendiumfeats', { category: 'GENERAL' }),
      all('compendiumfeats', { category: 'COMBAT_TECHNIQUE' }),
      all('compendiumstyles'),
      all('compendiumarchetypes'),
      all('compendiumitems'),
    ]);
  const check = sheetChecker({
    races, traits, originFeats, generalFeats, combatTechniques, styles, archetypes, items,
  });

  const [sheets, characters] = await Promise.all([
    db.collection('charactersheets').find().toArray(),
    db.collection('characters').find({}, { projection: { characterName: 1 } }).toArray(),
  ]);
  const names = new Map(characters.map((c) => [String(c._id), String(c.characterName ?? '')]));
  return {
    total: sheets.length,
    affected: sheets
      .map((s) => ({
        id: String(s._id),
        name: names.get(String(s.characterId)) || '(sin personaje)',
        completed: !!s.completed,
        lost: check(s),
      }))
      .filter((s) => s.lost.length > 0),
  };
}

/** Una línea por cosa perdida, con las fichas que la tienen. */
export function reportLines(report: SheetReport): string[] {
  const byRef = new Map<string, string[]>();
  for (const sheet of report.affected) {
    for (const { kind, key, where } of sheet.lost) {
      const ref = `${kind} '${key}'`;
      const who = `${sheet.name}${sheet.completed ? '' : ', a medias'} (${where.join(', ')})`;
      byRef.set(ref, [...(byRef.get(ref) ?? []), who]);
    }
  }
  return [...byRef].map(
    ([ref, who]) => `${ref} ya no está en el compendio · ${who.length} de ${report.total} fichas: ${who.join('; ')}`,
  );
}
