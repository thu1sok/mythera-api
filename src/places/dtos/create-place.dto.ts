import { IsArray, IsBoolean, IsNotEmpty, IsNumber, IsOptional, IsString, ValidateNested } from 'class-validator';
import { Type, Transform, plainToInstance } from 'class-transformer';
import { parseBooleanFlag } from '../../shared/utils/dm-visibility.util';

export class TerrainStampDto {
  @IsNumber()
  @Type(() => Number)
  x: number;

  @IsNumber()
  @Type(() => Number)
  y: number;

  @IsString()
  @IsNotEmpty()
  variant: string;

  @IsOptional()
  @IsNumber()
  @Type(() => Number)
  scale?: number;
}

export class CreatePlaceDto {
  @IsOptional()
  @IsString()
  id?: string;

  @IsString()
  @IsNotEmpty()
  name: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsString()
  @IsNotEmpty()
  type: string;

  @IsNumber()
  @Type(() => Number)
  @IsNotEmpty()
  x: number;

  @IsNumber()
  @Type(() => Number)
  @IsNotEmpty()
  y: number;

  @IsOptional()
  @IsString()
  imageUrl?: string;

  @IsOptional()
  @IsString()
  emblemUrl?: string;

  @IsOptional()
  @IsString()
  iconSize?: string;


  @IsOptional()
  @IsString()
  iconVariant?: string;

  @IsOptional()
  @Transform(({ value }) => {
    if (value === undefined || value === null || value === '') return undefined;
    let parsed = value;
    if (typeof value === 'string') {
      try {
        parsed = JSON.parse(value);
      } catch {
        return value;
      }
    }
    return Array.isArray(parsed) ? plainToInstance(TerrainStampDto, parsed) : parsed;
  })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => TerrainStampDto)
  stamps?: TerrainStampDto[];

  @IsOptional()
  @Transform(({ value }) => parseBooleanFlag(value))
  @IsBoolean()
  isPrivate?: boolean;

  @IsOptional()
  @IsString()
  dmNotes?: string;

  @IsOptional()
  details?: any;
}
