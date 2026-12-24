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
  CAMPAIGN_STATUSES,
  CampaignStatus,
  CHALLENGE_CHECK_KINDS,
  ChallengeCheckKind,
  DAY_PHASES,
  DayPhase,
  EVENT_BLOCK_TYPES,
  EventBlockType,
  HEX_EVENT_TYPES,
  HEX_SUB_EVENT_TYPES,
  HexEventType,
  HexSubEventType,
  ROAD_TRAVEL_TYPES,
  RoadTravelType,
  TRANSPORT_MODES,
  TransportMode,
} from '../../schema/campaigns/campaign.schema';

export class TransportSpeedConfigDto {
  @IsOptional()
  @IsNumber()
  @Type(() => Number)
  @Min(1)
  foot?: number;

  @IsOptional()
  @IsNumber()
  @Type(() => Number)
  @Min(1)
  horse?: number;

  @IsOptional()
  @IsNumber()
  @Type(() => Number)
  @Min(1)
  cart?: number;
}

export class PartyMapPositionDto {
  @IsNumber()
  @Type(() => Number)
  col: number;

  @IsNumber()
  @Type(() => Number)
  row: number;

  @IsOptional()
  @IsString()
  adventureId?: string;

  @IsOptional()
  @IsString()
  hexId?: string;
}

export class CampaignTravelClockDto {
  @IsOptional()
  @IsNumber()
  @Type(() => Number)
  @Min(1)
  day?: number;

  @IsOptional()
  @IsNumber()
  @Type(() => Number)
  @Min(0)
  @Max(24)
  hourOfDay?: number;

  @IsOptional()
  @IsIn(DAY_PHASES)
  phase?: DayPhase;

  @IsOptional()
  @IsIn(TRANSPORT_MODES)
  transport?: TransportMode;

  @IsOptional()
  @IsIn(ROAD_TRAVEL_TYPES)
  roadType?: RoadTravelType;

  @IsOptional()
  @IsNumber()
  @Type(() => Number)
  @Min(0)
  phaseProgress?: number;

  @IsOptional()
  @IsNumber()
  @Type(() => Number)
  @Min(0)
  phaseShortRests?: number;

  @IsOptional()
  @IsNumber()
  @Type(() => Number)
  @Min(0)
  totalDaysCounted?: number;

  @IsOptional()
  @IsNumber()
  @Type(() => Number)
  @Min(0)
  totalHoursElapsed?: number;

  @IsOptional()
  @IsNumber()
  @Type(() => Number)
  @Min(0)
  totalPhasesElapsed?: number;

  @IsOptional()
  @IsNumber()
  @Type(() => Number)
  @Min(0)
  totalHexesTraveled?: number;

  @IsOptional()
  @IsNumber()
  @Type(() => Number)
  @Min(0)
  shortRestsCount?: number;

  @IsOptional()
  @IsNumber()
  @Type(() => Number)
  @Min(0)
  longRestsCount?: number;

  @IsOptional()
  @ValidateNested()
  @Type(() => TransportSpeedConfigDto)
  speedConfig?: TransportSpeedConfigDto;

  @IsOptional()
  @ValidateNested()
  @Type(() => PartyMapPositionDto)
  partyPosition?: PartyMapPositionDto | null;
}

export class EncounterCreatureRefDto {
  @IsString()
  @IsNotEmpty()
  creatureId: string;

  @IsNumber()
  @Type(() => Number)
  @Min(1)
  quantity: number;

  @IsOptional()
  @IsString()
  notes?: string;
}

export class TreasureItemRefDto {
  @IsString()
  @IsNotEmpty()
  itemId: string;

  @IsOptional()
  @IsString()
  itemSlug?: string;

  @IsNumber()
  @Type(() => Number)
  @Min(1)
  quantity: number;

  @IsOptional()
  @IsString()
  notes?: string;
}

export class HexSubEventDto {
  @IsOptional()
  @IsString()
  id?: string;

  @IsString()
  @IsIn(HEX_SUB_EVENT_TYPES)
  type: HexSubEventType;

  @IsString()
  @IsNotEmpty()
  title: string;

