import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import { Type, Transform, plainToInstance } from 'class-transformer';
import {
  DurmienteRoadKind,
  DurmienteRoadStyle,
} from '../../schema/roads/durmiente-roads.schema';
import { parseBooleanFlag } from '../../shared/utils/dm-visibility.util';

export class RoadPointDto {
  @IsNumber()
  @Type(() => Number)
  x: number;

  @IsNumber()
  @Type(() => Number)
  y: number;
}

function parsePoints(value: unknown): unknown {
  let parsed = value;
  if (typeof value === 'string') {
    try {
      parsed = JSON.parse(value);
    } catch {
      return value;
    }
  }
  return Array.isArray(parsed) ? plainToInstance(RoadPointDto, parsed) : parsed;
}

export class CreateRoadDto {
  @IsString()
  name: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsIn(['road', 'river'])
  kind?: DurmienteRoadKind;

  @IsOptional()
  @IsString()
  parentRoadId?: string | null;

  @IsOptional()
  @Transform(({ value }) => (value === undefined || value === null || value === '' ? null : Number(value)))
  @IsNumber()
  parentNodeIndex?: number | null;

  @IsOptional()
  @IsString()
  emblemUrl?: string;

  @IsOptional()
  @IsString()
  color?: string;

  @IsOptional()
  @Transform(({ value }) => (value === undefined ? undefined : Number(value)))
  @IsNumber()
  @Min(0.4)
  @Max(18)
  width?: number;

  @IsOptional()
  @IsIn(['solid', 'dashed', 'dotted'])
  style?: DurmienteRoadStyle;

  @IsOptional()
  @Transform(({ value }) => parseBooleanFlag(value))
  @IsBoolean()
  isPrivate?: boolean;

  @IsOptional()
  @IsString()
  dmNotes?: string;

  @Transform(({ value }) => parsePoints(value))
  @IsArray()
  @ArrayMinSize(2)
  @ValidateNested({ each: true })
  @Type(() => RoadPointDto)
  points: RoadPointDto[];
}

export class UpdateRoadDto {
  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsIn(['road', 'river'])
  kind?: DurmienteRoadKind;

  @IsOptional()
  @IsString()
  parentRoadId?: string | null;

  @IsOptional()
  @Transform(({ value }) => (value === undefined || value === null || value === '' ? null : Number(value)))
  @IsNumber()
  parentNodeIndex?: number | null;

  @IsOptional()
  @IsString()
  emblemUrl?: string;

  @IsOptional()
  @IsString()
  color?: string;

  @IsOptional()
  @Transform(({ value }) => (value === undefined ? undefined : Number(value)))
  @IsNumber()
  @Min(0.4)
  @Max(18)
  width?: number;

  @IsOptional()
  @IsIn(['solid', 'dashed', 'dotted'])
  style?: DurmienteRoadStyle;

  @IsOptional()
  @Transform(({ value }) => parseBooleanFlag(value))
  @IsBoolean()
  isPrivate?: boolean;

  @IsOptional()
  @IsString()
  dmNotes?: string;

  @IsOptional()
  @Transform(({ value }) => parsePoints(value))
  @IsArray()
  @ArrayMinSize(2)
  @ValidateNested({ each: true })
  @Type(() => RoadPointDto)
  points?: RoadPointDto[];
}
