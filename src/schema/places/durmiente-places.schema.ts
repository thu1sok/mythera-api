import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document } from 'mongoose';
import { PlaceDetailsSchema, PlaceDetails } from './places.schema';
import { WorldEvent, WorldEventSchema } from '../../shared/schemas/world-event.schema';

export type DurmientePlaceDocument = DurmientePlace & Document;

@Schema({ _id: false })
export class TerrainStamp {
  @Prop({ required: true })
  x: number;

  @Prop({ required: true })
  y: number;

  @Prop({ required: true })
  variant: string;

  @Prop({ required: false, default: 1 })
  scale?: number;
}

export const TerrainStampSchema = SchemaFactory.createForClass(TerrainStamp);

@Schema({ collection: 'durmiente_places', timestamps: true })
export class DurmientePlace {
  @Prop()
  id: string;

  @Prop({ required: true })
  name: string;

  @Prop({ required: false, default: '' })
  description?: string;

  @Prop({ required: true })
  type: string;

  @Prop({ required: true })
  x: number;

  @Prop({ required: true })
  y: number;

  @Prop({ required: false })
  imageUrl?: string;

  @Prop({ required: false, default: '' })
  emblemUrl?: string;

  @Prop({ required: false })
  iconSize?: string;

  @Prop({ required: false })
  iconVariant?: string;

  @Prop({ type: [TerrainStampSchema], required: false, default: undefined })
  stamps?: TerrainStamp[];

  @Prop({ required: false, default: false })
  isPrivate?: boolean;

  @Prop({ required: false, default: null, index: true })
  ownerUserId?: string | null;

  @Prop({ type: Object, required: false, default: () => ({}) })
  dmNotesByUser?: Record<string, string>;

  @Prop({ type: [WorldEventSchema], required: false, default: () => [] })
  worldEvents?: WorldEvent[];

  @Prop({ type: PlaceDetailsSchema, default: () => ({}) })
  details?: PlaceDetails;
}

export const DurmientePlaceSchema = SchemaFactory.createForClass(DurmientePlace);
