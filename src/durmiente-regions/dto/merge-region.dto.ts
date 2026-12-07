import { IsNotEmpty, IsString } from 'class-validator';

export class MergeRegionDto {
  @IsString()
  @IsNotEmpty()
  sourceRegionId: string;
}
