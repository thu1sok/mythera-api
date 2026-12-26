import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { DurmientePlace, DurmientePlaceDocument } from '../schema/places/durmiente-places.schema';
import { DurmienteRegion, DurmienteRegionDocument } from '../schema/regions/durmiente-regions.schema';
import {
  attachViewerDmNotes,
  attachViewerDmNotesList,
  buildDmNotesUpdateOps,
  buildDmVisibilityFilter,
  buildInitialDmNotesMap,
  canUserAccessDmItem,
  parseBooleanFlag,
} from '../shared/utils/dm-visibility.util';
import { UpdateWorldImpactDto } from '../shared/dtos/update-world-impact.dto';
import { normalizeWorldEvents } from '../shared/utils/world-events.util';

const INITIAL_FIELDS =
  '_id id name description type x y imageUrl emblemUrl iconSize iconVariant stamps isPrivate ownerUserId dmNotesByUser worldEvents';

@Injectable()
export class DurmientePlacesService {
  constructor(
    @InjectModel(DurmientePlace.name) private durmientePlaceModel: Model<DurmientePlaceDocument>,
    @InjectModel(DurmienteRegion.name) private durmienteRegionModel: Model<DurmienteRegionDocument>,
  ) { }

  private async getAccessibleDocAndModel(
    id: string,
    viewerUserId?: string,
  ): Promise<{ model: Model<any>; doc: any }> {
    const place = await this.durmientePlaceModel.findById(id).lean().exec();
    if (place) {
      if (!canUserAccessDmItem(place, viewerUserId)) {
        throw new NotFoundException('Durmiente Place or Region not found');
      }
      return { model: this.durmientePlaceModel, doc: place };
    }

    const region = await this.durmienteRegionModel.findById(id).lean().exec();
    if (region) {
      if (!canUserAccessDmItem(region, viewerUserId)) {
        throw new NotFoundException('Durmiente Place or Region not found');
      }
      return { model: this.durmienteRegionModel, doc: region };
    }

    throw new NotFoundException('Durmiente Place or Region not found');
  }

  async create(
    createDto: Partial<DurmientePlace> & { dmNotes?: string },
    ownerUserId?: string,
  ): Promise<any> {
    const isPrivate = Boolean(parseBooleanFlag(createDto.isPrivate) ?? false);
    const { dmNotes, dmNotesByUser: _ignoredMap, ...rest } = createDto as any;
    const payload: Partial<DurmientePlace> = {
      ...rest,
      isPrivate,
      ownerUserId: isPrivate && ownerUserId ? String(ownerUserId) : null,
      dmNotesByUser: buildInitialDmNotesMap(dmNotes, ownerUserId),
    };
    const newPlace = new this.durmientePlaceModel(payload);
    const saved = await newPlace.save();
    return attachViewerDmNotes(saved, ownerUserId);
  }

  async findAll(viewerUserId?: string): Promise<any[]> {
    const docs = await this.durmientePlaceModel
      .find(buildDmVisibilityFilter(viewerUserId), INITIAL_FIELDS)
      .lean()
      .exec();
    return attachViewerDmNotesList(docs, viewerUserId);
  }

  async findOneDetailsById(_id: string, viewerUserId?: string): Promise<any> {
    const place = await this.durmientePlaceModel
      .findById(_id)
      .populate('details.npcs')
      .lean()
      .exec();

    if (place) {
      if (!canUserAccessDmItem(place, viewerUserId)) {
        throw new NotFoundException('Durmiente Place/Region not found');
      }
      return attachViewerDmNotes(place, viewerUserId);
    }

    const region = await this.durmienteRegionModel.findById(_id).lean().exec();
    if (region) {
      if (!canUserAccessDmItem(region, viewerUserId)) {
        throw new NotFoundException('Durmiente Place/Region not found');
      }
      return attachViewerDmNotes(region, viewerUserId);
    }

    throw new NotFoundException('Durmiente Place/Region not found');
  }

