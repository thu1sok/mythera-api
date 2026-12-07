import {
  IsArray,
  IsBoolean,
  IsIn,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Min,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { PartialType } from '@nestjs/mapped-types';
import {
  CAMPAIGN_STATUSES,
  CampaignStatus,
  HEX_EVENT_TYPES,
  HexEventType,
} from '../../schema/campaigns/campaign.schema';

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

export class HexEventDto {
  @IsOptional()
  @IsString()
  id?: string;

  @IsString()
  @IsIn(HEX_EVENT_TYPES)
  type: HexEventType;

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
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => SideAdventureHexCellDto)
  hexes?: SideAdventureHexCellDto[];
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
  @IsIn(CAMPAIGN_STATUSES)
  status?: CampaignStatus;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CampaignAdventureDto)
  adventures?: CampaignAdventureDto[];
}

export class UpdateCampaignDto extends PartialType(CreateCampaignDto) {}