  @IsOptional()
  @IsString()
  descriptionHtml?: string;

  @IsOptional()
  @IsBoolean()
  completed?: boolean;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => EncounterCreatureRefDto)
  creatures?: EncounterCreatureRefDto[];

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => TreasureItemRefDto)
  treasureItems?: TreasureItemRefDto[];
}

export class TempNpcRefDto {
  @IsOptional()
  @IsString()
  id?: string;

  @IsString()
  @IsNotEmpty()
  name: string;

  @IsOptional()
  @IsString()
  role?: string;

  @IsOptional()
  @IsString()
  notes?: string;

  @IsOptional()
  @IsString()
  imageUrl?: string;

  @IsOptional()
  @IsString()
  creatureId?: string;
}

export class LairEffectDto {
  @IsOptional() @IsString()
  id?: string;

  @IsOptional() @IsString()
  title?: string;

  @IsOptional() @IsString()
  descriptionHtml?: string;

  @IsOptional() @IsIn(CHALLENGE_CHECK_KINDS)
  checkKind?: ChallengeCheckKind;

  @IsOptional() @IsString()
  checkTarget?: string;

  @IsOptional() @IsNumber() @Type(() => Number) @Min(1) @Max(40)
  dc?: number;

  @IsOptional() @IsString()
  successText?: string;

  @IsOptional() @IsString()
  failureText?: string;
}

export class LairPlanDto {
  @IsOptional() @IsString()
  title?: string;

  @IsNumber() @Type(() => Number) @Min(-20) @Max(60)
  initiative: number;

  @IsOptional() @IsNumber() @Type(() => Number) @Min(2) @Max(99)
  fromRound?: number | null;

  @IsOptional() @IsNumber() @Type(() => Number) @Min(-20) @Max(60)
  laterInitiative?: number | null;

  @IsOptional() @IsArray() @ValidateNested({ each: true }) @Type(() => LairEffectDto)
  blocks?: LairEffectDto[];
}

export class EncounterNoteDto {
  @IsOptional() @IsString()
  id?: string;

  @IsString()
  text: string;
}

export class LooseTreasureDto {
  @IsOptional() @IsString()
  id?: string;

  @IsString()
  name: string;

  @IsOptional() @IsNumber() @Type(() => Number) @Min(1)
  quantity?: number;

  @IsOptional() @IsString()
  notes?: string;
}

export class EventBlockDto {
  @IsOptional() @ValidateNested() @Type(() => LairPlanDto)
  lair?: LairPlanDto | null;

  @IsOptional() @IsArray() @ValidateNested({ each: true }) @Type(() => EncounterNoteDto)
  encounterNotes?: EncounterNoteDto[];

  @IsOptional() @IsArray() @ValidateNested({ each: true }) @Type(() => LooseTreasureDto)
  looseTreasures?: LooseTreasureDto[];

  @IsOptional()
  @IsString()
  id?: string;

  @IsOptional()
  @IsString()
  parentId?: string;

  @IsString()
  @IsIn(EVENT_BLOCK_TYPES)
  type: EventBlockType;

  @IsOptional()
  @IsString()
  title?: string;

  @IsOptional()
  @IsString()
  descriptionHtml?: string;

  @IsOptional()
  @IsBoolean()
  completed?: boolean;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => EncounterCreatureRefDto)
  creatures?: EncounterCreatureRefDto[];

  @IsOptional()
  @IsNumber()
  @Type(() => Number)
  @Min(0)
  goldAmount?: number;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => TreasureItemRefDto)
  treasureItems?: TreasureItemRefDto[];

  @IsOptional()
  @IsString()
  @IsIn(CHALLENGE_CHECK_KINDS)
  checkKind?: ChallengeCheckKind;

  @IsOptional()
  @IsString()
  checkTarget?: string;

  @IsOptional()
  @IsNumber()
  @Type(() => Number)
  @Min(1)
  @Max(40)
  dc?: number;

  @IsOptional()
  @IsString()
  successText?: string;

  @IsOptional()
  @IsString()
  failureText?: string;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => TempNpcRefDto)
  tempNpcs?: TempNpcRefDto[];
}

