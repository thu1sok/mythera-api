import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document } from 'mongoose';

export type DurmienteRoadDocument = DurmienteRoad & Document;
export type DurmienteRoadStyle = 'solid' | 'dashed' | 'dotted';

@Schema({ _id: false })
export class RoadPoint {
  @Prop({ required: true })
  x: number;

  @Prop({ required: true })
  y: number;
}

export const RoadPointSchema = SchemaFactory.createForClass(RoadPoint);

@Schema({ collection: 'durmiente_roads', timestamps: true })
export class DurmienteRoad {
  @Prop({ required: true })
  name: string;

  @Prop({ required: false, default: '' })
  description?: string;

  @Prop({ required: true, default: '#c29b61' })
  color: string;

  @Prop({ required: false, default: 3.5 })
  width?: number;

  @Prop({ required: false, enum: ['solid', 'dashed', 'dotted'], default: 'dashed' })
  style?: DurmienteRoadStyle;

  @Prop({ type: [RoadPointSchema], required: true, default: [] })
  points: RoadPoint[];
}

export const DurmienteRoadSchema = SchemaFactory.createForClass(DurmienteRoad);
