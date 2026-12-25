import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { EncounterNote, EncounterNoteSchema, LairPlan, LairPlanSchema } from '../campaigns/campaign.schema';
import { HydratedDocument } from 'mongoose';

export const PARTICIPANT_KINDS = ['character', 'creature', 'manual', 'lair'] as const;
/**
 * `character`: un personaje con ficha; su vida es la de la ficha y aquí no se toca.
 * `creature`: del bestiario; vive en el encuentro.
 * `lair`: la guarida; ni vida, ni CA, ni tirada: actúa en su iniciativa fija.
 * `manual`: un nombre y una iniciativa (papel, alguien sin conectar); vive en el encuentro, si la tiene.
 */
export type ParticipantKind = (typeof PARTICIPANT_KINDS)[number];

export const INITIATIVE_METHODS = ['rolled', 'typed', 'auto'] as const;
/** `rolled`: tirada en la app. `typed`: escrita a mano. `auto`: la tira el servidor (criaturas). */
export type InitiativeMethod = (typeof INITIATIVE_METHODS)[number];

export const ENCOUNTER_STATUSES = ['active', 'ended'] as const;
export type EncounterStatus = (typeof ENCOUNTER_STATUSES)[number];

@Schema({ _id: false })
export class Participant {
  @Prop({ required: true })
  id!: string;

  @Prop({ required: true, enum: PARTICIPANT_KINDS })
  kind!: ParticipantKind;

  @Prop({ required: true, trim: true })
  name!: string;

  @Prop({ type: Number, default: null })
  initiative!: number | null;

  /**
   * La que tendrá en la próxima ronda, si se le ha cambiado cuando moverlo ya le habría quitado o
   * repetido el turno. La de la guarida no se guarda: sale de `lair`.
   */
  @Prop({ type: Number })
  nextInitiative?: number | null;

  @Prop({ type: String, enum: [...INITIATIVE_METHODS, null], default: null })
  initiativeMethod!: InitiativeMethod | null;

  /** Para los empates. En personajes lo manda el cliente al dar la iniciativa (sale de su ficha). */
  @Prop({ default: 0 })
  dexMod!: number;

  /** El jugador de la partida del que sale (personajes y manuales de la mesa). */
  @Prop()
  gamePlayerId?: string;

  @Prop()
  userId?: string;

  @Prop()
  characterId?: string;

  @Prop()
  sheetId?: string;

  @Prop()
  creatureId?: string;

  @Prop()
  imageUrl?: string;

  // Solo criaturas y manuales: los personajes leen esto de su ficha.
  @Prop({ type: Number, default: null })
  armorClass!: number | null;

  @Prop({ type: Number, default: null })
  hpCurrent!: number | null;

  @Prop({ type: Number, default: null })
  hpMax!: number | null;

  @Prop({ type: [String], default: [] })
  conditions!: string[];

  /** Solo la guarida: cuándo actúa (ver LairRule). Lo que hace está en `Encounter.lair`, que es del máster. */
  @Prop({ type: Object })
  lair?: { initiative: number; fromRound?: number | null; laterInitiative?: number | null };

  @Prop({ required: true })
  addedAt!: Date;
}
export const ParticipantSchema = SchemaFactory.createForClass(Participant);

/** Un tesoro del encuentro, y lo que queda de él por dar. Las monedas de oro son un tesoro más. */
@Schema({ _id: false })
export class EncounterTreasure {
  @Prop({ required: true })
  id!: string;

  @Prop({ required: true, enum: ['item', 'gold'] })
  kind!: 'item' | 'gold';

  @Prop({ required: true })
  name!: string;

  /** Ausente = no está en el compendio: se da como objeto suelto. */
  @Prop()
  itemSlug?: string;

  @Prop({ required: true })
  quantity!: number;

  @Prop({ required: true })
  left!: number;

  @Prop({ default: '' })
  notes!: string;

  @Prop({ type: [Object], default: [] })
  given!: { name: string; quantity: number; at: Date }[];
}
export const EncounterTreasureSchema = SchemaFactory.createForClass(EncounterTreasure);

/** Alguien que ya no está en la lista. Si cayó antes de que lo quitaran, cuenta para la experiencia. */
export interface GoneCreature {
  id: string;
  name: string;
  creatureId?: string;
  down: boolean;
}

/** Un combate dentro de una partida del día. */
@Schema({ collection: 'encounters', timestamps: true, optimisticConcurrency: true })
export class Encounter {
  @Prop({ required: true, index: true })
  gameDayId!: string;

  @Prop({ required: true, index: true })
  campaignId!: string;

  @Prop({ default: '', trim: true })
  title!: string;

  /** El bloque de la aventura del que sale. Ausente = improvisado en la partida. */
  @Prop({ index: true })
  blockId?: string;

  @Prop()
  adventureTitle?: string;

  @Prop()
  campaignTitle?: string;

  /**
   * Lo del máster: la guarida por dentro, sus notas y los tesoros. `select: false` para que no
   * salga NUNCA en lo que se reparte a la mesa: hay que pedirlo aposta (EncountersService.master).
   */
  @Prop({ type: LairPlanSchema, default: null, select: false })
  lair?: LairPlan | null;

  @Prop({ type: [EncounterNoteSchema], default: [], select: false })
  notes?: EncounterNote[];

  @Prop({ type: [EncounterTreasureSchema], default: [], select: false })
  treasures?: EncounterTreasure[];

  @Prop({ required: true, enum: ENCOUNTER_STATUSES, default: 'active' })
  status!: EncounterStatus;

  @Prop({ type: [ParticipantSchema], default: [] })
  participants!: Participant[];

  /** Las criaturas que el máster ha ido quitando. A la mesa no le llega (ver table-view). */
  @Prop({ type: [Object], default: [] })
  gone?: GoneCreature[];

  /** El máster lo dio por terminado: los tesoros de su bloque no se vuelven a ofrecer nunca. */
  @Prop()
  treasuresClosed?: boolean;

  /**
   * El orden de turnos, con ids. Se mantiene al insertar (iniciativa, luego Destreza) y el
   * máster puede reescribirlo arrastrando: lo que hay aquí manda.
   */
  @Prop({ type: [String], default: [] })
  order!: string[];

  /** 0 mientras se recogen iniciativas; 1 en adelante, en combate. */
  @Prop({ default: 0 })
  round!: number;

  /** A quién le toca, por id (no por índice: quitar a alguien no descoloca el turno). */
  @Prop({ type: String, default: null })
  currentId!: string | null;

  /**
   * A quién se le ha pasado ya el turno en esta ronda (ver TurnState.played). Es de la ronda, no
   * del orden: se vacía al empezar cada una y al reiniciar. Ausente en los encuentros de antes de
   * que existiera: se deduce del orden (`default: undefined`, que si no Mongoose pone `[]`).
   */
  @Prop({ type: [String], default: undefined })
  playedIds?: string[];

  @Prop({ default: '', trim: true })
  summary!: string;

  @Prop({ required: true })
  startedAt!: Date;

  /** Cuándo empezó la ronda 1: de aquí sale el reloj. */
  @Prop()
  combatStartedAt?: Date;

  @Prop()
  endedAt?: Date;
}
export type EncounterDocument = HydratedDocument<Encounter>;
export const EncounterSchema = SchemaFactory.createForClass(Encounter);
