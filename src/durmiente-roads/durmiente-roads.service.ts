import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import {
  DurmienteRoad,
  DurmienteRoadDocument,
  DurmienteRoadStyle,
} from '../schema/roads/durmiente-roads.schema';
import { CreateRoadDto, UpdateRoadDto } from './dto/create-road.dto';
import {
  buildDmVisibilityFilter,
  canUserAccessDmItem,
  parseBooleanFlag,
} from '../shared/utils/dm-visibility.util';

@Injectable()
export class DurmienteRoadsService {
  constructor(
    @InjectModel(DurmienteRoad.name)
    private readonly durmienteRoadModel: Model<DurmienteRoadDocument>,
  ) { }

  private normalizeStyle(style?: string): DurmienteRoadStyle {
    if (style === 'solid' || style === 'dashed' || style === 'dotted') {
      return style;
    }
    return 'dashed';
  }

  async create(dto: CreateRoadDto, ownerUserId?: string): Promise<DurmienteRoad> {
    const isPrivate = Boolean(parseBooleanFlag(dto.isPrivate) ?? false);
    const road = new this.durmienteRoadModel({
      name: dto.name,
      description: dto.description ?? '',
      color: dto.color || '#5c3d28',
      width: dto.width ?? 1.3,
      style: this.normalizeStyle(dto.style),
      points: dto.points,
      isPrivate,
      ownerUserId: isPrivate && ownerUserId ? String(ownerUserId) : null,
    });
    return road.save();
  }

  async findAll(viewerUserId?: string): Promise<DurmienteRoad[]> {
    return this.durmienteRoadModel
      .find(buildDmVisibilityFilter(viewerUserId))
      .lean()
      .exec();
  }

  async findOne(id: string, viewerUserId?: string): Promise<DurmienteRoad> {
    const road = await this.durmienteRoadModel.findById(id).lean().exec();
    if (!road || !canUserAccessDmItem(road, viewerUserId)) {
      throw new NotFoundException('Durmiente Road not found');
    }
    return road;
  }

  async update(
    id: string,
    dto: UpdateRoadDto,
    viewerUserId?: string,
  ): Promise<DurmienteRoad> {
    const existing = await this.durmienteRoadModel.findById(id).lean().exec();
    if (!existing || !canUserAccessDmItem(existing, viewerUserId)) {
      throw new NotFoundException('Durmiente Road not found');
    }

    const payload: Record<string, unknown> = {};
    if (dto.name !== undefined) payload.name = dto.name;
    if (dto.description !== undefined) payload.description = dto.description;
    if (dto.color !== undefined) payload.color = dto.color;
    if (dto.width !== undefined) payload.width = dto.width;
    if (dto.style !== undefined) payload.style = this.normalizeStyle(dto.style);
    if (dto.points !== undefined) payload.points = dto.points;

    const parsedPrivate = parseBooleanFlag(dto.isPrivate);
    if (parsedPrivate !== undefined) {
      payload.isPrivate = parsedPrivate;
      if (parsedPrivate) {
        payload.ownerUserId = existing.ownerUserId || (viewerUserId ? String(viewerUserId) : null);
      }
    }

    const road = await this.durmienteRoadModel
      .findByIdAndUpdate(id, payload, { new: true })
      .lean()
      .exec();
    if (!road) throw new NotFoundException('Durmiente Road not found');
    return road;
  }

  async publish(id: string, viewerUserId?: string): Promise<DurmienteRoad> {
    const existing = await this.durmienteRoadModel.findById(id).lean().exec();
    if (!existing || !canUserAccessDmItem(existing, viewerUserId)) {
      throw new NotFoundException('Durmiente Road not found');
    }
    const road = await this.durmienteRoadModel
      .findByIdAndUpdate(id, { $set: { isPrivate: false } }, { new: true })
      .lean()
      .exec();
    if (!road) throw new NotFoundException('Durmiente Road not found');
    return road;
  }

  async publishAllByOwner(viewerUserId?: string): Promise<{ modifiedCount: number }> {
    if (!viewerUserId) return { modifiedCount: 0 };
    const result = await this.durmienteRoadModel
      .updateMany(
        { isPrivate: true, ownerUserId: String(viewerUserId) },
        { $set: { isPrivate: false } },
      )
      .exec();
    return { modifiedCount: result.modifiedCount ?? 0 };
  }

  async remove(id: string, viewerUserId?: string): Promise<void> {
    const existing = await this.durmienteRoadModel.findById(id).lean().exec();
    if (!existing || !canUserAccessDmItem(existing, viewerUserId)) {
      throw new NotFoundException('Durmiente Road not found');
    }
    await this.durmienteRoadModel.findByIdAndDelete(id).exec();
  }
}