export class EventBlockGroupDto {
  @IsOptional()
  @IsString()
  id?: string;

  @IsOptional()
  @IsString()
  title?: string;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => EventBlockDto)
  blocks?: EventBlockDto[];
}

export class HexEventDto {
  @IsOptional()
  @IsString()
  id?: string;

  @IsOptional()
  @IsString()
  @IsIn(HEX_EVENT_TYPES)
  type?: HexEventType;

  @IsString()
  @IsNotEmpty()
  title: string;

  @IsOptional()
  @IsString()
  summary?: string;

  @IsOptional()
  @IsString()
  descriptionHtml?: string;

  @IsOptional()
  @IsString()
  triggers?: string;

  @IsOptional()
  @IsString()
  outcomesHtml?: string;

  @IsOptional()
  @IsString()
  difficulty?: string;

  @IsOptional()
  @IsString()
  encounterType?: string;

  @IsOptional()
  @IsString()
  dmNotes?: string;

  @IsOptional()
  @IsBoolean()
  completed?: boolean;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => EncounterCreatureRefDto)
  creatures?: EncounterCreatureRefDto[];

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => TreasureItemRefDto)
  treasureItems?: TreasureItemRefDto[];

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => HexSubEventDto)
  subEvents?: HexSubEventDto[];

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => EventBlockDto)
  blocks?: EventBlockDto[];

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => EventBlockGroupDto)
  blockGroups?: EventBlockGroupDto[];
}

export class SideAdventureHexCellDto {
  @IsOptional()
  @IsString()
  id?: string;

  @IsNumber()
  @Type(() => Number)
  col: number;

  @IsNumber()
  @Type(() => Number)
  row: number;

  @IsOptional()
  @IsString()
  label?: string;

  @IsOptional()
  @IsString()
  descriptionHtml?: string;

  @IsOptional()
  @IsString()
  imageUrl?: string;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => HexEventDto)
  events?: HexEventDto[];
}

export class SideAdventureDto {
  @IsOptional()
  @IsString()
  id?: string;

  @IsString()
  @IsNotEmpty()
  title: string;

  @IsOptional()
  @IsString()
  descriptionHtml?: string;

  @IsOptional()
  @IsBoolean()
  completed?: boolean;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => SideAdventureHexCellDto)
  hexes?: SideAdventureHexCellDto[];

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => EventBlockDto)
  blocks?: EventBlockDto[];

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => EventBlockGroupDto)
  blockGroups?: EventBlockGroupDto[];
}

export class AdventureHexCellDto {
  @IsOptional()
  @IsString()
  id?: string;

  @IsNumber()
  @Type(() => Number)
  col: number;

  @IsNumber()
  @Type(() => Number)
  row: number;

  @IsOptional()
  @IsString()
  label?: string;

  @IsOptional()
  @IsString()
  descriptionHtml?: string;

  @IsOptional()
  @IsString()
  imageUrl?: string;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => HexEventDto)
  events?: HexEventDto[];

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => SideAdventureDto)
  sideAdventures?: SideAdventureDto[];
}

export class CampaignAdventureDto {
  @IsOptional()
  @IsString()
  id?: string;

  @IsString()
  @IsNotEmpty()
  title: string;

  @IsOptional()
  @IsString()
  descriptionHtml?: string;

  @IsOptional()
  @IsString()
  imageUrl?: string;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => AdventureHexCellDto)
  hexes?: AdventureHexCellDto[];
}

export class CreateCampaignDto {
  @IsString()
  @IsNotEmpty()
  title: string;

  @IsOptional()
  @IsString()
  descriptionHtml?: string;

  @IsOptional()
  @IsString()
  imageUrl?: string;

  @IsOptional()
  @IsIn(CAMPAIGN_STATUSES)
  status?: CampaignStatus;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  playerCharacterIds?: string[];

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CampaignAdventureDto)
  adventures?: CampaignAdventureDto[];

  @IsOptional()
  @ValidateNested()
  @Type(() => CampaignTravelClockDto)
  travelClock?: CampaignTravelClockDto;
}

export class UpdateCampaignDto extends PartialType(CreateCampaignDto) {}
