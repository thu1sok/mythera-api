import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import {
  DurmienteRegion,
  DurmienteRegionDocument,
} from '../schema/regions/durmiente-regions.schema';
import { CreateRegionDto } from '../regions/dto/create-region.dto';
import {
  attachViewerDmNotes,
  attachViewerDmNotesList,
  buildDmNotesUpdateOps,
  buildDmVisibilityFilter,
  buildInitialDmNotesMap,
  canUserAccessDmItem,
  parseBooleanFlag,
} from '../shared/utils/dm-visibility.util';

@Injectable()
export class DurmienteRegionsService {
  constructor(
    @InjectModel(DurmienteRegion.name)
    private durmienteRegionModel: Model<DurmienteRegionDocument>,
  ) { }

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
    const { dmNotes, dmNotesByUser: _ignoredMap, ...rest } = dto as any;

    const region = new this.durmienteRegionModel({
      ...rest,
      kind,
      parentRegionId,
      emblemUrl,
      imageUrl,
      isPrivate,
      ownerUserId: isPrivate && ownerUserId ? String(ownerUserId) : null,
      dmNotesByUser: buildInitialDmNotesMap(dmNotes, ownerUserId),
    });
    const saved = await region.save();
    return attachViewerDmNotes(saved, ownerUserId);
  }

  async findAll(viewerUserId?: string): Promise<any[]> {
    const docs = await this.durmienteRegionModel
      .find(buildDmVisibilityFilter(viewerUserId))
      .lean()
      .exec();
    return attachViewerDmNotesList(docs, viewerUserId);
  }

  async findOne(id: string, viewerUserId?: string): Promise<any> {
    const region = await this.durmienteRegionModel.findById(id).lean().exec();
    if (!region || !canUserAccessDmItem(region, viewerUserId)) {
      throw new NotFoundException('Durmiente Region not found');
    }
    return attachViewerDmNotes(region, viewerUserId);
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
    return attachViewerDmNotes(region, viewerUserId);
  }

  async updateDmNotes(id: string, dmNotes: string, viewerUserId?: string): Promise<any> {
    const existing = await this.durmienteRegionModel.findById(id).lean().exec();
    if (!existing || !canUserAccessDmItem(existing, viewerUserId)) {
      throw new NotFoundException('Durmiente Region not found');
    }
    const updateQuery = buildDmNotesUpdateOps(dmNotes, viewerUserId);
    if (Object.keys(updateQuery).length === 0) {
      return attachViewerDmNotes(existing, viewerUserId);
    }
    const region = await this.durmienteRegionModel
      .findByIdAndUpdate(id, updateQuery, { new: true })
      .lean()
      .exec();
    if (!region) throw new NotFoundException('Durmiente Region not found');
    return attachViewerDmNotes(region, viewerUserId);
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
    return attachViewerDmNotes(region, viewerUserId);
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
