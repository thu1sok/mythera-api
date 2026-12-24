import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document } from 'mongoose';

export type CompendiumCreatureDocument = CompendiumCreature & Document;

export const CREATURE_SIZES = [
  'Tiny',
  'Small',
  'Medium',
  'Large',
  'Huge',
  'Gargantuan',
] as const;
export type CreatureSize = (typeof CREATURE_SIZES)[number];

export const CREATURE_TYPES = [
  'aberration',
  'beast',
  'celestial',
  'construct',
  'dragon',
  'elemental',
  'fey',
  'fiend',
  'giant',
  'humanoid',
  'monstrosity',
  'ooze',
  'plant',
  'undead',
] as const;
export type CreatureType = (typeof CREATURE_TYPES)[number];

export const INITIATIVE_PROFICIENCIES = ['none', 'proficient', 'expertise'] as const;
export type InitiativeProficiency = (typeof INITIATIVE_PROFICIENCIES)[number];

export const ABILITY_KEYS = ['str', 'dex', 'con', 'int', 'wis', 'cha'] as const;
export type CreatureAbilityKey = (typeof ABILITY_KEYS)[number];

@Schema({ _id: false })
export class CreatureSpeeds {
  @Prop({ required: true, default: 30 })
  walk: number;

  @Prop({ required: false, default: 0 })
  fly?: number;

  @Prop({ required: false, default: false })
  hover?: boolean;

  @Prop({ required: false, default: 0 })
  swim?: number;

  @Prop({ required: false, default: 0 })
  climb?: number;

  @Prop({ required: false, default: 0 })
  burrow?: number;
}

export const CreatureSpeedsSchema = SchemaFactory.createForClass(CreatureSpeeds);

@Schema({ _id: false })
export class CreatureAbilityScores {
  @Prop({ required: true, default: 10 })
  str: number;

  @Prop({ required: true, default: 10 })
  dex: number;

  @Prop({ required: true, default: 10 })
  con: number;

  @Prop({ required: true, default: 10 })
  int: number;

  @Prop({ required: true, default: 10 })
  wis: number;

  @Prop({ required: true, default: 10 })
  cha: number;
}

export const CreatureAbilityScoresSchema =
  SchemaFactory.createForClass(CreatureAbilityScores);

@Schema({ _id: false })
export class CreatureSkillEntry {
  @Prop({ required: true })
  name: string;

  @Prop({ required: true })
  bonus: number;
}

export const CreatureSkillEntrySchema = SchemaFactory.createForClass(CreatureSkillEntry);

export const CREATURE_ATTACK_KINDS = [
  'none',
  'melee_weapon',
  'ranged_weapon',
  'melee_or_ranged',
  'melee_spell',
  'ranged_spell',
  'save',
  'utility',
] as const;
export type CreatureAttackKind = (typeof CREATURE_ATTACK_KINDS)[number];

@Schema({ _id: false })
export class CreatureDamageEntry {
  @Prop({ required: true })
  dice: string;

  @Prop({ required: false, default: '' })
  damageType?: string;

  @Prop({ required: false, default: '' })
  label?: string;
}

export const CreatureDamageEntrySchema =
  SchemaFactory.createForClass(CreatureDamageEntry);

@Schema({ _id: false })
export class CreatureFeature {
  @Prop({ required: true })
  id: string;

  @Prop({ required: true })
  name: string;

  @Prop({ required: false, default: '' })
  usage?: string;

  @Prop({ required: false, default: '' })
  descriptionHtml?: string;

  @Prop({ required: false, enum: CREATURE_ATTACK_KINDS, default: 'none' })
  attackKind?: CreatureAttackKind;

  @Prop({ required: false, default: null })
  attackBonus?: number | null;

  @Prop({ required: false, default: '' })
  reachOrRange?: string;

  @Prop({ required: false, default: '' })
  target?: string;

  @Prop({ required: false, default: '' })
  saveAbility?: string;

  @Prop({ required: false, default: null })
  saveDc?: number | null;

  @Prop({ type: [CreatureDamageEntrySchema], required: false, default: () => [] })
  damages?: CreatureDamageEntry[];

  @Prop({ required: false, default: '' })
  extraDice?: string;

  @Prop({ required: false, default: '' })
  extraDiceLabel?: string;
}

export const CreatureFeatureSchema = SchemaFactory.createForClass(CreatureFeature);

@Schema({ collection: 'compendium_creatures', timestamps: true })
export class CompendiumCreature {
  @Prop({ required: true })
  name: string;

