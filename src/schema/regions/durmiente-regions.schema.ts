import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document } from 'mongoose';
import { PlaceDetailsSchema, PlaceDetails } from '../places/places.schema';
import { RegionPointSchema, RegionPoint } from './regions.schema';
import { WorldEvent, WorldEventSchema } from '../../shared/schemas/world-event.schema';

export type DurmienteRegionDocument = DurmienteRegion & Document;
export type DurmienteRegionKind = 'region' | 'march';

@Schema({ collection: 'durmiente_regions', timestamps: true })
export class DurmienteRegion {
  @Prop({ required: true })
  name: string;

  @Prop({ required: false, default: '' })
  description?: string;

  @Prop({ required: false })
  imageUrl?: string;

  @Prop({ required: false, enum: ['region', 'march'], default: 'region' })
  kind?: DurmienteRegionKind;

  @Prop({ required: false, default: null })
  parentRegionId?: string | null;

  @Prop({ required: false, default: '' })
  emblemUrl?: string;

  @Prop({ required: true, default: '#7c3aed' })
  color: string;

  @Prop({ required: false, default: 0.35 })
  fillOpacity?: number;

  @Prop({ type: [RegionPointSchema], required: true, default: [] })
  points: RegionPoint[];

  @Prop({ type: [[RegionPointSchema]], required: false, default: undefined })
  polygons?: RegionPoint[][];

  @Prop({ required: false, default: false })
  isPrivate?: boolean;

  @Prop({ required: false, default: null, index: true })
  ownerUserId?: string | null;

  @Prop({ type: Object, required: false, default: () => ({}) })
  dmNotesByUser?: Record<string, string>;

  @Prop({ type: [WorldEventSchema], required: false, default: () => [] })
  worldEvents?: WorldEvent[];

  @Prop({ type: PlaceDetailsSchema, required: false, default: () => ({}) })
  details?: PlaceDetails;
}

export const DurmienteRegionSchema = SchemaFactory.createForClass(DurmienteRegion);
