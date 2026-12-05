import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { User, UserDocument } from './schemas/user.schema';

export interface GoogleProfileInput {
  googleId: string;
  email: string;
  displayName?: string;
  avatarUrl?: string;
}

@Injectable()
export class UsersService {
  constructor(@InjectModel(User.name) private userModel: Model<UserDocument>) {}

  async findOne(username: string): Promise<User | null> {
    return this.userModel.findOne({ username }).lean().exec();
  }

  async findById(id: string): Promise<User | null> {
    if (!id) return null;
    try {
      return await this.userModel.findById(id).lean().exec();
    } catch {
      return null;
    }
  }

  async findByGoogleId(googleId: string): Promise<User | null> {
    if (!googleId) return null;
    return this.userModel.findOne({ googleId }).lean().exec();
  }

  async findByEmail(email: string): Promise<User | null> {
    if (!email) return null;
    const normalized = email.trim().toLowerCase();
    return this.userModel.findOne({ email: normalized }).lean().exec();
  }

  async createPendingGoogleUser(profile: GoogleProfileInput): Promise<User> {
    const normalizedEmail = profile.email.trim().toLowerCase();
    const baseUsername = this.deriveBaseUsername(normalizedEmail, profile.displayName);
    const username = await this.findAvailableUsername(baseUsername);

    try {
      const created = await this.userModel.create({
        username,
        email: normalizedEmail,
        googleId: profile.googleId,
        displayName: profile.displayName?.trim() || username,
        avatarUrl: profile.avatarUrl || undefined,
        authProvider: 'google',
        status: 'pending',
      });
      return created.toObject();
    } catch (error: any) {
      // Handle concurrent first-time clicks gracefully by re-reading the existing user
      if (error?.code === 11000) {
        const existing =
          (await this.findByGoogleId(profile.googleId)) ||
          (await this.findByEmail(normalizedEmail));
        if (existing) {
          return existing;
        }
      }
      throw error;
    }
  }

  async syncGoogleProfile(
    userId: string,
    profile: GoogleProfileInput,
    touchLastLogin: boolean = false,
  ): Promise<User | null> {
    const update: Record<string, any> = {
      googleId: profile.googleId,
      email: profile.email.trim().toLowerCase(),
    };
    if (profile.displayName) {
      update.displayName = profile.displayName.trim();
    }
    if (profile.avatarUrl) {
      update.avatarUrl = profile.avatarUrl;
    }
    if (touchLastLogin) {
      update.lastLoginAt = new Date();
    }

    return this.userModel
      .findByIdAndUpdate(userId, { $set: update }, { new: true })
      .lean()
      .exec();
  }

  async touchLastLogin(userId: string): Promise<void> {
    if (!userId) return;
    await this.userModel
      .findByIdAndUpdate(userId, { $set: { lastLoginAt: new Date() } })
      .exec();
  }

  private deriveBaseUsername(email: string, displayName?: string): string {
    const localPart = email.split('@')[0] || displayName || 'player';
    const sanitized = localPart
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9._-]+/g, '-')
      .replace(/^-+|-+$/g, '');
    return sanitized || 'player';
  }

  private async findAvailableUsername(base: string): Promise<string> {
    const exists = await this.userModel.exists({ username: base });
    if (!exists) {
      return base;
    }

    for (let suffix = 2; suffix <= 99; suffix++) {
      const candidate = `${base}-${suffix}`;
      if (!(await this.userModel.exists({ username: candidate }))) {
        return candidate;
      }
    }

    return `${base}-${Date.now().toString(36)}`;
  }
}
