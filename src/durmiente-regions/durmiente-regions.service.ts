import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import {
  DurmienteRegion,
  DurmienteRegionDocument,
} from '../schema/regions/durmiente-regions.schema';
import { CreateRegionDto } from '../regions/dto/create-region.dto';
import {
  attachViewerDmNotes,
  buildDmNotesUpdateOps,
  buildDmVisibilityFilter,
  buildInitialDmNotesMap,
  canUserAccessDmItem,
  parseBooleanFlag,
} from '../shared/utils/dm-visibility.util';
import {
  getDocumentPolygons,
  mergeDmNotesByUser,
  normalizeRegionPolygons,
} from './utils/region-polygons.util';
import { UpdateWorldImpactDto } from '../shared/dtos/update-world-impact.dto';
import { normalizeWorldEvents } from '../shared/utils/world-events.util';

@Injectable()
export class DurmienteRegionsService {
  constructor(
    @InjectModel(DurmienteRegion.name)
    private durmienteRegionModel: Model<DurmienteRegionDocument>,
  ) { }

  private _formatResponse(doc: any, viewerUserId?: string): any {
    const formatted = attachViewerDmNotes(doc, viewerUserId);
    if (!formatted) return formatted;
    const polygons = getDocumentPolygons(formatted);
    return {
      ...formatted,
      points: polygons[0] ?? [],
      polygons,
    };
  }

  async create(
    dto: CreateRegionDto,
    imageUrl?: string,
    uploadedEmblemUrl?: string,
    ownerUserId?: string,
  ): Promise<any> {
    const kind = dto.kind === 'march' ? 'march' : 'region';
    const emblemUrl = uploadedEmblemUrl !== undefined ? uploadedEmblemUrl : dto.emblemUrl || '';
    const normalizedParent =
      dto.parentRegionId && dto.parentRegionId !== 'null' ? dto.parentRegionId : null;
    const parentRegionId = kind === 'march' ? normalizedParent : null;
    const isPrivate = Boolean(parseBooleanFlag(dto.isPrivate) ?? false);
    const polygons = normalizeRegionPolygons((dto as any).polygons, dto.points);
    if (polygons.length === 0) {
      throw new BadRequestException('A region or march must have at least one polygon with 3+ points');
    }

    const { dmNotes, dmNotesByUser: _ignoredMap, ...rest } = dto as any;

    const region = new this.durmienteRegionModel({
      ...rest,
      kind,
      parentRegionId,
      emblemUrl,
      imageUrl,
      points: polygons[0],
      polygons,
      isPrivate,
      ownerUserId: isPrivate && ownerUserId ? String(ownerUserId) : null,
      dmNotesByUser: buildInitialDmNotesMap(dmNotes, ownerUserId),
    });
    const saved = await region.save();
    return this._formatResponse(saved, ownerUserId);
  }

  async findAll(viewerUserId?: string): Promise<any[]> {
    const docs = await this.durmienteRegionModel
      .find(buildDmVisibilityFilter(viewerUserId))
      .lean()
      .exec();
    return docs.map((doc) => this._formatResponse(doc, viewerUserId));
  }

  async findOne(id: string, viewerUserId?: string): Promise<any> {
    const region = await this.durmienteRegionModel.findById(id).lean().exec();
    if (!region || !canUserAccessDmItem(region, viewerUserId)) {
      throw new NotFoundException('Durmiente Region not found');
    }
    return this._formatResponse(region, viewerUserId);
  }

