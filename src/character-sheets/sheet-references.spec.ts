import { DEFAULT_COMBAT_TECHNIQUES } from '../compendium/seeds/combat-techniques.seed';
import { DEFAULT_GENERAL_FEATS } from '../compendium/seeds/general-feats.seed';
import { DEFAULT_HUMAN_TRAITS } from '../compendium/seeds/human-traits.seed';
import { ITEMS_SEED } from '../compendium/seeds/items.seed';
import { DEFAULT_ORIGIN_FEATS } from '../compendium/seeds/origin-feats.seed';
import { DEFAULT_RACES } from '../compendium/seeds/races.seed';
import { DEFAULT_ARCHETYPES, DEFAULT_STYLES } from '../compendium/seeds/styles-and-archetypes.seed';
import { reportLines } from './sheet-check';
import { sheetChecker } from './sheet-references';

const SOURCE = {
  races: DEFAULT_RACES,
  traits: DEFAULT_HUMAN_TRAITS,
  originFeats: DEFAULT_ORIGIN_FEATS,
  generalFeats: DEFAULT_GENERAL_FEATS,
  combatTechniques: DEFAULT_COMBAT_TECHNIQUES,
  styles: DEFAULT_STYLES,
  archetypes: DEFAULT_ARCHETYPES,
  items: ITEMS_SEED,
};
const check = sheetChecker(SOURCE);

/** Una ficha en la que todo existe. */
const good = () => ({
  build: {
    raceSlug: 'humano',
    traitSlugs: ['sabedor'],
    originFeatSlugs: ['alerta'],
    styleSlug: 'apoyo',
    archetypeSlug: 'alimanero',
    generalFeatSlugs: ['mente-aguda'],
    combatTechniqueSlugs: [],
    maneuverSlugs: [],
    weaponMasterySlugs: ['daga', 'custom-abc'],
    choices: [
      { choiceId: 'apoyo_skills_choice', sourceSlug: 'apoyo', selected: ['medicina', 'nobleza'] },
      { choiceId: 'alimanero_lv3_companion_type', sourceSlug: 'alimanero', selected: ['animal-terrestre'] },
    ],
    proficiencies: [
      { category: 'SKILL', value: 'medicina', level: 'competente' },
      { category: 'WEAPON', value: 'armas_simples', level: 'competente' },
      { category: 'SHIELD', value: 'escudos', level: 'competente' },
      { category: 'TOOL', value: 'material_curacion', level: 'competente' },
      { category: 'SAVING_THROW', value: 'WIS', level: 'competente' },
    ],
  },
  overrides: { skillProficiencies: { sigilo: 'pericia' }, addedGeneralFeatSlugs: ['observador'] },
  state: { modifierPacks: [{ modifiers: [{ category: 'skill', target: 'sigilo', effect: -1 }, { category: 'armorClass', effect: 1 }] }] },
});

describe('comprobador de fichas', () => {
  it('una ficha con todo en el compendio no tiene nada perdido', () => {
    expect(check(good())).toEqual([]);
  });

  it('una ficha sin empezar no da avisos', () => {
    expect(check({})).toEqual([]);
    expect(check({ build: { raceSlug: '', styleSlug: '', choices: [] } })).toEqual([]);
  });

  it('el caso de Arcana: la elección y la competencia, en un solo aviso', () => {
    const sheet = good();
    sheet.build.choices[0].selected = ['medicina', 'arcana'];
    sheet.build.proficiencies[0].value = 'arcana';
    expect(check(sheet)).toEqual([{ kind: 'habilidad', key: 'arcana', where: ['elecciones', 'competencias'] }]);
  });

  it.each([
    ['raza', (s) => (s.build.raceSlug = 'x')],
    ['rasgo', (s) => s.build.traitSlugs.push('x')],
    ['dote de origen', (s) => s.build.originFeatSlugs.push('x')],
    ['estilo', (s) => (s.build.styleSlug = 'x')],
    ['arquetipo', (s) => (s.build.archetypeSlug = 'x')],
    ['dote general', (s) => s.build.generalFeatSlugs.push('x')],
    ['técnica de combate', (s) => s.build.combatTechniqueSlugs.push('x')],
    ['maniobra', (s) => s.build.maneuverSlugs.push('x')],
    ['arma', (s) => s.build.weaponMasterySlugs.push('x')],
    ['compañero animal', (s) => (s.build.choices[1].selected = ['x'])],
    ['elección', (s) => (s.build.choices[0].choiceId = 'x')],
    ['herramienta', (s) => (s.build.proficiencies[3].value = 'x')],
    ['habilidad', (s) => (s.overrides.skillProficiencies = { x: 'pericia' })],
    ['habilidad', (s) => (s.overrides.skills = { x: 3 })],
    ['dote general', (s) => s.overrides.addedGeneralFeatSlugs.push('x')],
    ['habilidad', (s) => (s.overrides.addedGeneralFeatChoices = [{ apoyo_skills_choice: ['x'] }])],
    ['habilidad', (s) => (s.overrides.editedBuildFeatChoices = { 'a#1': { apoyo_skills_choice: ['x'] } })],
    ['habilidad', (s) => (s.state.modifierPacks[0].modifiers[0].target = 'x')],
  ] as [string, (s: any) => unknown][])('avisa de %s que ya no existe (%#)', (kind, breakIt) => {
    const sheet = good();
    breakIt(sheet);
    expect(check(sheet).map((l) => [l.kind, l.key])).toEqual([[kind, 'x']]);
  });

  it('el aviso junta las fichas de cada cosa perdida', () => {
    const lost = [{ kind: 'habilidad', key: 'arcana', where: ['competencias'] }];
    expect(
      reportLines({
        total: 9,
        affected: [
          { id: '1', name: 'Ilse', completed: true, lost },
          { id: '2', name: 'Bram', completed: false, lost },
        ],
      }),
    ).toEqual([
      "habilidad 'arcana' ya no está en el compendio · 2 de 9 fichas: Ilse (competencias); Bram, a medias (competencias)",
    ]);
  });
});
