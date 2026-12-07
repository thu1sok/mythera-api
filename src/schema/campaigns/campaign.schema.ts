import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document } from 'mongoose';

export type CampaignDocument = Campaign & Document;

export const HEX_EVENT_TYPES = [
  'encounter',
  'trap',
  'treasure',
  'npc_roleplay',
  'challenge',
  'rest_zone',
  'quick_note',
] as const;

export type HexEventType = (typeof HEX_EVENT_TYPES)[number];

export const CAMPAIGN_STATUSES = ['draft', 'active', 'completed'] as const;
export type CampaignStatus = (typeof CAMPAIGN_STATUSES)[number];

@Schema({ _id: false })
export class EncounterCreatureRef {
  @Prop({ required: true })
  creatureId: string;

  @Prop({ required: true, default: 1 })
  quantity: number;

  @Prop({ required: false, default: '' })
  notes?: string;
}

export const EncounterCreatureRefSchema =
  SchemaFactory.createForClass(EncounterCreatureRef);

@Schema({ _id: false })
export class HexEvent {
  @Prop({ required: true })
  id: string;

  @Prop({ required: true, enum: HEX_EVENT_TYPES })
  type: HexEventType;

  @Prop({ required: true })
  title: string;

  @Prop({ required: false, default: '' })
  descriptionHtml?: string;

  @Prop({ required: false, default: false })
  completed?: boolean;

  @Prop({ type: [EncounterCreatureRefSchema], required: false, default: () => [] })
  creatures?: EncounterCreatureRef[];
}

export const HexEventSchema = SchemaFactory.createForClass(HexEvent);

@Schema({ _id: false })
export class SideAdventureHexCell {
  @Prop({ required: true })
  id: string;

  @Prop({ required: true })
  col: number;

  @Prop({ required: true })
  row: number;

  @Prop({ required: false, default: '' })
  label?: string;

  @Prop({ type: [HexEventSchema], required: false, default: () => [] })
  events?: HexEvent[];
}

export const SideAdventureHexCellSchema =
  SchemaFactory.createForClass(SideAdventureHexCell);

@Schema({ _id: false })
export class SideAdventure {
  @Prop({ required: true })
  id: string;

  @Prop({ required: true })
  title: string;

  @Prop({ required: false, default: '' })
  descriptionHtml?: string;

  @Prop({ type: [SideAdventureHexCellSchema], required: false, default: () => [] })
  hexes?: SideAdventureHexCell[];
}

export const SideAdventureSchema = SchemaFactory.createForClass(SideAdventure);

@Schema({ _id: false })
export class AdventureHexCell {
  @Prop({ required: true })
  id: string;

  @Prop({ required: true })
  col: number;

  @Prop({ required: true })
  row: number;

  @Prop({ required: false, default: '' })
  label?: string;

  @Prop({ type: [HexEventSchema], required: false, default: () => [] })
  events?: HexEvent[];

  @Prop({ type: [SideAdventureSchema], required: false, default: () => [] })
  sideAdventures?: SideAdventure[];
}

export const AdventureHexCellSchema = SchemaFactory.createForClass(AdventureHexCell);

@Schema({ _id: false })
export class CampaignAdventure {
  @Prop({ required: true })
  id: string;

  @Prop({ required: true })
  title: string;

  @Prop({ required: false, default: '' })
  descriptionHtml?: string;

  @Prop({ type: [AdventureHexCellSchema], required: false, default: () => [] })
  hexes?: AdventureHexCell[];
}

export const CampaignAdventureSchema = SchemaFactory.createForClass(CampaignAdventure);

@Schema({ collection: 'campaigns', timestamps: true })
export class Campaign {
  @Prop({ required: true, index: true })
  ownerUserId: string;

  @Prop({ required: true })
  title: string;

  @Prop({ required: false, default: '' })
  descriptionHtml?: string;

  @Prop({ required: false, enum: CAMPAIGN_STATUSES, default: 'active' })
  status?: CampaignStatus;

  @Prop({ type: [CampaignAdventureSchema], required: false, default: () => [] })
  adventures?: CampaignAdventure[];
}

export const CampaignSchema = SchemaFactory.createForClass(Campaign);
