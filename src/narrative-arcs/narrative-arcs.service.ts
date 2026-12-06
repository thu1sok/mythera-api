import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { NarrativeArc, NarrativeArcDocument } from '../schema/narrative-arcs/narrative-arc.schema';
import { Place, PlaceDocument } from '../schema/places/places.schema';
import {
  DurmientePlace,
  DurmientePlaceDocument,
} from '../schema/places/durmiente-places.schema';
import { Region, RegionDocument } from '../schema/regions/regions.schema';
import {
  DurmienteRegion,
  DurmienteRegionDocument,
} from '../schema/regions/durmiente-regions.schema';
import { canUserAccessDmItem } from '../shared/utils/dm-visibility.util';

export type RelatedPlaceSource =
  | 'durmiente-place'
  | 'durmiente-region'
  | 'place'
  | 'region';

export interface ResolvedRelatedPlace {
  _id: string;
  name: string;
  type?: string;
  kind?: 'region' | 'march';
  iconVariant?: string;
  color?: string;
  emblemUrl?: string;
  isPrivate?: boolean;
  source: RelatedPlaceSource;
}

@Injectable()
export class NarrativeArcsService {
  constructor(
    @InjectModel(NarrativeArc.name)
    private narrativeArcModel: Model<NarrativeArcDocument>,
    @InjectModel(DurmientePlace.name)
    private durmientePlaceModel: Model<DurmientePlaceDocument>,
    @InjectModel(DurmienteRegion.name)
    private durmienteRegionModel: Model<DurmienteRegionDocument>,
    @InjectModel(Place.name)
    private placeModel: Model<PlaceDocument>,
    @InjectModel(Region.name)
    private regionModel: Model<RegionDocument>,
  ) {}

  private extractRawId(entry: unknown): string | null {
    if (entry == null) return null;
    if (typeof entry === 'string') {
      const trimmed = entry.trim();
      return trimmed || null;
    }
    if (entry instanceof Types.ObjectId) {
      return entry.toString();
    }
    if (typeof entry === 'object') {
      const obj = entry as Record<string, unknown>;
      const nested = obj._id ?? obj.id;
      if (nested != null) {
        return this.extractRawId(nested);
      }
    }
    return null;
  }

  private sanitizeRelatedPlaceIds(raw: unknown): Types.ObjectId[] {
    let list = raw;
    if (typeof list === 'string') {
      try {
        list = JSON.parse(list);
      } catch {
        return [];
      }
    }
    if (!Array.isArray(list)) return [];

    const seen = new Set<string>();
    const result: Types.ObjectId[] = [];
    for (const entry of list) {
      const idStr = this.extractRawId(entry);
      if (!idStr || !Types.ObjectId.isValid(idStr) || seen.has(idStr)) {
        continue;
      }
      seen.add(idStr);
      result.push(new Types.ObjectId(idStr));
    }
    return result;
  }

