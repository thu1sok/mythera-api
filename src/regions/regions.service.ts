import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { Region, RegionDocument } from 'src/schema/regions/regions.schema';
import { CreateRegionDto } from './dto/create-region.dto';
import {
  buildDmVisibilityFilter,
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
  ): Promise<Region> {
    const isPrivate = Boolean(parseBooleanFlag(dto.isPrivate) ?? false);
    const region = new this.regionModel({
      ...dto,
      imageUrl,
      isPrivate,
      ownerUserId: isPrivate && ownerUserId ? String(ownerUserId) : null,
    });
    return region.save();
  }

  async findAll(viewerUserId?: string): Promise<Region[]> {
    return this.regionModel.find(buildDmVisibilityFilter(viewerUserId)).lean().exec();
  }

  async findOne(id: string, viewerUserId?: string): Promise<Region> {
    const region = await this.regionModel.findById(id).lean().exec();
    if (!region || !canUserAccessDmItem(region, viewerUserId)) {
      throw new NotFoundException('Region not found');
    }
    return region;
  }

  async update(
    id: string,
    dto: Partial<CreateRegionDto>,
    imageUrl?: string,
    viewerUserId?: string,
  ): Promise<Region> {
    const existing = await this.regionModel.findById(id).lean().exec();
    if (!existing || !canUserAccessDmItem(existing, viewerUserId)) {
      throw new NotFoundException('Region not found');
    }

    const payload: any = { ...dto };
    delete payload.ownerUserId;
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

    const region = await this.regionModel
      .findByIdAndUpdate(id, payload, { new: true })
      .lean()
      .exec();
    if (!region) throw new NotFoundException('Region not found');
    return region;
  }

  async publish(id: string, viewerUserId?: string): Promise<Region> {
    const existing = await this.regionModel.findById(id).lean().exec();
    if (!existing || !canUserAccessDmItem(existing, viewerUserId)) {
      throw new NotFoundException('Region not found');
    }
    const region = await this.regionModel
      .findByIdAndUpdate(id, { $set: { isPrivate: false } }, { new: true })
      .lean()
      .exec();
    if (!region) throw new NotFoundException('Region not found');
    return region;
  }

  async remove(id: string, viewerUserId?: string): Promise<void> {
    const existing = await this.regionModel.findById(id).lean().exec();
    if (!existing || !canUserAccessDmItem(existing, viewerUserId)) {
      throw new NotFoundException('Region not found');
    }
    await this.regionModel.findByIdAndDelete(id).exec();
  }
}
