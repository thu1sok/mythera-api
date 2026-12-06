import { IsString } from 'class-validator';

export class UpdateDmNotesDto {
  @IsString()
  dmNotes: string;
}