  private async resolvePlacesMap(
    ids: string[],
    viewerUserId?: string,
  ): Promise<Map<string, ResolvedRelatedPlace>> {
    const uniqueValidIds = Array.from(
      new Set(ids.filter((id) => Types.ObjectId.isValid(id))),
    );
    const resolved = new Map<string, ResolvedRelatedPlace>();
    if (uniqueValidIds.length === 0) {
      return resolved;
    }

    const objectIds = uniqueValidIds.map((id) => new Types.ObjectId(id));

    const [durmientePlaces, durmienteRegions, legacyPlaces, legacyRegions] =
      await Promise.all([
        this.durmientePlaceModel
          .find(
            { _id: { $in: objectIds } },
            '_id name type iconVariant isPrivate ownerUserId',
          )
          .lean()
          .exec(),
        this.durmienteRegionModel
          .find(
            { _id: { $in: objectIds } },
            '_id name kind color emblemUrl isPrivate ownerUserId',
          )
          .lean()
          .exec(),
        this.placeModel
          .find(
            { _id: { $in: objectIds } },
            '_id name type isPrivate ownerUserId',
          )
          .lean()
          .exec(),
        this.regionModel
          .find(
            { _id: { $in: objectIds } },
            '_id name color isPrivate ownerUserId',
          )
          .lean()
          .exec(),
      ]);

    for (const doc of durmientePlaces as any[]) {
      if (!canUserAccessDmItem(doc, viewerUserId)) continue;
      const id = String(doc._id);
      resolved.set(id, {
        _id: id,
        name: doc.name,
        type: doc.type,
        iconVariant: doc.iconVariant,
        isPrivate: Boolean(doc.isPrivate),
        source: 'durmiente-place',
      });
    }

    for (const doc of durmienteRegions as any[]) {
      if (!canUserAccessDmItem(doc, viewerUserId)) continue;
      const id = String(doc._id);
      if (resolved.has(id)) continue;
      const kind = doc.kind === 'march' ? 'march' : 'region';
      resolved.set(id, {
        _id: id,
        name: doc.name,
        type: kind,
        kind,
        color: doc.color,
        emblemUrl: doc.emblemUrl,
        isPrivate: Boolean(doc.isPrivate),
        source: 'durmiente-region',
      });
    }

    for (const doc of legacyPlaces as any[]) {
      if (!canUserAccessDmItem(doc, viewerUserId)) continue;
      const id = String(doc._id);
      if (resolved.has(id)) continue;
      resolved.set(id, {
        _id: id,
        name: doc.name,
        type: doc.type,
        isPrivate: Boolean(doc.isPrivate),
        source: 'place',
      });
    }

    for (const doc of legacyRegions as any[]) {
      if (!canUserAccessDmItem(doc, viewerUserId)) continue;
      const id = String(doc._id);
      if (resolved.has(id)) continue;
      resolved.set(id, {
        _id: id,
        name: doc.name,
        type: 'region',
        color: doc.color,
        isPrivate: Boolean(doc.isPrivate),
        source: 'region',
      });
    }

    return resolved;
  }

  private mapResolvedList(
    rawList: unknown,
    placeMap: Map<string, ResolvedRelatedPlace>,
  ): ResolvedRelatedPlace[] {
    if (!Array.isArray(rawList)) return [];
    const seen = new Set<string>();
    const out: ResolvedRelatedPlace[] = [];
    for (const entry of rawList) {
      const id = this.extractRawId(entry);
      if (!id || seen.has(id)) continue;
      const match = placeMap.get(id);
      if (match) {
        seen.add(id);
        out.push(match);
      }
    }
    return out;
  }

  private async hydrateRelatedPlaces<T extends Record<string, any>>(
    arcs: T[],
    viewerUserId?: string,
  ): Promise<T[]> {
    const allIds: string[] = [];
    for (const arc of arcs) {
      for (const entry of arc?.relatedPlaces || []) {
        const id = this.extractRawId(entry);
        if (id) allIds.push(id);
      }
      for (const session of arc?.sessions || []) {
        for (const entry of session?.relatedPlaces || []) {
          const id = this.extractRawId(entry);
          if (id) allIds.push(id);
        }
      }
    }

    const placeMap = await this.resolvePlacesMap(allIds, viewerUserId);

    return arcs.map((arc) => ({
      ...arc,
      relatedPlaces: this.mapResolvedList(arc.relatedPlaces, placeMap),
      sessions: (arc.sessions || []).map((session: any) => ({
        ...session,
        relatedPlaces: this.mapResolvedList(session.relatedPlaces, placeMap),
      })),
    }));
  }

  async create(data: Partial<NarrativeArc>): Promise<NarrativeArc> {
    const payload: Record<string, any> = { ...data };
    if (payload.relatedPlaces !== undefined) {
      payload.relatedPlaces = this.sanitizeRelatedPlaceIds(payload.relatedPlaces);
    }
    const newArc = new this.narrativeArcModel(payload);
    return newArc.save();
  }

  async findAll(viewerUserId?: string): Promise<NarrativeArc[]> {
    const arcs = await this.narrativeArcModel
      .find()
      .populate('sessions.players.characterId', '_id characterName playerName imageUrl')
      .lean()
      .exec();
    return this.hydrateRelatedPlaces(arcs as any[], viewerUserId) as unknown as NarrativeArc[];
  }

