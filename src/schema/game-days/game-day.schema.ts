import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

export const GAME_DAY_STATUSES = ['open', 'closed'] as const;
export type GameDayStatus = (typeof GAME_DAY_STATUSES)[number];

export const GAME_PLAYER_KINDS = ['user', 'manual'] as const;
/** `user`: alguien con cuenta que se ha unido con un personaje. `manual`: un nombre que mete el máster. */
export type GamePlayerKind = (typeof GAME_PLAYER_KINDS)[number];

/** Quién está en la mesa esta tarde. Se une una vez; los encuentros lo leen de aquí. */
@Schema({ _id: false })
export class GamePlayer {
  @Prop({ required: true })
  id!: string;

  @Prop({ required: true, enum: GAME_PLAYER_KINDS })
  kind!: GamePlayerKind;

  /** Nombre que se ve: el del personaje, o el nombre suelto de un manual. */
  @Prop({ required: true, trim: true })
  name!: string;

  @Prop()
  userId?: string;

  /** Nombre del usuario que se ha unido (para el chat y la lista), no del personaje. */
  @Prop()
  userName?: string;

  @Prop()
  characterId?: string;

  @Prop()
  sheetId?: string;

  @Prop()
  imageUrl?: string;

  /** Solo los `user`: si tiene la partida abierta ahora. Un manual nunca está «conectado». */
  @Prop({ default: false })
  connected!: boolean;

  @Prop({ required: true })
  joinedAt!: Date;
}
export const GamePlayerSchema = SchemaFactory.createForClass(GamePlayer);

/** La partida del día: una tarde de juego dentro de una campaña. */
@Schema({ collection: 'game_days', timestamps: true, optimisticConcurrency: true })
export class GameDay {
  @Prop({ required: true, index: true })
  campaignId!: string;

  /** El máster es el dueño de la campaña; se copia al abrirla. */
  @Prop({ required: true, index: true })
  ownerUserId!: string;

  @Prop()
  ownerName?: string;

  /** Día de juego (YYYY-MM-DD), el de la tarde, no el del mundo. */
  @Prop({ required: true })
  date!: string;

  @Prop({ default: '', trim: true })
  title!: string;

  @Prop({ required: true, enum: GAME_DAY_STATUSES, default: 'open' })
  status!: GameDayStatus;

  @Prop({ type: [GamePlayerSchema], default: [] })
  players!: GamePlayer[];

  @Prop({ type: String, default: null })
  activeEncounterId!: string | null;

  @Prop({ required: true })
  openedAt!: Date;

  @Prop()
  closedAt?: Date;
}
export type GameDayDocument = HydratedDocument<GameDay>;
export const GameDaySchema = SchemaFactory.createForClass(GameDay);
GameDaySchema.index({ campaignId: 1, status: 1 });
