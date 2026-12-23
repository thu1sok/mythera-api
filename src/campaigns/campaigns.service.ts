import {
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { randomUUID } from 'crypto';
import { normalizeLair, normalizeLoose, normalizeNotes } from './encounter-plan';
import { PartyMovesService } from '../realtime/party-moves.service';
import {
  AdventureHexCell,
  Campaign,
  CampaignAdventure,
  CampaignDocument,
  CampaignTravelClock,
  DAY_PHASES,
  EVENT_BLOCK_TYPES,
  EventBlock,
  EventBlockGroup,
  HexEvent,
  HexSubEvent,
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
  EventBlockDto,
  EventBlockGroupDto,
  HexEventDto,
  HexSubEventDto,
  SideAdventureDto,
  SideAdventureHexCellDto,
  UpdateCampaignDto,
} from './dto/campaign.dto';

@Injectable()
export class CampaignsService {
  constructor(
    @InjectModel(Campaign.name)
    private readonly campaignModel: Model<CampaignDocument>,
    private readonly partyMoves: PartyMovesService,
  ) {}

  private requireOwnerId(userId?: string): string {
    const clean = userId ? String(userId).trim() : '';
    if (!clean) {
      throw new UnauthorizedException('Authenticated user is required');
    }
    return clean;
  }

  private normalizeSubEvents(subEvents?: HexSubEventDto[]): HexSubEvent[] {
    if (!Array.isArray(subEvents)) return [];
    return subEvents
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

  private normalizeEventBlocks(blocks?: EventBlockDto[]): EventBlock[] {
    if (!Array.isArray(blocks)) return [];
    return blocks
      .filter((b) => b && (EVENT_BLOCK_TYPES as readonly string[]).includes(b.type))
      .map((b) => ({
        id: b.id && String(b.id).trim() ? String(b.id).trim() : randomUUID(),
        parentId: typeof b.parentId === 'string' ? b.parentId.trim() : '',
        type: b.type,
        title: typeof b.title === 'string' ? b.title.trim() : '',
        descriptionHtml: typeof b.descriptionHtml === 'string' ? b.descriptionHtml : '',
        completed: Boolean(b.completed),
        creatures: Array.isArray(b.creatures)
          ? b.creatures
              .filter((c) => c && typeof c.creatureId === 'string' && c.creatureId.trim().length > 0)
              .map((c) => ({
                creatureId: String(c.creatureId).trim(),
                quantity: Math.max(1, Math.trunc(Number(c.quantity) || 1)),
                notes: typeof c.notes === 'string' ? c.notes.trim() : '',
              }))
          : [],
        goldAmount: Math.max(0, Math.trunc(Number(b.goldAmount) || 0)),
        treasureItems: Array.isArray(b.treasureItems)
          ? b.treasureItems
              .filter((it) => it && typeof it.itemId === 'string' && it.itemId.trim().length > 0)
              .map((it) => ({
                itemId: String(it.itemId).trim(),
                itemSlug: typeof it.itemSlug === 'string' ? it.itemSlug.trim() : '',
                quantity: Math.max(1, Math.trunc(Number(it.quantity) || 1)),
                notes: typeof it.notes === 'string' ? it.notes.trim() : '',
              }))
          : [],
        lair: b.type === 'encounter' ? normalizeLair(b.lair) : null,
        encounterNotes: normalizeNotes(b.encounterNotes),
        looseTreasures: normalizeLoose(b.looseTreasures),
        checkKind:
          b.checkKind === 'save' || b.checkKind === 'ability' ? b.checkKind : 'skill',
        checkTarget: typeof b.checkTarget === 'string' ? b.checkTarget.trim() : '',
        dc: Math.max(1, Math.min(40, Math.trunc(Number(b.dc) || 12))),
        successText: typeof b.successText === 'string' ? b.successText : '',
        failureText: typeof b.failureText === 'string' ? b.failureText : '',
        tempNpcs: Array.isArray(b.tempNpcs)
          ? b.tempNpcs
              .filter((n) => n && typeof n.name === 'string' && n.name.trim().length > 0)
              .map((n) => ({
                id: n.id && String(n.id).trim() ? String(n.id).trim() : randomUUID(),
                name: n.name.trim(),
                role: typeof n.role === 'string' ? n.role.trim() : '',
                notes: typeof n.notes === 'string' ? n.notes.trim() : '',
                imageUrl: typeof n.imageUrl === 'string' ? n.imageUrl.trim() : '',
                creatureId: typeof n.creatureId === 'string' ? n.creatureId.trim() : '',
              }))
          : [],
      }));
  }

  private normalizeEventBlockGroups(groups?: EventBlockGroupDto[]): EventBlockGroup[] {
    if (!Array.isArray(groups)) return [];
    return groups
      .filter((g) => g && typeof g === 'object')
      .map((g, idx) => ({
        id: g.id && String(g.id).trim() ? String(g.id).trim() : randomUUID(),
        title:
          typeof g.title === 'string' && g.title.trim().length > 0
            ? g.title.trim()
            : idx === 0
              ? 'Principal'
              : `Subgrupo ${idx + 1}`,
        blocks: this.normalizeEventBlocks(g.blocks),
      }));
  }

  private normalizeEvents(events?: HexEventDto[]): HexEvent[] {
    if (!Array.isArray(events)) return [];
    return events
      .filter((e) => e && typeof e.title === 'string' && e.title.trim().length > 0)
      .map((e) => ({
        id: e.id && String(e.id).trim() ? String(e.id).trim() : randomUUID(),
        type: e.type || 'event',
        title: e.title.trim(),
        summary: typeof e.summary === 'string' ? e.summary.trim() : '',
        descriptionHtml: typeof e.descriptionHtml === 'string' ? e.descriptionHtml : '',
        triggers: typeof e.triggers === 'string' ? e.triggers.trim() : '',
        outcomesHtml: typeof e.outcomesHtml === 'string' ? e.outcomesHtml : '',
        difficulty: typeof e.difficulty === 'string' ? e.difficulty.trim() : '',
        encounterType: typeof e.encounterType === 'string' ? e.encounterType.trim() : '',
        dmNotes: typeof e.dmNotes === 'string' ? e.dmNotes.trim() : '',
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
        subEvents: this.normalizeSubEvents(e.subEvents),
        blocks: this.normalizeEventBlocks(e.blocks),
        blockGroups: this.normalizeEventBlockGroups(e.blockGroups),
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
        descriptionHtml:
          typeof hex.descriptionHtml === 'string' ? hex.descriptionHtml : '',
        imageUrl: typeof hex.imageUrl === 'string' ? hex.imageUrl.trim() : '',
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
        completed: Boolean(sa.completed),
        hexes: this.normalizeSideHexes(sa.hexes),
        blocks: this.normalizeEventBlocks(sa.blocks),
        blockGroups: this.normalizeEventBlockGroups(sa.blockGroups),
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
        descriptionHtml:
          typeof hex.descriptionHtml === 'string' ? hex.descriptionHtml : '',
        imageUrl: typeof hex.imageUrl === 'string' ? hex.imageUrl.trim() : '',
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
      raw?.phase === 'morning' || raw?.phase === 'afternoon' || raw?.phase === 'night'
        ? raw.phase
        : raw?.phase === 'dusk'
          ? 'night'
          : 'morning';
    const hasExplicitPhase =
      raw?.phase !== undefined &&
      raw?.phase !== null &&
      (DAY_PHASES as readonly string[]).includes(raw.phase);
    const hasExplicitHour =
      raw?.hourOfDay !== undefined &&
      raw?.hourOfDay !== null &&
      Number.isFinite(Number(raw.hourOfDay));
    const phase: CampaignTravelClock['phase'] = hasExplicitPhase
      ? rawPhase
      : hasExplicitHour
        ? this.resolvePhaseFromHour(Number(raw.hourOfDay)) === 'dusk'
          ? 'night'
          : this.resolvePhaseFromHour(Number(raw.hourOfDay))
        : 'morning';
    const hourOfDay = this.getPhaseStartHour(phase);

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

  private normalizePlayerCharacterIds(ids?: string[]): string[] {
    if (!Array.isArray(ids)) return [];
    return Array.from(
      new Set(
        ids
          .map((id) => String(id || '').trim())
          .filter(Boolean),
      ),
    );
  }

  private normalizeAdventures(adventures?: CampaignAdventureDto[]): CampaignAdventure[] {
    if (!Array.isArray(adventures)) return [];
    return adventures
      .filter((adv) => adv && typeof adv.title === 'string' && adv.title.trim().length > 0)
      .map((adv) => ({
        id: adv.id && String(adv.id).trim() ? String(adv.id).trim() : randomUUID(),
        title: adv.title.trim(),
        descriptionHtml: typeof adv.descriptionHtml === 'string' ? adv.descriptionHtml : '',
        imageUrl: typeof adv.imageUrl === 'string' ? adv.imageUrl.trim() : '',
        hexes: this.normalizeAdventureHexes(adv.hexes),
      }));
  }

  async findPublicSummaries(): Promise<
    Array<{
      _id: any;
      title: string;
      descriptionHtml: string;
      imageUrl: string;
      status: string;
      updatedAt?: Date;
    }>
  > {
    const docs = await this.campaignModel
      .find(
        { status: { $ne: 'draft' } },
        { title: 1, descriptionHtml: 1, imageUrl: 1, status: 1, updatedAt: 1 },
      )
      .sort({ updatedAt: -1 })
      .lean()
      .exec();
    return docs.map((d: any) => ({
      _id: d._id,
      title: d.title,
      descriptionHtml: d.descriptionHtml || '',
      imageUrl: d.imageUrl || '',
      status: d.status || 'active',
      updatedAt: d.updatedAt,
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
      imageUrl: typeof dto.imageUrl === 'string' ? dto.imageUrl.trim() : '',
      status: dto.status ?? 'active',
      playerCharacterIds: this.normalizePlayerCharacterIds(dto.playerCharacterIds),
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
    if (dto.imageUrl !== undefined) {
      setFields.imageUrl = typeof dto.imageUrl === 'string' ? dto.imageUrl.trim() : '';
    }
    if (dto.status !== undefined) {
      setFields.status = dto.status;
    }
    if (dto.playerCharacterIds !== undefined) {
      setFields.playerCharacterIds = this.normalizePlayerCharacterIds(dto.playerCharacterIds);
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
    if (dto.travelClock !== undefined) this.partyMoves.notify(id);
    return updated;
  }

  async updateAdventureImageForUser(
    campaignId: string,
    adventureId: string,
    imageUrl: string,
    userId?: string,
  ): Promise<any> {
    const ownerUserId = this.requireOwnerId(userId);
    if (!Types.ObjectId.isValid(campaignId)) {
      throw new NotFoundException('Campaign not found');
    }
    const updated = await this.campaignModel
      .findOneAndUpdate(
        { _id: campaignId, ownerUserId, 'adventures.id': adventureId },
        { $set: { 'adventures.$.imageUrl': imageUrl } },
        { new: true },
      )
      .lean()
      .exec();
    if (!updated) {
      throw new NotFoundException('Campaign or adventure not found');
    }
    return updated;
  }

  async updateHexImageForUser(
    campaignId: string,
    adventureId: string,
    hexId: string,
    imageUrl: string,
    userId?: string,
  ): Promise<any> {
    const ownerUserId = this.requireOwnerId(userId);
    if (!Types.ObjectId.isValid(campaignId)) {
      throw new NotFoundException('Campaign not found');
    }
    const updated = await this.campaignModel
      .findOneAndUpdate(
        { _id: campaignId, ownerUserId },
        { $set: { 'adventures.$[adv].hexes.$[hex].imageUrl': imageUrl } },
        {
          new: true,
          arrayFilters: [{ 'adv.id': adventureId }, { 'hex.id': hexId }],
        },
      )
      .lean()
      .exec();
    if (!updated) {
      throw new NotFoundException('Campaign, adventure, or hex not found');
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
