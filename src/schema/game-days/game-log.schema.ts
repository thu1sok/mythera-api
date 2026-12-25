import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema } from 'mongoose';

export const GAME_LOG_TYPES = [
  'game-day-opened',
  'game-day-closed',
  'player-joined',
  'encounter-started',
  'combat-started',
  'encounter-ended',
  'participant-added',
  'participant-removed',
  'initiative-set',
  'order-changed',
  'round-started',
  'condition-added',
  'condition-removed',
  'damage',
  'healing',
  'encounter-restarted',
  'treasure-given',
  'treasures-closed',
  'xp-awarded',
  'player-unlinked',
  'note',
] as const;
export type GameLogType = (typeof GAME_LOG_TYPES)[number];

/**
 * El registro de lo que pasa. Se guarda todo, a medida que pasa; la vista lo agrupa.
 * De la iniciativa se guarda el número y cómo se dio, no los dados. Del daño y la curación que
 * salen de la calculadora de la sala, sí: qué se tiró y qué salió (`data.roll`).
 */
@Schema({ collection: 'game_log', timestamps: false })
export class GameLogEntry {
  @Prop({ required: true, index: true })
  gameDayId!: string;

  @Prop({ type: String, default: null, index: true })
  encounterId!: string | null;

  @Prop({ required: true, enum: GAME_LOG_TYPES })
  type!: GameLogType;

  @Prop()
  actorUserId?: string;

  @Prop()
  actorName?: string;

  @Prop()
  participantId?: string;

  @Prop()
  participantName?: string;

  /** Lo propio de cada tipo: cantidad de daño, estado, ronda, iniciativa y método… */
  @Prop({ type: MongooseSchema.Types.Mixed, default: {} })
  data!: Record<string, unknown>;

  /** Solo las notas del máster. */
  @Prop()
  text?: string;

  @Prop({ required: true, index: true })
  at!: Date;
}
export type GameLogEntryDocument = HydratedDocument<GameLogEntry>;
export const GameLogEntrySchema = SchemaFactory.createForClass(GameLogEntry);

/** El chat de la partida del día: texto, autor y hora. Ni editar, ni borrar. */
@Schema({ collection: 'game_chat', timestamps: false })
export class GameChatMessage {
  @Prop({ required: true, index: true })
  gameDayId!: string;

  @Prop({ required: true })
  userId!: string;

  @Prop({ required: true })
  authorName!: string;

  @Prop({ required: true, maxlength: 2000 })
  text!: string;

  @Prop({ required: true })
  at!: Date;
}
export type GameChatMessageDocument = HydratedDocument<GameChatMessage>;
export const GameChatMessageSchema = SchemaFactory.createForClass(GameChatMessage);
GameChatMessageSchema.index({ gameDayId: 1, at: -1 });
