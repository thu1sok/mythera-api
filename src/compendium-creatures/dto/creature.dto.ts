import {
  IsArray,
  IsBoolean,
  IsIn,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { PartialType } from '@nestjs/mapped-types';
import {
  CREATURE_FEATURE_CATEGORIES,
  CreatureFeatureCategory,
} from '../../schema/wiki/compendium/compendium-creature-feature.schema';
import {
  ABILITY_KEYS,
  CREATURE_ATTACK_KINDS,
  CREATURE_SIZES,
  CREATURE_TYPES,
  CreatureAbilityKey,
  CreatureAttackKind,
  CreatureSize,
  CreatureType,
  INITIATIVE_PROFICIENCIES,
  InitiativeProficiency,
} from '../../schema/wiki/compendium/compendium-creature.schema';

export class CreatureSpeedsDto {
  @IsNumber()
  @Type(() => Number)
  @Min(0)
  walk: number;

  @IsOptional()
  @IsNumber()
  @Type(() => Number)
  @Min(0)
  fly?: number;

  @IsOptional()
  @IsBoolean()
  hover?: boolean;

  @IsOptional()
  @IsNumber()
  @Type(() => Number)
  @Min(0)
  swim?: number;

  @IsOptional()
  @IsNumber()
  @Type(() => Number)
  @Min(0)
  climb?: number;

  @IsOptional()
  @IsNumber()
  @Type(() => Number)
  @Min(0)
  burrow?: number;
}

export class CreatureAbilityScoresDto {
  @IsNumber()
  @Type(() => Number)
  @Min(1)
  @Max(30)
  str: number;

  @IsNumber()
  @Type(() => Number)
  @Min(1)
  @Max(30)
  dex: number;

  @IsNumber()
  @Type(() => Number)
  @Min(1)
  @Max(30)
  con: number;

  @IsNumber()
  @Type(() => Number)
  @Min(1)
  @Max(30)
  int: number;

  @IsNumber()
  @Type(() => Number)
  @Min(1)
  @Max(30)
  wis: number;

  @IsNumber()
  @Type(() => Number)
  @Min(1)
  @Max(30)
  cha: number;
}

export class CreatureSkillEntryDto {
  @IsString()
  @IsNotEmpty()
  name: string;

  @IsNumber()
  @Type(() => Number)
  bonus: number;
}

export class CreatureDamageEntryDto {
  @IsString()
  @IsNotEmpty()
  dice: string;

  @IsOptional()
  @IsString()
  damageType?: string;

  @IsOptional()
  @IsString()
  label?: string;
}

export class CreatureFeatureDto {
  @IsOptional()
  @IsString()
  id?: string;

  @IsString()
  @IsNotEmpty()
  name: string;

  @IsOptional()
  @IsString()
  usage?: string;

  @IsOptional()
  @IsString()
  descriptionHtml?: string;

  @IsOptional()
  @IsIn(CREATURE_ATTACK_KINDS)
  attackKind?: CreatureAttackKind;

  @IsOptional()
  @IsNumber()
  @Type(() => Number)
  attackBonus?: number | null;

  @IsOptional()
  @IsString()
  reachOrRange?: string;

  @IsOptional()
  @IsString()
  target?: string;

  @IsOptional()
  @IsString()
  saveAbility?: string;

  @IsOptional()
  @IsNumber()
  @Type(() => Number)
  saveDc?: number | null;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreatureDamageEntryDto)
  damages?: CreatureDamageEntryDto[];

  @IsOptional()
  @IsString()
  extraDice?: string;

  @IsOptional()
  @IsString()
  extraDiceLabel?: string;
}

export class CreateCreatureDto {
  @IsString()
  @IsNotEmpty()
  name: string;

  @IsOptional()
  @IsString()
  imageUrl?: string;

  @IsOptional()
  @IsIn(CREATURE_SIZES)
  size?: CreatureSize;

  @IsOptional()
  @IsIn(CREATURE_TYPES)
  creatureType?: CreatureType;

  @IsOptional()
  @IsString()
  subtype?: string;

  @IsOptional()
  @IsString()
  alignment?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  habitat?: string[];

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  treasure?: string[];

  @IsOptional()
  @IsNumber()
  @Type(() => Number)
  @Min(1)
  armorClass?: number;

  @IsOptional()
  @IsString()
  armorClassNotes?: string;

  @IsOptional()
  @IsIn(INITIATIVE_PROFICIENCIES)
  initiativeProficiency?: InitiativeProficiency;

  @IsOptional()
  @IsNumber()
  @Type(() => Number)
  initiativeBonus?: number | null;

  @IsOptional()
  @IsNumber()
  @Type(() => Number)
  @Min(1)
  hitPoints?: number;

  @IsOptional()
  @IsString()
  hitDice?: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => CreatureSpeedsDto)
  speeds?: CreatureSpeedsDto;

  @IsOptional()
  @ValidateNested()
  @Type(() => CreatureAbilityScoresDto)
  abilityScores?: CreatureAbilityScoresDto;

  @IsOptional()
  @IsArray()
  @IsIn(ABILITY_KEYS, { each: true })
  savingThrowProficiencies?: CreatureAbilityKey[];

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreatureSkillEntryDto)
  skills?: CreatureSkillEntryDto[];

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  damageVulnerabilities?: string[];

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  damageResistances?: string[];

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  damageImmunities?: string[];

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  conditionImmunities?: string[];

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  gear?: string[];

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  senses?: string[];

  @IsOptional()
  @IsNumber()
  @Type(() => Number)
  passivePerception?: number | null;

  @IsOptional()
  @IsString()
  languages?: string;

  @IsOptional()
  @IsString()
  challengeRating?: string;

  @IsOptional()
  @IsNumber()
  @Type(() => Number)
  @Min(0)
  xp?: number;

  @IsOptional()
  @IsNumber()
  @Type(() => Number)
  @Min(0)
  xpInLair?: number | null;

  @IsOptional()
  @IsNumber()
  @Type(() => Number)
  @Min(2)
  @Max(9)
  proficiencyBonus?: number;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreatureFeatureDto)
  traits?: CreatureFeatureDto[];

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreatureFeatureDto)
  actions?: CreatureFeatureDto[];

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreatureFeatureDto)
  bonusActions?: CreatureFeatureDto[];

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreatureFeatureDto)
  reactions?: CreatureFeatureDto[];

  @IsOptional()
  @IsNumber()
  @Type(() => Number)
  @Min(0)
  legendaryActionsPerRound?: number;

  @IsOptional()
  @IsNumber()
  @Type(() => Number)
  @Min(0)
  legendaryActionsInLair?: number;

  @IsOptional()
  @IsString()
  legendaryActionsIntro?: string;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreatureFeatureDto)
  legendaryActions?: CreatureFeatureDto[];

  @IsOptional()
  @IsString()
  lairEffectsHtml?: string;

  @IsOptional()
  @IsString()
  descriptionHtml?: string;

  @IsOptional()
  @IsBoolean()
  isNpc?: boolean;

  @IsOptional()
  @IsBoolean()
  isPrivate?: boolean;
}

export class UpdateCreatureDto extends PartialType(CreateCreatureDto) {}

export class SaveCreatureFeatureTemplateDto extends CreatureFeatureDto {
  @IsIn(CREATURE_FEATURE_CATEGORIES)
  category: CreatureFeatureCategory;

  @IsOptional()
  @IsString()
  sourceCreatureName?: string;

  @IsOptional()
  @IsBoolean()
  isNpc?: boolean;

  @IsOptional()
  @IsBoolean()
  isPrivate?: boolean;
}