  async update(
    id: string,
    dto: Partial<CreateRegionDto>,
    imageUrl?: string,
    uploadedEmblemUrl?: string,
    viewerUserId?: string,
  ): Promise<any> {
    const existing = await this.durmienteRegionModel.findById(id).lean().exec();
    if (!existing || !canUserAccessDmItem(existing, viewerUserId)) {
      throw new NotFoundException('Durmiente Region not found');
    }

    const payload: any = { ...dto };
    const dmNotesInput = payload.dmNotes;
    delete payload.ownerUserId;
    delete payload.dmNotes;
    delete payload.dmNotesByUser;

    if (imageUrl !== undefined) payload.imageUrl = imageUrl;
    if (uploadedEmblemUrl !== undefined) {
      payload.emblemUrl = uploadedEmblemUrl;
    }
    if (payload.kind === 'region') {
      payload.parentRegionId = null;
    } else if (payload.parentRegionId === '' || payload.parentRegionId === 'null') {
      payload.parentRegionId = null;
    }

    if (payload.polygons !== undefined || payload.points !== undefined) {
      const polygons = normalizeRegionPolygons(payload.polygons, payload.points);
      if (polygons.length === 0) {
        throw new BadRequestException('A region or march must have at least one polygon with 3+ points');
      }
      payload.polygons = polygons;
      payload.points = polygons[0];
    }

    const parsedPrivate = parseBooleanFlag(payload.isPrivate);
    if (parsedPrivate !== undefined) {
      payload.isPrivate = parsedPrivate;
      if (parsedPrivate) {
        payload.ownerUserId = existing.ownerUserId || (viewerUserId ? String(viewerUserId) : null);
      }
    } else {
      delete payload.isPrivate;
    }

    const notesOps = buildDmNotesUpdateOps(dmNotesInput, viewerUserId);
    const updateQuery: Record<string, any> = {};
    const setFields = { ...payload, ...(notesOps.$set || {}) };
    if (Object.keys(setFields).length > 0) {
      updateQuery.$set = setFields;
    }
    if (notesOps.$unset) {
      updateQuery.$unset = notesOps.$unset;
    }

    const region =
      Object.keys(updateQuery).length > 0
        ? await this.durmienteRegionModel
            .findByIdAndUpdate(id, updateQuery, { new: true })
            .lean()
            .exec()
        : existing;
    if (!region) throw new NotFoundException('Durmiente Region not found');
    return this._formatResponse(region, viewerUserId);
  }

  async merge(
    targetId: string,
    sourceId: string,
    viewerUserId?: string,
  ): Promise<{ region: any; removedRegionId: string; reparentedMarchesCount: number }> {
    const cleanTargetId = String(targetId || '').trim();
    const cleanSourceId = String(sourceId || '').trim();
    if (!cleanTargetId || !cleanSourceId || cleanTargetId === cleanSourceId) {
      throw new BadRequestException('Target and source territories must be two different records');
    }

    const [target, source] = await Promise.all([
      this.durmienteRegionModel.findById(cleanTargetId).lean().exec(),
      this.durmienteRegionModel.findById(cleanSourceId).lean().exec(),
    ]);

    if (!target || !canUserAccessDmItem(target, viewerUserId)) {
      throw new NotFoundException('Target Durmiente Region not found');
    }
    if (!source || !canUserAccessDmItem(source, viewerUserId)) {
      throw new NotFoundException('Source Durmiente Region not found');
    }

    const targetKind = target.kind === 'march' ? 'march' : 'region';
    const sourceKind = source.kind === 'march' ? 'march' : 'region';
    if (targetKind !== sourceKind) {
      throw new BadRequestException('Cannot merge a Region with a March');
    }

    const mergedPolygons = [
      ...getDocumentPolygons(target),
      ...getDocumentPolygons(source),
    ];
    if (mergedPolygons.length === 0) {
      throw new BadRequestException('No valid polygons to merge');
    }

    const updateFields: Record<string, any> = {
      points: mergedPolygons[0],
      polygons: mergedPolygons,
      dmNotesByUser: mergeDmNotesByUser(target.dmNotesByUser, source.dmNotesByUser),
    };

    if (!target.emblemUrl && source.emblemUrl) {
      updateFields.emblemUrl = source.emblemUrl;
    }
    if (!target.imageUrl && source.imageUrl) {
      updateFields.imageUrl = source.imageUrl;
    }
    if (!target.description?.trim() && source.description?.trim()) {
      updateFields.description = source.description;
    }

    const updated = await this.durmienteRegionModel
      .findByIdAndUpdate(cleanTargetId, { $set: updateFields }, { new: true })
      .lean()
      .exec();
    if (!updated) {
      throw new NotFoundException('Target Durmiente Region not found');
    }

    let reparentedMarchesCount = 0;
    if (targetKind === 'region') {
      const reparentResult = await this.durmienteRegionModel
        .updateMany(
          { kind: 'march', parentRegionId: cleanSourceId },
          { $set: { parentRegionId: cleanTargetId } },
        )
        .exec();
      reparentedMarchesCount = reparentResult.modifiedCount ?? 0;
    }

    await this.durmienteRegionModel.findByIdAndDelete(cleanSourceId).exec();

    return {
      region: this._formatResponse(updated, viewerUserId),
      removedRegionId: cleanSourceId,
      reparentedMarchesCount,
    };
  }

