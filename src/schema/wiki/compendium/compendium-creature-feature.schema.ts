import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document } from 'mongoose';
import {
  CREATURE_ATTACK_KINDS,
  CreatureAttackKind,
  CreatureDamageEntry,
  CreatureDamageEntrySchema,
} from './compendium-creature.schema';

export type CompendiumCreatureFeatureDocument = CompendiumCreatureFeature & Document;

export const CREATURE_FEATURE_CATEGORIES = [
  'traits',
  'actions',
  'bonusActions',
  'reactions',
  'legendaryActions',
] as const;
export type CreatureFeatureCategory = (typeof CREATURE_FEATURE_CATEGORIES)[number];

@Schema({ collection: 'compendium_creature_features', timestamps: true })
export class CompendiumCreatureFeature {
  @Prop({ required: true, enum: CREATURE_FEATURE_CATEGORIES, index: true })
  category: CreatureFeatureCategory;

  @Prop({ required: true })
  name: string;

  @Prop({ required: true, index: true })
  normalizedName: string;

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

  @Prop({ required: false, default: '' })
  sourceCreatureName?: string;

  @Prop({ required: false, default: false, index: true })
  isPrivate?: boolean;

  @Prop({ required: false, default: null, index: true })
  ownerUserId?: string | null;
}

export const CompendiumCreatureFeatureSchema = SchemaFactory.createForClass(
  CompendiumCreatureFeature,
);
CompendiumCreatureFeatureSchema.index({ category: 1, normalizedName: 1, ownerUserId: 1 });
