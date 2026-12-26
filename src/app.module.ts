import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { APP_GUARD } from '@nestjs/core';
import { PlacesModule } from './places/places.module';
import { NarrativeArcsModule } from './narrative-arcs/narrative-arcs.module';
import { TimelineModule } from './timeline/timeline.module';
import { GodsModule } from './gods/gods.module';
import { WoundTypesModule } from './wound-types/wound-types.module';
import { EternalsModule } from './eternals/eternals.module';
import { RacesModule } from './races/races.module';
import { SubracesModule } from './subraces/subraces.module';
import { CharactersModule } from './characters/characters.module';
import { NpcsModule } from './npcs/npcs.module';
import { FactionsModule } from './factions/factions.module';
import { RulesModule } from './rules/rules.module';
import { HistoricalEventsModule } from './historical-events/historical-events.module';
import { PlayersModule } from './players/players.module';
import { WikiHomeModule } from './wiki-home/wiki-home.module';
import { RegionsModule } from './regions/regions.module';
import { CompendiumModule } from './compendium/compendium.module';
import { DurmientePlacesModule } from './durmiente-places/durmiente-places.module';
import { DurmienteRegionsModule } from './durmiente-regions/durmiente-regions.module';
import { DurmienteRoadsModule } from './durmiente-roads/durmiente-roads.module';
import { CharacterSheetsModule } from './character-sheets/character-sheets.module';
import { CampaignsModule } from './campaigns/campaigns.module';
import { CompendiumCreaturesModule } from './compendium-creatures/compendium-creatures.module';
import * as dotenv from 'dotenv';
import { ConfigModule } from '@nestjs/config';

import { AuthModule } from './auth/auth.module';
import { UsersModule } from './users/users.module';
import { JwtAuthGuard } from './auth/jwt-auth.guard';
import { RealtimeModule } from './realtime/realtime.module';
import { SheetPermissionsModule } from './sheet-permissions/sheet-permissions.module';
import { GameDaysModule } from './game-days/game-days.module';

dotenv.config();

@Module({
  imports: [
    MongooseModule.forRoot(process.env.MONGODB_URI, {
      serverSelectionTimeoutMS: 10000,
      family: 4,
    }),
    ConfigModule.forRoot(),
    PlacesModule,
    NarrativeArcsModule,
    TimelineModule,
    GodsModule,
    WoundTypesModule,
    EternalsModule,
    RacesModule,
    SubracesModule,
    CharactersModule,
    NpcsModule,
    FactionsModule,
    RulesModule,
    HistoricalEventsModule,
    PlayersModule,
    AuthModule,
    UsersModule,
    RegionsModule,
    DurmientePlacesModule,
    DurmienteRegionsModule,
    DurmienteRoadsModule,
    WikiHomeModule,
    CompendiumModule,
    CharacterSheetsModule,
    CampaignsModule,
    CompendiumCreaturesModule,
    RealtimeModule,
    SheetPermissionsModule,
    GameDaysModule,
  ],
  exports: [],
  controllers: [],
  providers: [
    {
      provide: APP_GUARD,
      useClass: JwtAuthGuard,
    },
  ],
})
export class AppModule {}