  async updateDmNotes(id: string, dmNotes: string, viewerUserId?: string): Promise<any> {
    const existing = await this.durmienteRegionModel.findById(id).lean().exec();
    if (!existing || !canUserAccessDmItem(existing, viewerUserId)) {
      throw new NotFoundException('Durmiente Region not found');
    }
    const updateQuery = buildDmNotesUpdateOps(dmNotes, viewerUserId);
    if (Object.keys(updateQuery).length === 0) {
      return this._formatResponse(existing, viewerUserId);
    }
    const region = await this.durmienteRegionModel
      .findByIdAndUpdate(id, updateQuery, { new: true })
      .lean()
      .exec();
    if (!region) throw new NotFoundException('Durmiente Region not found');
    return this._formatResponse(region, viewerUserId);
  }

  async updateWorldImpact(
    id: string,
    dto: UpdateWorldImpactDto,
    viewerUserId?: string,
  ): Promise<any> {
    const existing = await this.durmienteRegionModel.findById(id).lean().exec();
    if (!existing || !canUserAccessDmItem(existing, viewerUserId)) {
      throw new NotFoundException('Durmiente Region not found');
    }
    const setFields: Record<string, any> = {};
    if (dto.description !== undefined) {
      setFields.description = dto.description;
    }
    if (dto.worldEvents !== undefined) {
      setFields.worldEvents = normalizeWorldEvents(dto.worldEvents);
    }
    if (Object.keys(setFields).length === 0) {
      return this._formatResponse(existing, viewerUserId);
    }
    const region = await this.durmienteRegionModel
      .findByIdAndUpdate(id, { $set: setFields }, { new: true })
      .lean()
      .exec();
    if (!region) throw new NotFoundException('Durmiente Region not found');
    return this._formatResponse(region, viewerUserId);
  }

  async publish(id: string, viewerUserId?: string): Promise<any> {
    const existing = await this.durmienteRegionModel.findById(id).lean().exec();
    if (!existing || !canUserAccessDmItem(existing, viewerUserId)) {
      throw new NotFoundException('Durmiente Region not found');
    }
    const region = await this.durmienteRegionModel
      .findByIdAndUpdate(id, { $set: { isPrivate: false } }, { new: true })
      .lean()
      .exec();
    if (!region) throw new NotFoundException('Durmiente Region not found');
    return this._formatResponse(region, viewerUserId);
  }

  async publishAllByOwner(viewerUserId?: string): Promise<{ modifiedCount: number }> {
    if (!viewerUserId) return { modifiedCount: 0 };
    const result = await this.durmienteRegionModel
      .updateMany(
        { isPrivate: true, ownerUserId: String(viewerUserId) },
        { $set: { isPrivate: false } },
      )
      .exec();
    return { modifiedCount: result.modifiedCount ?? 0 };
  }

  async remove(id: string, viewerUserId?: string): Promise<void> {
    const existing = await this.durmienteRegionModel.findById(id).lean().exec();
    if (!existing || !canUserAccessDmItem(existing, viewerUserId)) {
      throw new NotFoundException('Durmiente Region not found');
    }
    await this.durmienteRegionModel.findByIdAndDelete(id).exec();
  }
}