  async findById(id: string, viewerUserId?: string): Promise<NarrativeArc> {
    const arc = await this.narrativeArcModel
      .findById(id)
      .populate('sessions.players.characterId', '_id characterName playerName imageUrl')
      .lean()
      .exec();
    if (!arc) {
      throw new NotFoundException('Narrative arc not found');
    }
    const [hydrated] = await this.hydrateRelatedPlaces([arc as any], viewerUserId);
    return hydrated as unknown as NarrativeArc;
  }

  async update(id: string, data: Partial<NarrativeArc>): Promise<NarrativeArc> {
    const payload: Record<string, any> = { ...data };
    if (payload.relatedPlaces !== undefined) {
      payload.relatedPlaces = this.sanitizeRelatedPlaceIds(payload.relatedPlaces);
    }
    const arc = await this.narrativeArcModel
      .findByIdAndUpdate(id, payload, { new: true })
      .exec();
    if (!arc) {
      throw new NotFoundException('Narrative arc not found');
    }
    return arc;
  }

  async delete(id: string): Promise<void> {
    const result = await this.narrativeArcModel.findByIdAndDelete(id).exec();
    if (!result) {
      throw new NotFoundException('Narrative arc not found');
    }
  }

  // Session methods
  async addSession(arcId: string, sessionData: any): Promise<any> {
    const payload = { ...sessionData };
    if (payload.relatedPlaces !== undefined) {
      payload.relatedPlaces = this.sanitizeRelatedPlaceIds(payload.relatedPlaces);
    }
    const arc = await this.narrativeArcModel.findByIdAndUpdate(
      arcId,
      { $push: { sessions: payload } },
      { new: true },
    );
    if (!arc) {
      throw new NotFoundException('Narrative arc not found');
    }
    const created = arc.sessions[arc.sessions.length - 1];
    return created;
  }

  async updateSession(
    arcId: string,
    sessionId: string,
    sessionData: any,
  ): Promise<any> {
    if (!Types.ObjectId.isValid(sessionId)) {
      throw new BadRequestException('Invalid session id');
    }

    const updateFields: Record<string, any> = {};
    if (sessionData.title !== undefined)
      updateFields['sessions.$.title'] = sessionData.title;
    if (sessionData.type !== undefined)
      updateFields['sessions.$.type'] = sessionData.type;
    if (sessionData.startLevel !== undefined)
      updateFields['sessions.$.startLevel'] = sessionData.startLevel;
    if (sessionData.players !== undefined)
      updateFields['sessions.$.players'] = sessionData.players;
    if (sessionData.contents !== undefined)
      updateFields['sessions.$.contents'] = sessionData.contents;
    if (sessionData.relatedPlaces !== undefined)
      updateFields['sessions.$.relatedPlaces'] = this.sanitizeRelatedPlaceIds(
        sessionData.relatedPlaces,
      );
    if (sessionData.imageUrl !== undefined)
      updateFields['sessions.$.imageUrl'] = sessionData.imageUrl;

    const arc = await this.narrativeArcModel.findOneAndUpdate(
      {
        _id: new Types.ObjectId(arcId),
        'sessions._id': new Types.ObjectId(sessionId),
      },
      { $set: updateFields },
      { new: true },
    );

    if (!arc) {
      throw new NotFoundException('Narrative arc or session not found');
    }

    const updated = arc.sessions.find(
      (s: any) => s._id.toString() === sessionId,
    );
    return updated;
  }

  async deleteSession(arcId: string, sessionId: string): Promise<void> {
    if (!Types.ObjectId.isValid(sessionId)) {
      throw new BadRequestException('Invalid session id');
    }

    const arc = await this.narrativeArcModel.findByIdAndUpdate(
      arcId,
      {
        $pull: {
          sessions: { _id: new Types.ObjectId(sessionId) },
        },
      },
      { new: true },
    );

    if (!arc) {
      throw new NotFoundException('Narrative arc not found');
    }
  }
}
