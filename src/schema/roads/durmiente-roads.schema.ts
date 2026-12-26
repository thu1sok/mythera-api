import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document } from 'mongoose';
import { WorldEvent, WorldEventSchema } from '../../shared/schemas/world-event.schema';

export type DurmienteRoadDocument = DurmienteRoad & Document;
export type DurmienteRoadStyle = 'solid' | 'dashed' | 'dotted';
export type DurmienteRoadKind = 'road' | 'river';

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

  @Prop({ required: false, enum: ['road', 'river'], default: 'road' })
  kind?: DurmienteRoadKind;

  @Prop({ required: false, default: null })
  parentRoadId?: string | null;

  @Prop({ required: false, default: null })
  parentNodeIndex?: number | null;

  @Prop({ required: false, default: '' })
  emblemUrl?: string;

  @Prop({ required: true, default: '#5c3d28' })
  color: string;

  @Prop({ required: false, default: 1.3 })
  width?: number;

  @Prop({ required: false, enum: ['solid', 'dashed', 'dotted'], default: 'dashed' })
  style?: DurmienteRoadStyle;

  @Prop({ type: [RoadPointSchema], required: true, default: [] })
  points: RoadPoint[];

  @Prop({ required: false, default: false })
  isPrivate?: boolean;

  @Prop({ required: false, default: null, index: true })
  ownerUserId?: string | null;

  @Prop({ type: Object, required: false, default: () => ({}) })
  dmNotesByUser?: Record<string, string>;

  @Prop({ type: [WorldEventSchema], required: false, default: () => [] })
  worldEvents?: WorldEvent[];
}

export const DurmienteRoadSchema = SchemaFactory.createForClass(DurmienteRoad);
