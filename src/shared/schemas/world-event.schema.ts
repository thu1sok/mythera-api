import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';

@Schema({ _id: false })
export class WorldEvent {
  @Prop({ required: true })
  id: string;

  @Prop({ required: true })
  title: string;

  @Prop({ required: false, default: '' })
  descriptionHtml?: string;

  @Prop({ required: false, default: '' })
  occurredAt?: string;

  @Prop({ required: false, default: null })
  campaignId?: string | null;

  @Prop({ required: false, default: '' })
  campaignTitle?: string;

  @Prop({ required: false })
  createdAt?: string;

  @Prop({ required: false })
  updatedAt?: string;
}

export const WorldEventSchema = SchemaFactory.createForClass(WorldEvent);
