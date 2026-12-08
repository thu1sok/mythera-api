import {
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { randomUUID } from 'crypto';
import {
  AdventureHexCell,
  Campaign,
  CampaignAdventure,
  CampaignDocument,
  CampaignTravelClock,
  DAY_PHASES,
  HexEvent,
  ROAD_TRAVEL_TYPES,
  SideAdventure,
  SideAdventureHexCell,
  TRANSPORT_MODES,
} from '../schema/campaigns/campaign.schema';
import {
  AdventureHexCellDto,
  CampaignAdventureDto,
  CampaignTravelClockDto,
  CreateCampaignDto,
  HexEventDto,
  SideAdventureDto,
  SideAdventureHexCellDto,
  UpdateCampaignDto,
} from './dto/campaign.dto';

@Injectable()
export class CampaignsService {
  constructor(
    @InjectModel(Campaign.name)
    private readonly campaignModel: Model<CampaignDocument>,
  ) {}

  private requireOwnerId(userId?: string): string {
    const clean = userId ? String(userId).trim() : '';
    if (!clean) {
      throw new UnauthorizedException('Authenticated user is required');
    }
    return clean;
  }

  private normalizeEvents(events?: HexEventDto[]): HexEvent[] {
    if (!Array.isArray(events)) return [];
    return events
      .filter((e) => e && typeof e.title === 'string' && e.title.trim().length > 0)
      .map((e) => ({
        id: e.id && String(e.id).trim() ? String(e.id).trim() : randomUUID(),
        type: e.type,
        title: e.title.trim(),
        descriptionHtml: typeof e.descriptionHtml === 'string' ? e.descriptionHtml : '',
        completed: Boolean(e.completed),
        creatures: Array.isArray(e.creatures)
          ? e.creatures
              .filter((c) => c && typeof c.creatureId === 'string' && c.creatureId.trim().length > 0)
              .map((c) => ({
                creatureId: String(c.creatureId).trim(),
                quantity: Math.max(1, Math.trunc(Number(c.quantity) || 1)),
                notes: typeof c.notes === 'string' ? c.notes.trim() : '',
              }))
          : [],
        treasureItems: Array.isArray(e.treasureItems)
          ? e.treasureItems
              .filter((it) => it && typeof it.itemId === 'string' && it.itemId.trim().length > 0)
              .map((it) => ({
                itemId: String(it.itemId).trim(),
                itemSlug: typeof it.itemSlug === 'string' ? it.itemSlug.trim() : '',
                quantity: Math.max(1, Math.trunc(Number(it.quantity) || 1)),
                notes: typeof it.notes === 'string' ? it.notes.trim() : '',
              }))
          : [],
      }));
  }

  private normalizeSideHexes(hexes?: SideAdventureHexCellDto[]): SideAdventureHexCell[] {
    if (!Array.isArray(hexes)) return [];
    const seen = new Set<string>();
    const result: SideAdventureHexCell[] = [];
    for (const hex of hexes) {
      if (!hex || !Number.isFinite(Number(hex.col)) || !Number.isFinite(Number(hex.row))) {
        continue;
      }
      const col = Math.trunc(Number(hex.col));
      const row = Math.trunc(Number(hex.row));
      const key = `${col},${row}`;
      if (seen.has(key)) continue;
      seen.add(key);
      result.push({
        id: hex.id && String(hex.id).trim() ? String(hex.id).trim() : `hex_${col}_${row}`,
        col,
        row,
        label: typeof hex.label === 'string' ? hex.label.trim() : '',
        events: this.normalizeEvents(hex.events),
      });
    }
    return result;
  }

  private normalizeSideAdventures(list?: SideAdventureDto[]): SideAdventure[] {
    if (!Array.isArray(list)) return [];
    return list
      .filter((sa) => sa && typeof sa.title === 'string' && sa.title.trim().length > 0)
      .map((sa) => ({
        id: sa.id && String(sa.id).trim() ? String(sa.id).trim() : randomUUID(),
        title: sa.title.trim(),
        descriptionHtml: typeof sa.descriptionHtml === 'string' ? sa.descriptionHtml : '',
        hexes: this.normalizeSideHexes(sa.hexes),
      }));
  }

  private normalizeAdventureHexes(hexes?: AdventureHexCellDto[]): AdventureHexCell[] {
    if (!Array.isArray(hexes)) return [];
    const seen = new Set<string>();
    const result: AdventureHexCell[] = [];
    for (const hex of hexes) {
      if (!hex || !Number.isFinite(Number(hex.col)) || !Number.isFinite(Number(hex.row))) {
        continue;
      }
      const col = Math.trunc(Number(hex.col));
      const row = Math.trunc(Number(hex.row));
      const key = `${col},${row}`;
      if (seen.has(key)) continue;
      seen.add(key);
      result.push({
        id: hex.id && String(hex.id).trim() ? String(hex.id).trim() : `hex_${col}_${row}`,
        col,
        row,
        label: typeof hex.label === 'string' ? hex.label.trim() : '',
        events: this.normalizeEvents(hex.events),
        sideAdventures: this.normalizeSideAdventures(hex.sideAdventures),
      });
    }
    return result;
  }

  private getCycleOffsetHours(hourOfDay: number): number {
    const h = ((hourOfDay % 24) + 24) % 24;
    return Math.round(((((h - 8) % 24) + 24) % 24) * 100) / 100;
  }

  private resolvePhaseFromHour(hourOfDay: number): CampaignTravelClock['phase'] {
    const offset = this.getCycleOffsetHours(hourOfDay);
    if (offset < 6) return 'morning';
    if (offset < 12) return 'afternoon';
    if (offset < 18) return 'dusk';
    return 'night';
  }

  private getPhaseStartHour(phase: CampaignTravelClock['phase']): number {
    switch (phase) {
      case 'morning':
        return 8;
      case 'afternoon':
        return 14;
      case 'dusk':
        return 20;
      case 'night':
        return 2;
      default:
        return 8;
    }
  }

  private normalizeTravelClock(raw?: CampaignTravelClockDto | null): CampaignTravelClock {
    const day = Math.max(1, Math.trunc(Number(raw?.day ?? 1) || 1));
    const rawPhase: CampaignTravelClock['phase'] =
      raw?.phase && (DAY_PHASES as readonly string[]).includes(raw.phase)
        ? raw.phase
        : 'morning';
    const hasExplicitHour =
      raw?.hourOfDay !== undefined &&
      raw?.hourOfDay !== null &&
      Number.isFinite(Number(raw.hourOfDay));
    const hourOfDay = hasExplicitHour
      ? Math.round((((Number(raw.hourOfDay) % 24) + 24) % 24) * 100) / 100
      : this.getPhaseStartHour(rawPhase);
    const phase = this.resolvePhaseFromHour(hourOfDay);

    const transport =
      raw?.transport && (TRANSPORT_MODES as readonly string[]).includes(raw.transport)
        ? raw.transport
        : 'foot';
    const roadType =
      raw?.roadType && (ROAD_TRAVEL_TYPES as readonly string[]).includes(raw.roadType)
        ? raw.roadType
        : 'offroad';
    const phaseProgress = Math.round((this.getCycleOffsetHours(hourOfDay) % 6) * 100) / 100;
    const phaseShortRests = Math.max(0, Math.trunc(Number(raw?.phaseShortRests ?? 0) || 0));
    const totalDaysCounted = Math.max(0, Math.trunc(Number(raw?.totalDaysCounted ?? 0) || 0));
    const hasExplicitTotalHours =
      raw?.totalHoursElapsed !== undefined &&
      raw?.totalHoursElapsed !== null &&
      Number.isFinite(Number(raw.totalHoursElapsed));
    const totalHoursElapsed = hasExplicitTotalHours
      ? Math.max(0, Math.round(Number(raw.totalHoursElapsed) * 100) / 100)
      : Math.max(0, Math.trunc(Number(raw?.totalPhasesElapsed ?? 0) || 0) * 6);
    const totalPhasesElapsed = Math.floor(totalHoursElapsed / 6);
    const totalHexesTraveled = Math.max(
      0,
      Math.trunc(Number(raw?.totalHexesTraveled ?? 0) || 0),
    );
    const shortRestsCount = Math.max(0, Math.trunc(Number(raw?.shortRestsCount ?? 0) || 0));
    const longRestsCount = Math.max(0, Math.trunc(Number(raw?.longRestsCount ?? 0) || 0));

    const rawFoot = Math.max(1, Math.trunc(Number(raw?.speedConfig?.foot ?? 2) || 2));
    const rawHorse = Math.max(1, Math.trunc(Number(raw?.speedConfig?.horse ?? 3) || 3));
    const rawCart = Math.max(1, Math.trunc(Number(raw?.speedConfig?.cart ?? 2) || 2));
    const speedConfig =
      rawFoot === 1 && rawHorse === 2 && rawCart === 1
        ? { foot: 2, horse: 3, cart: 2 }
        : { foot: rawFoot, horse: rawHorse, cart: rawCart };

    let partyPosition: CampaignTravelClock['partyPosition'] = null;
    if (
      raw?.partyPosition &&
      Number.isFinite(Number(raw.partyPosition.col)) &&
      Number.isFinite(Number(raw.partyPosition.row))
    ) {
      partyPosition = {
        col: Math.trunc(Number(raw.partyPosition.col)),
        row: Math.trunc(Number(raw.partyPosition.row)),
        adventureId:
          typeof raw.partyPosition.adventureId === 'string'
            ? raw.partyPosition.adventureId.trim()
            : '',
        hexId:
          typeof raw.partyPosition.hexId === 'string' ? raw.partyPosition.hexId.trim() : '',
      };
    }

    return {
      day,
      hourOfDay,
      phase,
      transport,
      roadType,
      phaseProgress,
      phaseShortRests,
      totalDaysCounted,
      totalHoursElapsed,
      totalPhasesElapsed,
      totalHexesTraveled,
      shortRestsCount,
      longRestsCount,
      speedConfig,
      partyPosition,
    };
  }

  private normalizeAdventures(adventures?: CampaignAdventureDto[]): CampaignAdventure[] {
    if (!Array.isArray(adventures)) return [];
    return adventures
      .filter((adv) => adv && typeof adv.title === 'string' && adv.title.trim().length > 0)
      .map((adv) => ({
        id: adv.id && String(adv.id).trim() ? String(adv.id).trim() : randomUUID(),
        title: adv.title.trim(),
        descriptionHtml: typeof adv.descriptionHtml === 'string' ? adv.descriptionHtml : '',
        hexes: this.normalizeAdventureHexes(adv.hexes),
      }));
  }

  async findAllForUser(userId?: string): Promise<any[]> {
    const ownerUserId = this.requireOwnerId(userId);
    return this.campaignModel
      .find({ ownerUserId })
      .sort({ updatedAt: -1 })
      .lean()
      .exec();
  }

  async findOneForUser(id: string, userId?: string): Promise<any> {
    const ownerUserId = this.requireOwnerId(userId);
    if (!Types.ObjectId.isValid(id)) {
      throw new NotFoundException('Campaign not found');
    }
    const campaign = await this.campaignModel
      .findOne({ _id: id, ownerUserId })
      .lean()
      .exec();
    if (!campaign) {
      throw new NotFoundException('Campaign not found');
    }
    return campaign;
  }

  async createForUser(dto: CreateCampaignDto, userId?: string): Promise<any> {
    const ownerUserId = this.requireOwnerId(userId);
    const created = new this.campaignModel({
      ownerUserId,
      title: dto.title.trim(),
      descriptionHtml: typeof dto.descriptionHtml === 'string' ? dto.descriptionHtml : '',
      status: dto.status ?? 'active',
      adventures: this.normalizeAdventures(dto.adventures),
      travelClock: this.normalizeTravelClock(dto.travelClock),
    });
    const saved = await created.save();
    return typeof saved.toObject === 'function' ? saved.toObject() : saved;
  }

  async updateForUser(id: string, dto: UpdateCampaignDto, userId?: string): Promise<any> {
    const ownerUserId = this.requireOwnerId(userId);
    if (!Types.ObjectId.isValid(id)) {
      throw new NotFoundException('Campaign not found');
    }

    const setFields: Record<string, any> = {};
    if (dto.title !== undefined) {
      setFields.title = dto.title.trim();
    }
    if (dto.descriptionHtml !== undefined) {
      setFields.descriptionHtml = dto.descriptionHtml;
    }
    if (dto.status !== undefined) {
      setFields.status = dto.status;
    }
    if (dto.adventures !== undefined) {
      setFields.adventures = this.normalizeAdventures(dto.adventures);
    }
    if (dto.travelClock !== undefined) {
      setFields.travelClock = this.normalizeTravelClock(dto.travelClock);
    }

    const updated = await this.campaignModel
      .findOneAndUpdate(
        { _id: id, ownerUserId },
        Object.keys(setFields).length > 0 ? { $set: setFields } : {},
        { new: true },
      )
      .lean()
      .exec();

    if (!updated) {
      throw new NotFoundException('Campaign not found');
    }
    return updated;
  }

  async removeForUser(id: string, userId?: string): Promise<{ deleted: true }> {
    const ownerUserId = this.requireOwnerId(userId);
    if (!Types.ObjectId.isValid(id)) {
      throw new NotFoundException('Campaign not found');
    }
    const deleted = await this.campaignModel
      .findOneAndDelete({ _id: id, ownerUserId })
      .lean()
      .exec();
    if (!deleted) {
      throw new NotFoundException('Campaign not found');
    }
    return { deleted: true };
  }
}
