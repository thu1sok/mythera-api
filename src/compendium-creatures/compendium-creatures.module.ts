import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import {
  CompendiumCreature,
  CompendiumCreatureSchema,
} from '../schema/wiki/compendium/compendium-creature.schema';
import {
  CompendiumCreatureFeature,
  CompendiumCreatureFeatureSchema,
} from '../schema/wiki/compendium/compendium-creature-feature.schema';
import { SharedModule } from '../shared/shared.module';
import { CompendiumCreaturesController } from './compendium-creatures.controller';
import { CompendiumCreaturesService } from './compendium-creatures.service';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: CompendiumCreature.name, schema: CompendiumCreatureSchema },
      { name: CompendiumCreatureFeature.name, schema: CompendiumCreatureFeatureSchema },
    ]),
    SharedModule,
  ],
  controllers: [CompendiumCreaturesController],
  providers: [CompendiumCreaturesService],
  exports: [CompendiumCreaturesService],
})
export class CompendiumCreaturesModule {}
