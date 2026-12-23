import { Type } from 'class-transformer';
import { IsBoolean, IsInt, IsOptional, IsString, Max, MaxLength, Min, MinLength, ValidateIf } from 'class-validator';

/** Lo que el front calcula de la ficha y la orden de vida necesita (la API no guarda derivados). */
export class SheetHpRulesDto {
  @Type(() => Number) @IsInt() @Min(1) @Max(9999)
  hpMax!: number;

  @IsOptional() @IsBoolean()
  damageAtZeroIsFailure?: boolean;

  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(20)
  rudoMax?: number;
}

export class SheetHpDto extends SheetHpRulesDto {
  /** Negativo, daño; positivo, curación. */
  @Type(() => Number) @IsInt() @Min(-9999) @Max(9999)
  delta!: number;
}

export class SheetConditionDto {
  /** Slug del estado, como lo guarda la ficha. */
  @IsOptional() @IsString() @MinLength(1) @MaxLength(60)
  add?: string;

  @IsOptional() @IsString() @MinLength(1) @MaxLength(60)
  remove?: string;
}

/** Recibir un objeto o dinero. Uno de los dos: `name` (con su slug, si está en el compendio) o `po`. */
export class SheetReceiveDto {
  @IsOptional() @IsString() @MaxLength(120)
  itemSlug?: string;

  @ValidateIf((o) => o.po === undefined) @IsString() @MinLength(1) @MaxLength(120)
  name?: string;

  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(9999)
  quantity?: number;

  @IsOptional() @IsString() @MaxLength(500)
  notes?: string;

  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(1000000)
  po?: number;
}

export class SheetExperienceDto {
  /** Negativo para corregir un reparto mal hecho; la ficha no baja de 0. */
  @Type(() => Number) @IsInt() @Min(-100000) @Max(100000)
  amount!: number;
}
