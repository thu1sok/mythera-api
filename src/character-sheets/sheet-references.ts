/**
 * Lo que una ficha guarda del compendio y ya no existe en él.
 *
 * El 20-dic-2026 Arcana dejó el catálogo de habilidades y las fichas que la
 * tenían perdieron la competencia sin que nadie se enterara: la ficha pinta
 * lo que hay en el catálogo y lo que no está, no sale. Los tests del seed no
 * lo ven, porque ahí todo cuadra; lo que se queda viejo son las fichas.
 *
 * Aquí solo se mira y se dice. No se corrige nada: si una clave cambió de
 * nombre o se fue es una decisión de la mesa.
 */
import {
  COMPENDIUM_CATALOGS,
  ChoiceType,
} from '../schema/wiki/compendium/compendium-mechanics.types';
import {
  CompendiumSource,
  choicesIn,
  optionsByType,
  slugs,
} from '../compendium/choice-options';

export interface LostReference {
  /** 'habilidad', 'dote general', 'rasgo'... */
  kind: string;
  key: string;
  /** En qué partes de la ficha aparece. */
  where: string[];
}

const KIND: Record<ChoiceType, string> = {
  SKILL_PROFICIENCY: 'habilidad',
  SKILL_EXPERTISE: 'habilidad',
  SKILL_PROFICIENCY_OR_EXPERTISE: 'habilidad',
  TOOL_PROFICIENCY: 'herramienta',
  SKILL_OR_TOOL_PROFICIENCY: 'habilidad o herramienta',
  INSTRUMENT_PROFICIENCY: 'instrumento',
  WEAPON_MASTERY: 'arma',
  ORIGIN_FEAT: 'dote de origen',
  GENERAL_FEAT: 'dote general',
  COMBAT_TECHNIQUE: 'técnica de combate',
  COMBAT_MANEUVER: 'maniobra',
  ANIMAL_COMPANION: 'compañero animal',
  ABILITY_SCORE_INCREASE: 'característica',
  SAVING_THROW_PROFICIENCY: 'característica',
  PRIMARY_ABILITY: 'característica',
  DAMAGE_RESISTANCE: 'tipo de daño',
};

type Dict = Record<string, unknown>;
const dict = (v: unknown): Dict =>
  typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Dict) : {};
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const texts = (v: unknown): string[] =>
  (Array.isArray(v) ? v : [v]).filter(
    (x): x is string => typeof x === 'string' && x !== '',
  );

/** Un comprobador para un compendio dado: se prepara una vez y sirve para todas las fichas. */
export function sheetChecker(
  source: CompendiumSource,
): (sheet: unknown) => LostReference[] {
  const { skills, tools, armors, weapons, abilities } = COMPENDIUM_CATALOGS;
  const keys = (l: readonly { key: string }[]) => l.map((x) => x.key);
  const byType = optionsByType(source);
  const itemSlugs = slugs(source.items);

  const typeOfChoice = new Map<string, ChoiceType>();
  for (const choice of choicesIn(Object.values(source))) {
    typeOfChoice.set(choice.id, choice.type);
  }

  /** Qué vale en cada categoría de competencia. */
  const byCategory: Record<string, [string, Set<string>]> = {
    SKILL: ['habilidad', new Set(keys(skills))],
    TOOL: ['herramienta', new Set([...keys(tools), ...itemSlugs])],
    INSTRUMENT: ['instrumento', new Set([...keys(tools), ...itemSlugs])],
    WEAPON: ['arma', new Set([...keys(weapons), ...itemSlugs])],
    ARMOR: ['armadura', new Set([...keys(armors), ...itemSlugs])],
    SHIELD: ['escudo', new Set([...keys(armors), ...itemSlugs])],
    SAVING_THROW: ['característica', new Set(keys(abilities))],
  };

  return (sheet) => {
    const lost = new Map<string, LostReference>();
    const check = (
      kind: string,
      valid: Iterable<string>,
      values: unknown,
      where: string,
    ) => {
      const ok = new Set(valid);
      for (const key of texts(values)) {
        if (ok.has(key)) continue;
        const id = `${kind}|${key}`;
        const ref = lost.get(id) ?? { kind, key, where: [] };
        if (!ref.where.includes(where)) ref.where.push(where);
        lost.set(id, ref);
      }
    };
    const checkChoice = (choiceId: unknown, selected: unknown, where: string) => {
      const type = typeOfChoice.get(String(choiceId));
      if (!type) {
        check('elección', [], String(choiceId), where);
        return;
      }
      // Las armas hechas a mano ('custom-...') viven en la ficha, no en el compendio.
      const values = texts(selected).filter(
        (v) => type !== 'WEAPON_MASTERY' || !v.startsWith('custom-'),
      );
      check(KIND[type], byType[type], values, where);
    };
    const ownWeapons = (v: unknown) =>
      texts(v).filter((s) => !s.startsWith('custom-'));

    const doc = dict(sheet);
    const build = dict(doc.build);
    check('raza', slugs(source.races), build.raceSlug, 'raza');
    check('rasgo', slugs(source.traits), build.traitSlugs, 'rasgos');
    check('estilo', slugs(source.styles), build.styleSlug, 'estilo');
    check('arquetipo', slugs(source.archetypes), build.archetypeSlug, 'arquetipo');
    check('dote de origen', byType.ORIGIN_FEAT, build.originFeatSlugs, 'dotes');
    check('dote general', byType.GENERAL_FEAT, build.generalFeatSlugs, 'dotes');
    check('técnica de combate', byType.COMBAT_TECHNIQUE, build.combatTechniqueSlugs, 'técnicas');
    check('maniobra', byType.COMBAT_MANEUVER, build.maneuverSlugs, 'maniobras');
    check('arma', byType.WEAPON_MASTERY, ownWeapons(build.weaponMasterySlugs), 'maestrías');

    for (const raw of list(build.choices)) {
      const c = dict(raw);
      checkChoice(c.choiceId, c.selected, 'elecciones');
    }
    for (const raw of list(build.proficiencies)) {
      const p = dict(raw);
      const category = byCategory[String(p.category)];
      if (category) check(category[0], category[1], p.value, 'competencias');
      else check('categoría de competencia', [], String(p.category), 'competencias');
    }

    // Lo que se ha cambiado a mano desde «Editar».
    const over = dict(doc.overrides);
    const byHand = 'cambios a mano';
    check('habilidad', keys(skills), Object.keys(dict(over.skills)), byHand);
    check('habilidad', keys(skills), Object.keys(dict(over.skillProficiencies)), byHand);
    check('dote general', byType.GENERAL_FEAT, over.addedGeneralFeatSlugs, byHand);
    check('arma', byType.WEAPON_MASTERY, ownWeapons(over.addedWeaponMasterySlugs), byHand);
    for (const map of [
      ...list(over.addedGeneralFeatChoices),
      ...Object.values(dict(over.editedBuildFeatChoices)),
    ]) {
      for (const [id, selected] of Object.entries(dict(map))) {
        checkChoice(id, selected, byHand);
      }
    }

    // Heridas y bonificadores que apuntan a una habilidad.
    for (const pack of list(dict(doc.state).modifierPacks)) {
      for (const raw of list(dict(pack).modifiers)) {
        const m = dict(raw);
        if (m.category === 'skill') {
          check('habilidad', keys(skills), m.target, 'modificadores');
        }
      }
    }
    return [...lost.values()];
  };
}