  @Prop({ required: false, index: true })
  slug?: string;

  @Prop({ required: false, default: '' })
  imageUrl?: string;

  @Prop({ required: true, enum: CREATURE_SIZES, default: 'Medium' })
  size: CreatureSize;

  @Prop({ required: true, enum: CREATURE_TYPES, default: 'humanoid' })
  creatureType: CreatureType;

  @Prop({ required: false, default: '' })
  subtype?: string;

  @Prop({ required: false, default: 'Sin alineamiento' })
  alignment?: string;

  @Prop({ type: [String], required: false, default: () => [] })
  habitat?: string[];

  @Prop({ type: [String], required: false, default: () => [] })
  treasure?: string[];

  @Prop({ required: true, default: 10 })
  armorClass: number;

  @Prop({ required: false, default: '' })
  armorClassNotes?: string;

  @Prop({
    required: false,
    enum: INITIATIVE_PROFICIENCIES,
    default: 'none',
  })
  initiativeProficiency?: InitiativeProficiency;

  @Prop({ required: false, default: null })
  initiativeBonus?: number | null;

  @Prop({ required: true, default: 10 })
  hitPoints: number;

  @Prop({ required: false, default: '' })
  hitDice?: string;

  @Prop({ type: CreatureSpeedsSchema, default: () => ({ walk: 30 }) })
  speeds: CreatureSpeeds;

  @Prop({
    type: CreatureAbilityScoresSchema,
    default: () => ({ str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 }),
  })
  abilityScores: CreatureAbilityScores;

  @Prop({ type: [String], required: false, default: () => [] })
  savingThrowProficiencies?: CreatureAbilityKey[];

  @Prop({ type: [CreatureSkillEntrySchema], required: false, default: () => [] })
  skills?: CreatureSkillEntry[];

  @Prop({ type: [String], required: false, default: () => [] })
  damageVulnerabilities?: string[];

  @Prop({ type: [String], required: false, default: () => [] })
  damageResistances?: string[];

  @Prop({ type: [String], required: false, default: () => [] })
  damageImmunities?: string[];

  @Prop({ type: [String], required: false, default: () => [] })
  conditionImmunities?: string[];

  @Prop({ type: [String], required: false, default: () => [] })
  gear?: string[];

  @Prop({ type: [String], required: false, default: () => [] })
  senses?: string[];

  @Prop({ required: false, default: null })
  passivePerception?: number | null;

  @Prop({ required: false, default: '' })
  languages?: string;

  /** Vacío = todavía sin valor de desafío: no da PX hasta que lo tenga. */
  @Prop({ required: false, default: '' })
  challengeRating: string;

  /** Copia de lo que manda el valor de desafío (xpForChallenge). Al leer se recalcula: los guardados viejos pueden traer los 200 de antes. */
  @Prop({ required: false, default: 0 })
  xp?: number;

  @Prop({ required: false, default: null })
  xpInLair?: number | null;

  @Prop({ required: false, default: 2 })
  proficiencyBonus?: number;

  @Prop({ type: [CreatureFeatureSchema], required: false, default: () => [] })
  traits?: CreatureFeature[];

  @Prop({ type: [CreatureFeatureSchema], required: false, default: () => [] })
  actions?: CreatureFeature[];

  @Prop({ type: [CreatureFeatureSchema], required: false, default: () => [] })
  bonusActions?: CreatureFeature[];

  @Prop({ type: [CreatureFeatureSchema], required: false, default: () => [] })
  reactions?: CreatureFeature[];

  @Prop({ required: false, default: 0 })
  legendaryActionsPerRound?: number;

  @Prop({ required: false, default: 0 })
  legendaryActionsInLair?: number;

  @Prop({ required: false, default: '' })
  legendaryActionsIntro?: string;

  @Prop({ type: [CreatureFeatureSchema], required: false, default: () => [] })
  legendaryActions?: CreatureFeature[];

  @Prop({ required: false, default: '' })
  lairEffectsHtml?: string;

  @Prop({ required: false, default: '' })
  descriptionHtml?: string;

  @Prop({ required: false, default: false })
  isNpc?: boolean;

  @Prop({ required: false, default: false })
  isPrivate?: boolean;

  @Prop({ required: false, default: null, index: true })
  ownerUserId?: string | null;
}

export const CompendiumCreatureSchema =
  SchemaFactory.createForClass(CompendiumCreature);
