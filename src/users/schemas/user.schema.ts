import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document } from 'mongoose';

export type AuthProvider = 'local' | 'google';
export type UserStatus = 'active' | 'pending' | 'rejected' | 'disabled';

export type UserDocument = User & Document;

@Schema({ timestamps: true })
export class User {
  _id?: any;

  @Prop({ required: true, unique: true, trim: true })
  username!: string;

  @Prop({ required: false })
  password?: string;

  @Prop({ required: false, unique: true, sparse: true, lowercase: true, trim: true })
  email?: string;

  @Prop({ required: false, unique: true, sparse: true })
  googleId?: string;

  @Prop({ required: false, trim: true })
  displayName?: string;

  @Prop({ required: false })
  avatarUrl?: string;

  @Prop({ required: false, default: 'local', enum: ['local', 'google'] })
  authProvider?: AuthProvider;

  @Prop({ required: false, default: 'active', enum: ['active', 'pending', 'rejected', 'disabled'] })
  status?: UserStatus;

  @Prop({ required: false })
  approvedAt?: Date;

  @Prop({ required: false })
  lastLoginAt?: Date;
}

export const UserSchema = SchemaFactory.createForClass(User);

/**
 * Resolves the effective account status while keeping legacy local MongoDB users
 * (created without `status` or `authProvider`) active and failing closed to
 * `pending` for any Google account missing an explicit status.
 */
export function getEffectiveUserStatus(
  user?: Pick<User, 'status' | 'authProvider'> | null,
): UserStatus {
  if (!user) {
    return 'disabled';
  }
  if (user.status) {
    return user.status;
  }
  return user.authProvider === 'google' ? 'pending' : 'active';
}
