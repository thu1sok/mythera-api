import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document } from 'mongoose';

export type CampaignDocument = Campaign & Document;

export const HEX_EVENT_TYPES = [
  'event',
  'encounter',
  'trap',
  'treasure',
  'npc_roleplay',
  'challenge',
  'rest_zone',
  'quick_note',
] as const;

export type HexEventType = (typeof HEX_EVENT_TYPES)[number];

export const HEX_SUB_EVENT_TYPES = [
  'encounter',
  'trap',
  'treasure',
  'npc_roleplay',
  'challenge',
  'rest_zone',
  'quick_note',
] as const;

export type HexSubEventType = (typeof HEX_SUB_EVENT_TYPES)[number];

export const EVENT_BLOCK_TYPES = [
  'encounter',
  'treasure',
  'challenge',
  'npc',
  'note',
  'narration',
] as const;

export type EventBlockType = (typeof EVENT_BLOCK_TYPES)[number];

export const CHALLENGE_CHECK_KINDS = ['skill', 'save', 'ability'] as const;
export type ChallengeCheckKind = (typeof CHALLENGE_CHECK_KINDS)[number];

export const CAMPAIGN_STATUSES = ['draft', 'active', 'completed'] as const;
export type CampaignStatus = (typeof CAMPAIGN_STATUSES)[number];

export const DAY_PHASES = ['morning', 'afternoon', 'dusk', 'night'] as const;
export type DayPhase = (typeof DAY_PHASES)[number];

export const TRANSPORT_MODES = ['foot', 'horse', 'cart'] as const;
export type TransportMode = (typeof TRANSPORT_MODES)[number];

export const ROAD_TRAVEL_TYPES = ['offroad', 'paved_road', 'road', 'trail'] as const;
export type RoadTravelType = (typeof ROAD_TRAVEL_TYPES)[number];

@Schema({ _id: false })
export class TransportSpeedConfig {
  @Prop({ required: false, default: 2 })
  foot: number;

  @Prop({ required: false, default: 3 })
  horse: number;

  @Prop({ required: false, default: 2 })
  cart: number;
}

export const TransportSpeedConfigSchema =
  SchemaFactory.createForClass(TransportSpeedConfig);

@Schema({ _id: false })
export class PartyMapPosition {
  @Prop({ required: true })
  col: number;

  @Prop({ required: true })
  row: number;

  @Prop({ required: false, default: '' })
  adventureId?: string;

  @Prop({ required: false, default: '' })
  hexId?: string;
}

export const PartyMapPositionSchema =
  SchemaFactory.createForClass(PartyMapPosition);

@Schema({ _id: false })
export class CampaignTravelClock {
  @Prop({ required: false, default: 1 })
  day: number;

  @Prop({ required: false, default: 8 })
  hourOfDay: number;

  @Prop({ required: false, enum: DAY_PHASES, default: 'morning' })
  phase: DayPhase;

  @Prop({ required: false, enum: TRANSPORT_MODES, default: 'foot' })
  transport: TransportMode;

  @Prop({ required: false, enum: ROAD_TRAVEL_TYPES, default: 'offroad' })
  roadType: RoadTravelType;

  @Prop({ required: false, default: 0 })
  phaseProgress: number;

  @Prop({ required: false, default: 0 })
  phaseShortRests: number;

  @Prop({ required: false, default: 0 })
  totalDaysCounted: number;

  @Prop({ required: false, default: 0 })
  totalHoursElapsed: number;

  @Prop({ required: false, default: 0 })
  totalPhasesElapsed: number;

  @Prop({ required: false, default: 0 })
  totalHexesTraveled: number;

  @Prop({ required: false, default: 0 })
  shortRestsCount: number;

  @Prop({ required: false, default: 0 })
  longRestsCount: number;

  @Prop({
    type: TransportSpeedConfigSchema,
    required: false,
    default: () => ({ foot: 2, horse: 3, cart: 2 }),
  })
  speedConfig: TransportSpeedConfig;

  @Prop({ type: PartyMapPositionSchema, required: false, default: null })
  partyPosition?: PartyMapPosition | null;
}

export const CampaignTravelClockSchema =
  SchemaFactory.createForClass(CampaignTravelClock);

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
export class TreasureItemRef {
  @Prop({ required: true })
  itemId: string;

  @Prop({ required: false, default: '' })
  itemSlug?: string;

  @Prop({ required: true, default: 1 })
  quantity: number;

  @Prop({ required: false, default: '' })
  notes?: string;
}

export const TreasureItemRefSchema =
  SchemaFactory.createForClass(TreasureItemRef);

