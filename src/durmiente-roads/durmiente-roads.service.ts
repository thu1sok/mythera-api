import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import {
  DurmienteRoad,
  DurmienteRoadDocument,
  DurmienteRoadKind,
  DurmienteRoadStyle,
} from '../schema/roads/durmiente-roads.schema';
import { CreateRoadDto, UpdateRoadDto } from './dto/create-road.dto';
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

  private normalizeKind(kind?: string): DurmienteRoadKind {
    return kind === 'river' ? 'river' : 'road';
  }

  async create(
    dto: CreateRoadDto,
    ownerUserId?: string,
    uploadedEmblemUrl?: string,
  ): Promise<any> {
    const isPrivate = Boolean(parseBooleanFlag(dto.isPrivate) ?? false);
    const kind = this.normalizeKind(dto.kind);
    const defaultColor = kind === 'river' ? '#4d6457' : '#5c3d28';
    const defaultWidth = kind === 'river' ? 5.5 : 1.3;
    const defaultStyle: DurmienteRoadStyle = kind === 'river' ? 'solid' : 'dashed';
    const emblemUrl = uploadedEmblemUrl !== undefined ? uploadedEmblemUrl : (dto.emblemUrl ?? '');
    const road = new this.durmienteRoadModel({
      name: dto.name,
      description: dto.description ?? '',
      kind,
      parentRoadId: dto.parentRoadId ? String(dto.parentRoadId) : null,
      parentNodeIndex:
        dto.parentNodeIndex !== undefined && dto.parentNodeIndex !== null && !isNaN(Number(dto.parentNodeIndex))
          ? Number(dto.parentNodeIndex)
          : null,
      emblemUrl,
      color: dto.color || defaultColor,
      width: dto.width ?? defaultWidth,
      style: dto.style ? this.normalizeStyle(dto.style) : defaultStyle,
      points: dto.points,
      isPrivate,
      ownerUserId: isPrivate && ownerUserId ? String(ownerUserId) : null,
      dmNotesByUser: buildInitialDmNotesMap(dto.dmNotes, ownerUserId),
    });
    const saved = await road.save();
    return attachViewerDmNotes(saved, ownerUserId);
  }

  async findAll(viewerUserId?: string): Promise<any[]> {
    const docs = await this.durmienteRoadModel
      .find(buildDmVisibilityFilter(viewerUserId))
      .lean()
      .exec();
    return attachViewerDmNotesList(docs, viewerUserId);
  }

  async findOne(id: string, viewerUserId?: string): Promise<any> {
    const road = await this.durmienteRoadModel.findById(id).lean().exec();
    if (!road || !canUserAccessDmItem(road, viewerUserId)) {
      throw new NotFoundException('Durmiente Road not found');
    }
    return attachViewerDmNotes(road, viewerUserId);
  }

  async update(
    id: string,
    dto: UpdateRoadDto,
    viewerUserId?: string,
    uploadedEmblemUrl?: string,
  ): Promise<any> {
    const existing = await this.durmienteRoadModel.findById(id).lean().exec();
    if (!existing || !canUserAccessDmItem(existing, viewerUserId)) {
      throw new NotFoundException('Durmiente Road not found');
    }

    const payload: Record<string, unknown> = {};
    if (dto.name !== undefined) payload.name = dto.name;
    if (dto.description !== undefined) payload.description = dto.description;
    if (dto.kind !== undefined) payload.kind = this.normalizeKind(dto.kind);
    if (dto.parentRoadId !== undefined) payload.parentRoadId = dto.parentRoadId ? String(dto.parentRoadId) : null;
    if (dto.parentNodeIndex !== undefined) {
      payload.parentNodeIndex =
        dto.parentNodeIndex !== null && !isNaN(Number(dto.parentNodeIndex))
          ? Number(dto.parentNodeIndex)
          : null;
    }
    if (uploadedEmblemUrl !== undefined) {
      payload.emblemUrl = uploadedEmblemUrl;
    } else if (dto.emblemUrl !== undefined) {
      payload.emblemUrl = dto.emblemUrl;
    }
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

    const notesOps = buildDmNotesUpdateOps(dto.dmNotes, viewerUserId);
    const updateQuery: Record<string, any> = {};
    const setFields = { ...payload, ...(notesOps.$set || {}) };
    if (Object.keys(setFields).length > 0) {
      updateQuery.$set = setFields;
    }
    if (notesOps.$unset) {
      updateQuery.$unset = notesOps.$unset;
    }

    const road =
      Object.keys(updateQuery).length > 0
        ? await this.durmienteRoadModel
            .findByIdAndUpdate(id, updateQuery, { new: true })
            .lean()
            .exec()
        : existing;
    if (!road) throw new NotFoundException('Durmiente Road not found');
    return attachViewerDmNotes(road, viewerUserId);
  }

  async updateDmNotes(id: string, dmNotes: string, viewerUserId?: string): Promise<any> {
    const existing = await this.durmienteRoadModel.findById(id).lean().exec();
    if (!existing || !canUserAccessDmItem(existing, viewerUserId)) {
      throw new NotFoundException('Durmiente Road not found');
    }
    const updateQuery = buildDmNotesUpdateOps(dmNotes, viewerUserId);
    if (Object.keys(updateQuery).length === 0) {
      return attachViewerDmNotes(existing, viewerUserId);
    }
    const road = await this.durmienteRoadModel
      .findByIdAndUpdate(id, updateQuery, { new: true })
      .lean()
      .exec();
    if (!road) throw new NotFoundException('Durmiente Road not found');
    return attachViewerDmNotes(road, viewerUserId);
  }

  async updateWorldImpact(
    id: string,
    dto: UpdateWorldImpactDto,
    viewerUserId?: string,
  ): Promise<any> {
    const existing = await this.durmienteRoadModel.findById(id).lean().exec();
    if (!existing || !canUserAccessDmItem(existing, viewerUserId)) {
      throw new NotFoundException('Durmiente Road not found');
    }
    const setFields: Record<string, any> = {};
    if (dto.description !== undefined) {
      setFields.description = dto.description;
    }
    if (dto.worldEvents !== undefined) {
      setFields.worldEvents = normalizeWorldEvents(dto.worldEvents);
    }
    if (Object.keys(setFields).length === 0) {
      return attachViewerDmNotes(existing, viewerUserId);
    }
    const road = await this.durmienteRoadModel
      .findByIdAndUpdate(id, { $set: setFields }, { new: true })
      .lean()
      .exec();
    if (!road) throw new NotFoundException('Durmiente Road not found');
    return attachViewerDmNotes(road, viewerUserId);
  }

  async publish(id: string, viewerUserId?: string): Promise<any> {
    const existing = await this.durmienteRoadModel.findById(id).lean().exec();
    if (!existing || !canUserAccessDmItem(existing, viewerUserId)) {
      throw new NotFoundException('Durmiente Road not found');
    }
    const road = await this.durmienteRoadModel
      .findByIdAndUpdate(id, { $set: { isPrivate: false } }, { new: true })
      .lean()
      .exec();
    if (!road) throw new NotFoundException('Durmiente Road not found');
    return attachViewerDmNotes(road, viewerUserId);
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
