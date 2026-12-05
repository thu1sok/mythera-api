import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { DurmientePlace, DurmientePlaceDocument } from '../schema/places/durmiente-places.schema';
import { DurmienteRegion, DurmienteRegionDocument } from '../schema/regions/durmiente-regions.schema';
import {
  buildDmVisibilityFilter,
  canUserAccessDmItem,
  parseBooleanFlag,
} from '../shared/utils/dm-visibility.util';

const INITIAL_FIELDS =
  '_id id name description type x y imageUrl iconSize iconVariant stamps isPrivate ownerUserId';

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
    createDto: Partial<DurmientePlace>,
    ownerUserId?: string,
  ): Promise<DurmientePlace> {
    const isPrivate = Boolean(parseBooleanFlag(createDto.isPrivate) ?? false);
    const payload: Partial<DurmientePlace> = {
      ...createDto,
      isPrivate,
      ownerUserId: isPrivate && ownerUserId ? String(ownerUserId) : null,
    };
    const newPlace = new this.durmientePlaceModel(payload);
    return newPlace.save();
  }

  async findAll(viewerUserId?: string): Promise<DurmientePlace[]> {
    return this.durmientePlaceModel
      .find(buildDmVisibilityFilter(viewerUserId), INITIAL_FIELDS)
      .lean()
      .exec();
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
      return place;
    }

    const region = await this.durmienteRegionModel.findById(_id).lean().exec();
    if (region) {
      if (!canUserAccessDmItem(region, viewerUserId)) {
        throw new NotFoundException('Durmiente Place/Region not found');
      }
      return region;
    }

    throw new NotFoundException('Durmiente Place/Region not found');
  }

  async update(
    id: string,
    updateDto: Partial<DurmientePlace>,
    viewerUserId?: string,
  ): Promise<any> {
    const { model, doc } = await this.getAccessibleDocAndModel(id, viewerUserId);
    const payload: Record<string, any> = { ...updateDto };
    delete payload.ownerUserId;

    const parsedPrivate = parseBooleanFlag(payload.isPrivate);
    if (parsedPrivate !== undefined) {
      payload.isPrivate = parsedPrivate;
      if (parsedPrivate) {
        payload.ownerUserId = doc.ownerUserId || (viewerUserId ? String(viewerUserId) : null);
      }
    } else {
      delete payload.isPrivate;
    }

    const updated = await model.findByIdAndUpdate(id, payload, { new: true }).lean().exec();
    if (!updated) throw new NotFoundException('Durmiente Place/Region not found');
    return updated;
  }

  async publish(id: string, viewerUserId?: string): Promise<any> {
    const { model } = await this.getAccessibleDocAndModel(id, viewerUserId);
    const updated = await model
      .findByIdAndUpdate(id, { $set: { isPrivate: false } }, { new: true })
      .lean()
      .exec();
    if (!updated) throw new NotFoundException('Durmiente Place/Region not found');
    return updated;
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
    const place = await model.findByIdAndUpdate(id, { $set: { imageUrl } }, { new: true });
    if (!place) throw new NotFoundException('Durmiente Place not found');
    return place;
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
    return { ok: true, place };
  }

  async remove(id: string, viewerUserId?: string): Promise<void> {
    const existing = await this.durmientePlaceModel.findById(id).lean().exec();
    if (!existing || !canUserAccessDmItem(existing, viewerUserId)) {
      throw new NotFoundException('Durmiente Place not found');
    }
    await this.durmientePlaceModel.findByIdAndDelete(id).exec();
  }
}