@Schema({ _id: false })
export class HexSubEvent {
  @Prop({ required: true })
  id: string;

  @Prop({ required: true, enum: HEX_SUB_EVENT_TYPES })
  type: HexSubEventType;

  @Prop({ required: true })
  title: string;

  @Prop({ required: false, default: '' })
  descriptionHtml?: string;

  @Prop({ required: false, default: false })
  completed?: boolean;

  @Prop({ type: [EncounterCreatureRefSchema], required: false, default: () => [] })
  creatures?: EncounterCreatureRef[];

  @Prop({ type: [TreasureItemRefSchema], required: false, default: () => [] })
  treasureItems?: TreasureItemRef[];
}

export const HexSubEventSchema = SchemaFactory.createForClass(HexSubEvent);

@Schema({ _id: false })
export class TempNpcRef {
  @Prop({ required: true })
  id: string;

  @Prop({ required: true })
  name: string;

  @Prop({ required: false, default: '' })
  role?: string;

  @Prop({ required: false, default: '' })
  notes?: string;

  @Prop({ required: false, default: '' })
  imageUrl?: string;

  @Prop({ required: false, default: '' })
  creatureId?: string;
}

export const TempNpcRefSchema = SchemaFactory.createForClass(TempNpcRef);

/** Un efecto de guarida: el mismo patrón que el bloque de Desafío. */
@Schema({ _id: false })
export class LairEffect {
  @Prop({ required: true })
  id: string;

  @Prop({ required: false, default: '' })
  title?: string;

  @Prop({ required: false, default: '' })
  descriptionHtml?: string;

  @Prop({ required: false, enum: CHALLENGE_CHECK_KINDS, default: 'save' })
  checkKind?: ChallengeCheckKind;

  @Prop({ required: false, default: '' })
  checkTarget?: string;

  @Prop({ required: false, default: 12 })
  dc?: number;

  @Prop({ required: false, default: '' })
  successText?: string;

  @Prop({ required: false, default: '' })
  failureText?: string;
}
export const LairEffectSchema = SchemaFactory.createForClass(LairEffect);

/** La guarida de un encuentro: actúa «siempre en la 20» y, si se quiere, «a partir de la ronda 3, en la 15». */
@Schema({ _id: false })
export class LairPlan {
  @Prop({ required: false, default: '' })
  title: string;

  @Prop({ required: true, default: 20 })
  initiative: number;

  @Prop({ type: Number, required: false, default: null })
  fromRound?: number | null;

  @Prop({ type: Number, required: false, default: null })
  laterInitiative?: number | null;

  @Prop({ type: [LairEffectSchema], required: false, default: () => [] })
  blocks: LairEffect[];
}
export const LairPlanSchema = SchemaFactory.createForClass(LairPlan);

/** Un recordatorio del máster. */
@Schema({ _id: false })
export class EncounterNote {
  @Prop({ required: true })
  id: string;

  @Prop({ required: true })
  text: string;
}
export const EncounterNoteSchema = SchemaFactory.createForClass(EncounterNote);

/** Un tesoro que no está en el compendio: solo un nombre. */
@Schema({ _id: false })
export class LooseTreasure {
  @Prop({ required: true })
  id: string;

  @Prop({ required: true })
  name: string;

  @Prop({ required: true, default: 1 })
  quantity: number;

  @Prop({ required: false, default: '' })
  notes?: string;
}
export const LooseTreasureSchema = SchemaFactory.createForClass(LooseTreasure);

@Schema({ _id: false })
export class EventBlock {
  @Prop({ required: true })
  id: string;

  @Prop({ required: false, default: '' })
  parentId?: string;

  @Prop({ required: true, enum: EVENT_BLOCK_TYPES, default: 'note' })
  type: EventBlockType;

  @Prop({ required: false, default: '' })
  title?: string;

  @Prop({ required: false, default: '' })
  descriptionHtml?: string;

  @Prop({ required: false, default: false })
  completed?: boolean;

  // Encounter block
  @Prop({ type: [EncounterCreatureRefSchema], required: false, default: () => [] })
  creatures?: EncounterCreatureRef[];

  @Prop({ type: LairPlanSchema, required: false, default: null })
  lair?: LairPlan | null;

  @Prop({ type: [EncounterNoteSchema], required: false, default: () => [] })
  encounterNotes?: EncounterNote[];

  // Treasure block, y los tesoros de un encuentro
  @Prop({ required: false, default: 0 })
  goldAmount?: number;

  @Prop({ type: [TreasureItemRefSchema], required: false, default: () => [] })
  treasureItems?: TreasureItemRef[];

  @Prop({ type: [LooseTreasureSchema], required: false, default: () => [] })
  looseTreasures?: LooseTreasure[];

