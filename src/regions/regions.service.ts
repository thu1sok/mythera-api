import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { Region, RegionDocument } from 'src/schema/regions/regions.schema';
import { CreateRegionDto } from './dto/create-region.dto';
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
export class RegionsService {
  constructor(
    @InjectModel(Region.name) private regionModel: Model<RegionDocument>,
  ) { }

  async create(
    dto: CreateRegionDto,
    imageUrl?: string,
    ownerUserId?: string,
  ): Promise<any> {
    const isPrivate = Boolean(parseBooleanFlag(dto.isPrivate) ?? false);
    const { dmNotes, dmNotesByUser: _ignoredMap, ...rest } = dto as any;
    const region = new this.regionModel({
      ...rest,
      imageUrl,
      isPrivate,
      ownerUserId: isPrivate && ownerUserId ? String(ownerUserId) : null,
      dmNotesByUser: buildInitialDmNotesMap(dmNotes, ownerUserId),
    });
    const saved = await region.save();
    return attachViewerDmNotes(saved, ownerUserId);
  }

  async findAll(viewerUserId?: string): Promise<any[]> {
    const docs = await this.regionModel.find(buildDmVisibilityFilter(viewerUserId)).lean().exec();
    return attachViewerDmNotesList(docs, viewerUserId);
  }

  async findOne(id: string, viewerUserId?: string): Promise<any> {
    const region = await this.regionModel.findById(id).lean().exec();
    if (!region || !canUserAccessDmItem(region, viewerUserId)) {
      throw new NotFoundException('Region not found');
    }
    return attachViewerDmNotes(region, viewerUserId);
  }

  async update(
    id: string,
    dto: Partial<CreateRegionDto>,
    imageUrl?: string,
    viewerUserId?: string,
  ): Promise<any> {
    const existing = await this.regionModel.findById(id).lean().exec();
    if (!existing || !canUserAccessDmItem(existing, viewerUserId)) {
      throw new NotFoundException('Region not found');
    }

    const payload: any = { ...dto };
    const dmNotesInput = payload.dmNotes;
    delete payload.ownerUserId;
    delete payload.dmNotes;
    delete payload.dmNotesByUser;
    if (imageUrl !== undefined) payload.imageUrl = imageUrl;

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
        ? await this.regionModel
            .findByIdAndUpdate(id, updateQuery, { new: true })
            .lean()
            .exec()
        : existing;
    if (!region) throw new NotFoundException('Region not found');
    return attachViewerDmNotes(region, viewerUserId);
  }

  async updateDmNotes(id: string, dmNotes: string, viewerUserId?: string): Promise<any> {
    const existing = await this.regionModel.findById(id).lean().exec();
    if (!existing || !canUserAccessDmItem(existing, viewerUserId)) {
      throw new NotFoundException('Region not found');
    }
    const updateQuery = buildDmNotesUpdateOps(dmNotes, viewerUserId);
    if (Object.keys(updateQuery).length === 0) {
      return attachViewerDmNotes(existing, viewerUserId);
    }
    const region = await this.regionModel
      .findByIdAndUpdate(id, updateQuery, { new: true })
      .lean()
      .exec();
    if (!region) throw new NotFoundException('Region not found');
    return attachViewerDmNotes(region, viewerUserId);
  }

  async publish(id: string, viewerUserId?: string): Promise<any> {
    const existing = await this.regionModel.findById(id).lean().exec();
    if (!existing || !canUserAccessDmItem(existing, viewerUserId)) {
      throw new NotFoundException('Region not found');
    }
    const region = await this.regionModel
      .findByIdAndUpdate(id, { $set: { isPrivate: false } }, { new: true })
      .lean()
      .exec();
    if (!region) throw new NotFoundException('Region not found');
    return attachViewerDmNotes(region, viewerUserId);
  }

  async remove(id: string, viewerUserId?: string): Promise<void> {
    const existing = await this.regionModel.findById(id).lean().exec();
    if (!existing || !canUserAccessDmItem(existing, viewerUserId)) {
      throw new NotFoundException('Region not found');
    }
    await this.regionModel.findByIdAndDelete(id).exec();
  }
}