  async update(
    id: string,
    updateDto: Partial<DurmientePlace> & { dmNotes?: string },
    viewerUserId?: string,
  ): Promise<any> {
    const { model, doc } = await this.getAccessibleDocAndModel(id, viewerUserId);
    const payload: Record<string, any> = { ...updateDto };
    const dmNotesInput = payload.dmNotes;
    delete payload.ownerUserId;
    delete payload.dmNotes;
    delete payload.dmNotesByUser;

    const parsedPrivate = parseBooleanFlag(payload.isPrivate);
    if (parsedPrivate !== undefined) {
      payload.isPrivate = parsedPrivate;
      if (parsedPrivate) {
        payload.ownerUserId = doc.ownerUserId || (viewerUserId ? String(viewerUserId) : null);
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

    const updated =
      Object.keys(updateQuery).length > 0
        ? await model.findByIdAndUpdate(id, updateQuery, { new: true }).lean().exec()
        : doc;
    if (!updated) throw new NotFoundException('Durmiente Place/Region not found');
    return attachViewerDmNotes(updated, viewerUserId);
  }

  async updateDmNotes(id: string, dmNotes: string, viewerUserId?: string): Promise<any> {
    const { model, doc } = await this.getAccessibleDocAndModel(id, viewerUserId);
    const updateQuery = buildDmNotesUpdateOps(dmNotes, viewerUserId);
    if (Object.keys(updateQuery).length === 0) {
      return attachViewerDmNotes(doc, viewerUserId);
    }
    const updated = await model.findByIdAndUpdate(id, updateQuery, { new: true }).lean().exec();
    if (!updated) throw new NotFoundException('Durmiente Place/Region not found');
    return attachViewerDmNotes(updated, viewerUserId);
  }

  async updateWorldImpact(
    id: string,
    dto: UpdateWorldImpactDto,
    viewerUserId?: string,
  ): Promise<any> {
    const { model, doc } = await this.getAccessibleDocAndModel(id, viewerUserId);
    const setFields: Record<string, any> = {};
    if (dto.description !== undefined) {
      setFields.description = dto.description;
    }
    if (dto.worldEvents !== undefined) {
      setFields.worldEvents = normalizeWorldEvents(dto.worldEvents);
    }
    if (Object.keys(setFields).length === 0) {
      return attachViewerDmNotes(doc, viewerUserId);
    }
    const updated = await model
      .findByIdAndUpdate(id, { $set: setFields }, { new: true })
      .lean()
      .exec();
    if (!updated) throw new NotFoundException('Durmiente Place/Region not found');
    return attachViewerDmNotes(updated, viewerUserId);
  }

  async publish(id: string, viewerUserId?: string): Promise<any> {
    const { model } = await this.getAccessibleDocAndModel(id, viewerUserId);
    const updated = await model
      .findByIdAndUpdate(id, { $set: { isPrivate: false } }, { new: true })
      .lean()
      .exec();
    if (!updated) throw new NotFoundException('Durmiente Place/Region not found');
    return attachViewerDmNotes(updated, viewerUserId);
  }

  async publishAllByOwner(viewerUserId?: string): Promise<{ modifiedCount: number }> {
    if (!viewerUserId) return { modifiedCount: 0 };
    const result = await this.durmientePlaceModel
      .updateMany(
        { isPrivate: true, ownerUserId: String(viewerUserId) },
        { $set: { isPrivate: false } },
      )
      .exec();
    return { modifiedCount: result.modifiedCount ?? 0 };
  }

  async updateDescriptionHtml(
    id: string,
    descriptionHtml: string,
    viewerUserId?: string,
  ): Promise<any> {
    const { model } = await this.getAccessibleDocAndModel(id, viewerUserId);
    const place = await model.findByIdAndUpdate(
      id,
      { $set: { 'details.descriptionHtml': descriptionHtml } },
      { new: true },
    );
    if (!place) throw new NotFoundException('Durmiente Place not found');
    return { ok: true };
  }

  async updateImage(id: string, imageUrl: string, viewerUserId?: string): Promise<any> {
    const { model } = await this.getAccessibleDocAndModel(id, viewerUserId);
    const place = await model.findByIdAndUpdate(id, { $set: { imageUrl } }, { new: true }).lean().exec();
    if (!place) throw new NotFoundException('Durmiente Place not found');
    return attachViewerDmNotes(place, viewerUserId);
  }

  async addSubItem(
    id: string,
    category: string,
    subItem: any,
    viewerUserId?: string,
  ): Promise<any> {
    const { model } = await this.getAccessibleDocAndModel(id, viewerUserId);
    const place = await model.findById(id);
    if (!place) throw new NotFoundException('Durmiente Place not found');

    if (!place.details) {
      place.details = {} as any;
    }
    if (!place.details[category]) {
      place.details[category] = [];
    }

    place.details[category].push(subItem);
    await place.save();
    return { ok: true, place: attachViewerDmNotes(place, viewerUserId) };
  }

  async remove(id: string, viewerUserId?: string): Promise<void> {
    const existing = await this.durmientePlaceModel.findById(id).lean().exec();
    if (!existing || !canUserAccessDmItem(existing, viewerUserId)) {
      throw new NotFoundException('Durmiente Place not found');
    }
    await this.durmientePlaceModel.findByIdAndDelete(id).exec();
  }
}