  // Challenge block
  @Prop({ required: false, enum: CHALLENGE_CHECK_KINDS, default: 'skill' })
  checkKind?: ChallengeCheckKind;

  @Prop({ required: false, default: '' })
  checkTarget?: string;

  @Prop({ required: false, default: 12 })
  dc?: number;

  @Prop({ required: false, default: '' })
  successText?: string;

  @Prop({ required: false, default: '' })
  failureText?: string;

  // NPC block (temporary scene NPCs; permanent NPCs use creatures[])
  @Prop({ type: [TempNpcRefSchema], required: false, default: () => [] })
  tempNpcs?: TempNpcRef[];
}

export const EventBlockSchema = SchemaFactory.createForClass(EventBlock);

@Schema({ _id: false })
export class EventBlockGroup {
  @Prop({ required: true })
  id: string;

  @Prop({ required: true, default: 'Principal' })
  title: string;

  @Prop({ type: [EventBlockSchema], required: false, default: () => [] })
  blocks?: EventBlock[];
}

export const EventBlockGroupSchema =
  SchemaFactory.createForClass(EventBlockGroup);

@Schema({ _id: false })
export class HexEvent {
  @Prop({ required: true })
  id: string;

  @Prop({ required: true, enum: HEX_EVENT_TYPES, default: 'event' })
  type: HexEventType;

  @Prop({ required: true })
  title: string;

  @Prop({ required: false, default: '' })
  summary?: string;

  @Prop({ required: false, default: '' })
  descriptionHtml?: string;

  @Prop({ required: false, default: '' })
  triggers?: string;

  @Prop({ required: false, default: '' })
  outcomesHtml?: string;

  @Prop({ required: false, default: '' })
  difficulty?: string;

  @Prop({ required: false, default: '' })
  encounterType?: string;

  @Prop({ required: false, default: '' })
  dmNotes?: string;

  @Prop({ required: false, default: false })
  completed?: boolean;

  @Prop({ type: [EncounterCreatureRefSchema], required: false, default: () => [] })
  creatures?: EncounterCreatureRef[];

  @Prop({ type: [TreasureItemRefSchema], required: false, default: () => [] })
  treasureItems?: TreasureItemRef[];

  @Prop({ type: [HexSubEventSchema], required: false, default: () => [] })
  subEvents?: HexSubEvent[];

  @Prop({ type: [EventBlockSchema], required: false, default: () => [] })
  blocks?: EventBlock[];

  @Prop({ type: [EventBlockGroupSchema], required: false, default: () => [] })
  blockGroups?: EventBlockGroup[];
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

  @Prop({ required: false, default: '' })
  descriptionHtml?: string;

  @Prop({ required: false, default: '' })
  imageUrl?: string;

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

  @Prop({ required: false, default: false })
  completed?: boolean;

  @Prop({ type: [SideAdventureHexCellSchema], required: false, default: () => [] })
  hexes?: SideAdventureHexCell[];

  @Prop({ type: [EventBlockSchema], required: false, default: () => [] })
  blocks?: EventBlock[];

  @Prop({ type: [EventBlockGroupSchema], required: false, default: () => [] })
  blockGroups?: EventBlockGroup[];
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

  @Prop({ required: false, default: '' })
  descriptionHtml?: string;

  @Prop({ required: false, default: '' })
  imageUrl?: string;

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

  @Prop({ required: false, default: '' })
  imageUrl?: string;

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

  @Prop({ required: false, default: '' })
  imageUrl?: string;

  @Prop({ required: false, enum: CAMPAIGN_STATUSES, default: 'active' })
  status?: CampaignStatus;

  @Prop({ type: [String], required: false, default: () => [] })
  playerCharacterIds?: string[];

  @Prop({ type: [CampaignAdventureSchema], required: false, default: () => [] })
  adventures?: CampaignAdventure[];

  @Prop({
    type: CampaignTravelClockSchema,
    required: false,
    default: () => ({
      day: 1,
      hourOfDay: 8,
      phase: 'morning',
      transport: 'foot',
      roadType: 'offroad',
      phaseProgress: 0,
      phaseShortRests: 0,
      totalDaysCounted: 0,
      totalHoursElapsed: 0,
      totalPhasesElapsed: 0,
      totalHexesTraveled: 0,
      shortRestsCount: 0,
      longRestsCount: 0,
      speedConfig: { foot: 2, horse: 3, cart: 2 },
      partyPosition: null,
    }),
  })
  travelClock?: CampaignTravelClock;
}

export const CampaignSchema = SchemaFactory.createForClass(Campaign);
