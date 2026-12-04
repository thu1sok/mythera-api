import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import {
  DurmienteRoad,
  DurmienteRoadDocument,
  DurmienteRoadStyle,
} from '../schema/roads/durmiente-roads.schema';
import { CreateRoadDto, UpdateRoadDto } from './dto/create-road.dto';

@Injectable()
export class DurmienteRoadsService {
  constructor(
    @InjectModel(DurmienteRoad.name)
    private readonly durmienteRoadModel: Model<DurmienteRoadDocument>,
  ) {}

  private normalizeStyle(style?: string): DurmienteRoadStyle {
    if (style === 'solid' || style === 'dashed' || style === 'dotted') {
      return style;
    }
    return 'dashed';
  }

  async create(dto: CreateRoadDto): Promise<DurmienteRoad> {
    const road = new this.durmienteRoadModel({
      name: dto.name,
      description: dto.description ?? '',
      color: dto.color || '#c29b61',
      width: dto.width ?? 3.5,
      style: this.normalizeStyle(dto.style),
      points: dto.points,
    });
    return road.save();
  }

  async findAll(): Promise<DurmienteRoad[]> {
    return this.durmienteRoadModel.find().lean().exec();
  }

  async findOne(id: string): Promise<DurmienteRoad> {
    const road = await this.durmienteRoadModel.findById(id).lean().exec();
    if (!road) throw new NotFoundException('Durmiente Road not found');
    return road;
  }

  async update(id: string, dto: UpdateRoadDto): Promise<DurmienteRoad> {
    const payload: Record<string, unknown> = {};
    if (dto.name !== undefined) payload.name = dto.name;
    if (dto.description !== undefined) payload.description = dto.description;
    if (dto.color !== undefined) payload.color = dto.color;
    if (dto.width !== undefined) payload.width = dto.width;
    if (dto.style !== undefined) payload.style = this.normalizeStyle(dto.style);
    if (dto.points !== undefined) payload.points = dto.points;

    const road = await this.durmienteRoadModel
      .findByIdAndUpdate(id, payload, { new: true })
      .lean()
      .exec();
    if (!road) throw new NotFoundException('Durmiente Road not found');
    return road;
  }

  async remove(id: string): Promise<void> {
    const result = await this.durmienteRoadModel.findByIdAndDelete(id).exec();
    if (!result) throw new NotFoundException('Durmiente Road not found');
  }
}
