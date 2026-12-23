import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { CharacterSheetsController } from './character-sheets.controller';
import { CharacterSheetsService } from './character-sheets.service';
import { SheetOrdersService } from './sheet-orders.service';
import { SheetCheckService } from './sheet-check.service';
import {
  CharacterSheet,
  CharacterSheetSchema,
} from '../schema/wiki/character-sheet.schema';
import { Character, CharacterSchema } from '../schema/wiki/character.schema';
import { CompendiumItem, CompendiumItemSchema } from '../schema/wiki/compendium/compendium-item.schema';
import { SharedModule } from '../shared/shared.module';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: CharacterSheet.name, schema: CharacterSheetSchema },
      { name: Character.name, schema: CharacterSchema },
      { name: CompendiumItem.name, schema: CompendiumItemSchema },
    ]),
    SharedModule,
  ],
  controllers: [CharacterSheetsController],
  providers: [CharacterSheetsService, SheetOrdersService, SheetCheckService],
  exports: [CharacterSheetsService, SheetOrdersService],
})
export class CharacterSheetsModule {}
