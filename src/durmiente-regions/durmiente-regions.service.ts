import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import {
  DurmienteRegion,
  DurmienteRegionDocument,
} from '../schema/regions/durmiente-regions.schema';
import { CreateRegionDto } from '../regions/dto/create-region.dto';
import {
  buildDmVisibilityFilter,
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
  ): Promise<DurmienteRegion> {
    const kind = dto.kind === 'march' ? 'march' : 'region';
    const emblemUrl = uploadedEmblemUrl !== undefined ? uploadedEmblemUrl : dto.emblemUrl || '';
    const normalizedParent =
      dto.parentRegionId && dto.parentRegionId !== 'null' ? dto.parentRegionId : null;
    const parentRegionId = kind === 'march' ? normalizedParent : null;
    const isPrivate = Boolean(parseBooleanFlag(dto.isPrivate) ?? false);

    const region = new this.durmienteRegionModel({
      ...dto,
      kind,
      parentRegionId,
      emblemUrl,
      imageUrl,
      isPrivate,
      ownerUserId: isPrivate && ownerUserId ? String(ownerUserId) : null,
    });
    return region.save();
  }

  async findAll(viewerUserId?: string): Promise<DurmienteRegion[]> {
    return this.durmienteRegionModel
      .find(buildDmVisibilityFilter(viewerUserId))
      .lean()
      .exec();
  }

  async findOne(id: string, viewerUserId?: string): Promise<DurmienteRegion> {
    const region = await this.durmienteRegionModel.findById(id).lean().exec();
    if (!region || !canUserAccessDmItem(region, viewerUserId)) {
      throw new NotFoundException('Durmiente Region not found');
    }
    return region;
  }

  async update(
    id: string,
    dto: Partial<CreateRegionDto>,
    imageUrl?: string,
    uploadedEmblemUrl?: string,
    viewerUserId?: string,
  ): Promise<DurmienteRegion> {
    const existing = await this.durmienteRegionModel.findById(id).lean().exec();
    if (!existing || !canUserAccessDmItem(existing, viewerUserId)) {
      throw new NotFoundException('Durmiente Region not found');
    }

    const payload: any = { ...dto };
    delete payload.ownerUserId;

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

    const region = await this.durmienteRegionModel
      .findByIdAndUpdate(id, payload, { new: true })
      .lean()
      .exec();
    if (!region) throw new NotFoundException('Durmiente Region not found');
    return region;
  }

  async publish(id: string, viewerUserId?: string): Promise<DurmienteRegion> {
    const existing = await this.durmienteRegionModel.findById(id).lean().exec();
    if (!existing || !canUserAccessDmItem(existing, viewerUserId)) {
      throw new NotFoundException('Durmiente Region not found');
    }
    const region = await this.durmienteRegionModel
      .findByIdAndUpdate(id, { $set: { isPrivate: false } }, { new: true })
      .lean()
      .exec();
    if (!region) throw new NotFoundException('Durmiente Region not found');
    return region;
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
