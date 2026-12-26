import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import {
  DurmienteRoad,
  DurmienteRoadSchema,
} from '../schema/roads/durmiente-roads.schema';
import { SharedModule } from '../shared/shared.module';
import { DurmienteRoadsController } from './durmiente-roads.controller';
import { DurmienteRoadsService } from './durmiente-roads.service';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: DurmienteRoad.name, schema: DurmienteRoadSchema },
    ]),
    SharedModule,
  ],
  controllers: [DurmienteRoadsController],
  providers: [DurmienteRoadsService],
  exports: [DurmienteRoadsService],
})
export class DurmienteRoadsModule {}
