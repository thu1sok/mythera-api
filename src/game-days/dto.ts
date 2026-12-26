import { Type } from 'class-transformer';
import { LairPlanDto } from '../campaigns/dto/campaign.dto';
import { SheetHpRulesDto } from '../character-sheets/dto';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsDefined, IsIn, IsInt, IsMongoId, IsOptional, IsString, Matches, Max, MaxLength, Min, MinLength, ValidateIf, ValidateNested } from 'class-validator';

export class OpenGameDayDto {
  @IsOptional() @IsString() @MaxLength(120)
  title?: string;

  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/)
  date?: string;
}

export class JoinGameDayDto {
  @IsMongoId()
  characterId!: string;
}

export class AddManualPlayerDto {
  @IsString() @MinLength(1) @MaxLength(60)
  name!: string;
}

export class ChatMessageDto {
  @IsString() @MinLength(1) @MaxLength(2000)
  text!: string;
}

export class NoteDto {
  @IsString() @MinLength(1) @MaxLength(500)
  text!: string;
}

export class StartEncounterDto {
  @IsOptional() @IsString() @MaxLength(120)
  title?: string;
}

export class SetInitiativeDto {
  @IsString()
  participantId!: string;

  @Type(() => Number) @IsInt() @Min(-20) @Max(60)
  value!: number;

  @IsIn(['rolled', 'typed'])
  method!: 'rolled' | 'typed';

  /** Para los empates. Los personajes lo mandan desde su ficha. */
  @IsOptional() @Type(() => Number) @IsInt() @Min(-10) @Max(15)
  dexMod?: number;
}

export class AddCreaturesDto {
  @IsMongoId()
  creatureId!: string;

  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(20)
  count?: number;
}

export class AddManualParticipantDto {
  @IsString() @MinLength(1) @MaxLength(60)
  name!: string;

  @IsOptional() @Type(() => Number) @IsInt() @Min(-20) @Max(60)
  initiative?: number;

  @IsOptional() @Type(() => Number) @IsInt() @Min(-10) @Max(15)
  dexMod?: number;

  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(50)
  armorClass?: number;

  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(9999)
  hpMax?: number;
}

export class SetOrderDto {
  @IsArray() @ArrayMaxSize(200) @IsString({ each: true })
  order!: string[];
}

/** La tirada de la calculadora: lo que se escribió y lo que salió en cada dado (negativo, si se restaba). */
export class HpRollDto {
  @Matches(/^(\d{1,4}|\d{0,2}d\d{1,3})([+-](\d{1,4}|\d{0,2}d\d{1,3}))*$/) @MaxLength(28)
  expression!: string;

  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(400) @IsInt({ each: true }) @Min(-100, { each: true }) @Max(100, { each: true })
  dice!: number[];
}

export class HpChangeDto {
  /** Negativo, daño; positivo, curación. */
  @Type(() => Number) @IsInt() @Min(-9999) @Max(9999)
  delta!: number;

  /** Si la cifra salió de unos dados, cuáles: es para el registro. */
  @IsOptional() @ValidateNested() @Type(() => HpRollDto)
  roll?: HpRollDto;

  /** Solo si es un personaje: lo que hay que saber de su ficha, que calcula el front. */
  @IsOptional() @ValidateNested() @Type(() => SheetHpRulesDto)
  sheet?: SheetHpRulesDto;
}

export class ConditionDto {
  @IsOptional() @IsString() @MaxLength(60)
  add?: string;

  @IsOptional() @IsString() @MaxLength(60)
  remove?: string;

  /** El nombre del estado, para el registro, cuando lo que va es el slug (personajes). */
  @IsOptional() @IsString() @MaxLength(60)
  label?: string;
}

export class OpenRoomDto {
  /** El bloque de encuentro de la aventura. */
  @IsString() @MinLength(1) @MaxLength(100)
  blockId!: string;
}

export class SetLairDto {
  /** `null` la quita. */
  @ValidateIf((o: SetLairDto) => o.lair !== null) @IsDefined() @ValidateNested() @Type(() => LairPlanDto)
  lair!: LairPlanDto | null;
}

export class GiveTreasureDto {
  @IsString()
  participantId!: string;

  /** Sin ella, todo lo que quede. */
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(1000000)
  quantity?: number;
}

export class XpShareDto {
  @IsString()
  participantId!: string;

  @Type(() => Number) @IsInt() @Min(0) @Max(100000)
  amount!: number;
}

export class EndEncounterDto {
  @IsOptional() @IsString() @MaxLength(300)
  summary?: string;

  /** Cuánta experiencia se lleva cada uno. Sin esto, nadie recibe nada. */
  @IsOptional() @IsArray() @ArrayMaxSize(50) @ValidateNested({ each: true }) @Type(() => XpShareDto)
  xp?: XpShareDto[];
}
