import {
  ArrayMinSize,
  IsArray,
  IsIn,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import { Type, Transform, plainToInstance } from 'class-transformer';
import { DurmienteRoadStyle } from '../../schema/roads/durmiente-roads.schema';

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
  @IsString()
  color?: string;

  @IsOptional()
  @Transform(({ value }) => (value === undefined ? undefined : Number(value)))
  @IsNumber()
  @Min(1)
  @Max(12)
  width?: number;

  @IsOptional()
  @IsIn(['solid', 'dashed', 'dotted'])
  style?: DurmienteRoadStyle;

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
  @IsString()
  color?: string;

  @IsOptional()
  @Transform(({ value }) => (value === undefined ? undefined : Number(value)))
  @IsNumber()
  @Min(1)
  @Max(12)
  width?: number;

  @IsOptional()
  @IsIn(['solid', 'dashed', 'dotted'])
  style?: DurmienteRoadStyle;

  @IsOptional()
  @Transform(({ value }) => parsePoints(value))
  @IsArray()
  @ArrayMinSize(2)
  @ValidateNested({ each: true })
  @Type(() => RoadPointDto)
  points?: RoadPointDto[];
}
