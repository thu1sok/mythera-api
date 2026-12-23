import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { Campaign, CampaignSchema } from '../schema/campaigns/campaign.schema';
import { Character, CharacterSchema } from '../schema/wiki/character.schema';
import { CharacterSheet, CharacterSheetSchema } from '../schema/wiki/character-sheet.schema';
import { GameDay, GameDaySchema } from '../schema/game-days/game-day.schema';
import { Encounter, EncounterSchema } from '../schema/game-days/encounter.schema';
import { GameChatMessage, GameChatMessageSchema, GameLogEntry, GameLogEntrySchema } from '../schema/game-days/game-log.schema';
import { CompendiumItem, CompendiumItemSchema } from '../schema/wiki/compendium/compendium-item.schema';
import { GameDaysController } from './game-days.controller';
import { GameDaysService } from './game-days.service';
import { EncountersService } from './encounters.service';
import { EncountersController } from './encounters.controller';
import { CharacterSheetsModule } from '../character-sheets/character-sheets.module';
import { CompendiumCreaturesModule } from '../compendium-creatures/compendium-creatures.module';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: GameDay.name, schema: GameDaySchema },
      { name: Encounter.name, schema: EncounterSchema },
      { name: GameLogEntry.name, schema: GameLogEntrySchema },
      { name: GameChatMessage.name, schema: GameChatMessageSchema },
      { name: Campaign.name, schema: CampaignSchema },
      { name: Character.name, schema: CharacterSchema },
      { name: CompendiumItem.name, schema: CompendiumItemSchema },
      { name: CharacterSheet.name, schema: CharacterSheetSchema },
    ]),
    CompendiumCreaturesModule,
    CharacterSheetsModule,
  ],
  controllers: [GameDaysController, EncountersController],
  providers: [GameDaysService, EncountersService],
  exports: [GameDaysService],
})
export class GameDaysModule {}
