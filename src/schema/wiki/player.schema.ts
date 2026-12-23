import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document } from 'mongoose';

export type PlayerDocument = Player & Document;

export interface PlayerUnlink {
    userId: string;
    userName: string;
    characterId: string;
    campaignId: string;
    byUserId: string;
    byName: string;
    at: Date;
}

@Schema()
export class Player {
    @Prop({ required: true })
    name: string;

    @Prop()
    imageUrl: string;

    @Prop()
    description: string;

    /**
     * La cuenta de este jugador (users._id). Ausente = todavía no ha entrado nunca, y todo
     * tiene que seguir funcionando sin ella. La pone él mismo al sentarse a la mesa
     * (SheetPermissionsService.reclamar); por las rutas de /players no se puede tocar.
     */
    @Prop()
    userId?: string;

    /** La campaña en la que se unió la cuenta: solo su máster puede deshacerlo. */
    @Prop()
    linkedInCampaignId?: string;

    /** Quién ha desvinculado a quién, y cuándo. Solo se añade. */
    @Prop({ type: [Object], default: undefined, select: false })
    unlinks?: PlayerUnlink[];
}

export const PlayerSchema = SchemaFactory.createForClass(Player);

// Una cuenta es, como mucho, un jugador. Parcial para que los que no tienen cuenta no choquen entre sí.
PlayerSchema.index({ userId: 1 }, { unique: true, partialFilterExpression: { userId: { $type: 'string' } } });
