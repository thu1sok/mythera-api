import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { NarrativeArcsController } from './narrative-arcs.controller';
import { NarrativeArcsService } from './narrative-arcs.service';
import { NarrativeArc, NarrativeArcSchema } from '../schema/narrative-arcs/narrative-arc.schema';
import { Place, PlaceSchema } from '../schema/places/places.schema';
import { DurmientePlace, DurmientePlaceSchema } from '../schema/places/durmiente-places.schema';
import { Region, RegionSchema } from '../schema/regions/regions.schema';
import { DurmienteRegion, DurmienteRegionSchema } from '../schema/regions/durmiente-regions.schema';
import { SharedModule } from '../shared/shared.module';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: NarrativeArc.name, schema: NarrativeArcSchema },
      { name: Place.name, schema: PlaceSchema },
      { name: DurmientePlace.name, schema: DurmientePlaceSchema },
      { name: Region.name, schema: RegionSchema },
      { name: DurmienteRegion.name, schema: DurmienteRegionSchema },
    ]),
    SharedModule,
  ],
  controllers: [NarrativeArcsController],
  providers: [NarrativeArcsService],
})
export class NarrativeArcsModule {}
