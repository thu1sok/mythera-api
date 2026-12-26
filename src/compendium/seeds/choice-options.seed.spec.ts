/**
 * Integridad del seed: toda clave de `allowedOptions` tiene que existir en la
 * lista de la que el creador saca las opciones de ese tipo.
 *
 * Si no existe, el creador filtra la opción y no la ofrece. Si no queda
 * ninguna, el desplegable sale vacío y no se abre: así estuvo el Compañero
 * Animal del Alimañero desde el seed del 6 de noviembre de 2026 (permitía
 * 'animal_terrestre' y el apéndice se llama 'animal-terrestre').
 *
 * De dónde sale cada tipo está en ../choice-options, que también usa el
 * comprobador de fichas.
 */
import { CompendiumChoice } from '../../schema/wiki/compendium/compendium-mechanics.types';
import { choicesIn, optionsByType } from '../choice-options';
import { DEFAULT_COMBAT_TECHNIQUES } from './combat-techniques.seed';
import { DEFAULT_GENERAL_FEATS } from './general-feats.seed';
import { DEFAULT_HUMAN_TRAITS } from './human-traits.seed';
import { ITEMS_SEED } from './items.seed';
import { DEFAULT_ORIGIN_FEATS } from './origin-feats.seed';
import { DEFAULT_RACES } from './races.seed';
import {
  DEFAULT_ARCHETYPES,
  DEFAULT_STYLES,
} from './styles-and-archetypes.seed';

/** De dónde sale cada tipo de elección, como en el front. */
const OPTIONS = optionsByType({
  races: DEFAULT_RACES,
  traits: DEFAULT_HUMAN_TRAITS,
  originFeats: DEFAULT_ORIGIN_FEATS,
  generalFeats: DEFAULT_GENERAL_FEATS,
  combatTechniques: DEFAULT_COMBAT_TECHNIQUES,
  styles: DEFAULT_STYLES,
  archetypes: DEFAULT_ARCHETYPES,
  items: ITEMS_SEED,
});

const SOURCES: [string, readonly { slug?: string }[]][] = [
  ['raza', DEFAULT_RACES],
  ['rasgo', DEFAULT_HUMAN_TRAITS],
  ['dote de origen', DEFAULT_ORIGIN_FEATS],
  ['dote general', DEFAULT_GENERAL_FEATS],
  ['técnica', DEFAULT_COMBAT_TECHNIQUES],
  ['estilo', DEFAULT_STYLES],
  ['arquetipo', DEFAULT_ARCHETYPES],
];

const ALL = SOURCES.flatMap(([kind, docs]) => {
  return docs.flatMap((doc) =>
    choicesIn(doc).map((choice): { path: string; choice: CompendiumChoice } => ({
      path: `${kind} ${doc.slug}`,
      choice,
    })),
  );
});

describe('seed: las claves de allowedOptions existen', () => {
  it('encuentra las elecciones del seed (si no, el recorrido está mal y el test no prueba nada)', () => {
    expect(ALL.length).toBeGreaterThan(50);
    expect(
      ALL.some(({ choice }) => choice.id === 'alimanero_lv3_companion_type'),
    ).toBe(true);
  });

  it('cada tipo tiene de dónde sacar opciones', () => {
    const empty = Object.entries(OPTIONS)
      .filter(
        ([type, list]) =>
          type !== 'INSTRUMENT_PROFICIENCY' && list.length === 0,
      )
      .map(([type]) => type);
    expect(empty).toEqual([]);
  });

  it('toda clave permitida es una opción de su tipo', () => {
    const wrong: string[] = [];
    for (const { path, choice } of ALL) {
      const allowed = choice.allowedOptions ?? [];
      if (allowed.length === 0 || allowed.includes('ANY')) continue;
      const valid = new Set(OPTIONS[choice.type]);
      for (const key of allowed) {
        if (!valid.has(key))
          wrong.push(`${path} · ${choice.id} (${choice.type}): '${key}'`);
      }
    }
    expect(wrong).toEqual([]);
  });
});
