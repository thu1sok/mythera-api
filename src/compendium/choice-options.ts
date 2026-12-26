import {
  COMPENDIUM_CATALOGS,
  ChoiceType,
  CompendiumChoice,
} from '../schema/wiki/compendium/compendium-mechanics.types';

/** Lo mínimo de un documento del compendio para saber qué se puede elegir. */
export interface CompendiumDoc {
  slug?: string;
}

/** El compendio por colecciones: el del seed o el de la base, da igual. */
export interface CompendiumSource {
  races: readonly CompendiumDoc[];
  traits: readonly CompendiumDoc[];
  originFeats: readonly CompendiumDoc[];
  generalFeats: readonly CompendiumDoc[];
  combatTechniques: readonly CompendiumDoc[];
  styles: readonly CompendiumDoc[];
  archetypes: readonly (CompendiumDoc & { appendix?: unknown })[];
  items: readonly (CompendiumDoc & { category?: string })[];
}

const keys = (list: readonly { key: string }[]) => list.map((x) => x.key);
export const slugs = (list: readonly CompendiumDoc[]) =>
  list.map((x) => x.slug).filter((s): s is string => !!s);

const appendixSlugs = (
  archetypes: CompendiumSource['archetypes'],
  type: string,
  field: 'maneuvers' | 'companionStats',
  onlySlug?: string,
): string[] =>
  archetypes
    .filter((a) => !onlySlug || a.slug === onlySlug)
    .flatMap((a) => {
      const appendix = a.appendix as
        | {
            type?: string;
            maneuvers?: CompendiumDoc[];
            companionStats?: CompendiumDoc[];
          }
        | undefined;
      return appendix?.type === type ? slugs(appendix[field] ?? []) : [];
    });

/**
 * De dónde sale cada tipo de elección.
 *
 * Son las mismas listas que usa el front para construir las opciones
 * (baseOptionsForType en el creador de personajes). Si allí cambia de dónde
 * sale un tipo, se cambia aquí también.
 */
export function optionsByType(
  source: CompendiumSource,
): Record<ChoiceType, readonly string[]> {
  const { abilities, skills, tools, damageTypes } = COMPENDIUM_CATALOGS;
  return {
    SKILL_PROFICIENCY: keys(skills),
    SKILL_EXPERTISE: keys(skills),
    SKILL_PROFICIENCY_OR_EXPERTISE: keys(skills),
    TOOL_PROFICIENCY: keys(tools),
    SKILL_OR_TOOL_PROFICIENCY: [...keys(skills), ...keys(tools)],
    // Obsoleto: el front ya no le da opciones. Una elección de este tipo con claves concretas no se podría cumplir.
    INSTRUMENT_PROFICIENCY: [],
    WEAPON_MASTERY: slugs(source.items.filter((i) => i.category === 'WEAPON')),
    ORIGIN_FEAT: slugs(source.originFeats),
    GENERAL_FEAT: slugs(source.generalFeats),
    COMBAT_TECHNIQUE: slugs(source.combatTechniques),
    // El front saca las maniobras del apéndice del Combatiente.
    COMBAT_MANEUVER: appendixSlugs(
      source.archetypes,
      'COMBAT_MANEUVERS',
      'maneuvers',
      'combatiente',
    ),
    ANIMAL_COMPANION: appendixSlugs(
      source.archetypes,
      'ANIMAL_COMPANION',
      'companionStats',
    ),
    ABILITY_SCORE_INCREASE: keys(abilities),
    SAVING_THROW_PROFICIENCY: keys(abilities),
    PRIMARY_ABILITY: keys(abilities),
    DAMAGE_RESISTANCE: keys(damageTypes),
  };
}

const CHOICE_TYPES = new Set(
  Object.keys(
    optionsByType({
      races: [],
      traits: [],
      originFeats: [],
      generalFeats: [],
      combatTechniques: [],
      styles: [],
      archetypes: [],
      items: [],
    }),
  ),
);

const isChoice = (o: unknown): o is CompendiumChoice =>
  typeof o === 'object' &&
  o !== null &&
  typeof (o as CompendiumChoice).id === 'string' &&
  typeof (o as CompendiumChoice).count === 'number' &&
  CHOICE_TYPES.has((o as CompendiumChoice).type);

/** Todas las elecciones de un documento, estén donde estén (choices, progression, features...). */
export function choicesIn(node: unknown): CompendiumChoice[] {
  if (Array.isArray(node)) return node.flatMap(choicesIn);
  if (typeof node !== 'object' || node === null) return [];
  return [
    ...(isChoice(node) ? [node] : []),
    ...Object.values(node).flatMap(choicesIn),
  ];
}
