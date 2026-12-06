import { BadRequestException, Injectable, NotFoundException, OnModuleInit } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Place, PlaceDocument } from 'src/schema/places/places.schema';
import { Npc, NpcDocument } from '../schema/wiki/npc.schema';
import { RegionDocument } from 'src/schema/regions/regions.schema';
import { DurmientePlace, DurmientePlaceDocument } from 'src/schema/places/durmiente-places.schema';
import { DurmienteRegion, DurmienteRegionDocument } from 'src/schema/regions/durmiente-regions.schema';
import {
  attachViewerDmNotes,
  attachViewerDmNotesList,
  buildDmNotesUpdateOps,
  buildDmVisibilityFilter,
  buildInitialDmNotesMap,
  canUserAccessDmItem,
  parseBooleanFlag,
} from '../shared/utils/dm-visibility.util';

const INITIAL_FIELDS = '_id id name description type x y imageUrl iconSize isPrivate ownerUserId dmNotesByUser';

export class PlacesService implements OnModuleInit {
  constructor(
    @InjectModel(Place.name) private placeModel: Model<PlaceDocument>,
    @InjectModel(Npc.name) private npcModel: Model<NpcDocument>,
    @InjectModel('Region') private regionModel: Model<RegionDocument>,
    @InjectModel(DurmientePlace.name) private durmientePlaceModel: Model<DurmientePlaceDocument>,
    @InjectModel(DurmienteRegion.name) private durmienteRegionModel: Model<DurmienteRegionDocument>,
  ) { }

  private async getAccessibleModelAndDoc(
    id: string,
    viewerUserId?: string,
  ): Promise<{ model: Model<any>; doc: any }> {
    const candidates: Model<any>[] = [
      this.placeModel,
      this.durmientePlaceModel,
      this.regionModel,
      this.durmienteRegionModel,
    ];
    for (const model of candidates) {
      const doc: any = await model.findById(id).lean().exec();
      if (doc) {
        if (!canUserAccessDmItem(doc, viewerUserId)) {
          throw new NotFoundException('Place or Region not found');
        }
        return { model, doc };
      }
    }
    throw new NotFoundException('Place or Region not found');
  }

  async onModuleInit() {
    try {
      // Find places where npcs is an array
      const placesWithEmbeddedNpcs = await this.placeModel.find({
        'details.npcs': { $exists: true, $not: { $size: 0 } }
      }).exec();

      let migratedCount = 0;
      for (const place of placesWithEmbeddedNpcs) {
        if (place.details && place.details.npcs && place.details.npcs.length > 0) {
          const npcsToMigrate = place.details.npcs.filter((npc: any) => npc && (npc.name || typeof npc.id === 'string'));

          if (npcsToMigrate.length > 0) {
            const newNpcIds = [];

            for (const rawNpc of place.details.npcs) {
              const npcData: any = rawNpc;
              if (npcData && (npcData.name || typeof npcData.id === 'string')) {
                const newNpc = new this.npcModel({
                  name: npcData.name,
                  title: npcData.title,
                  imageUrl: npcData.image, // Map old 'image' to 'imageUrl'
                  descriptionHtml: npcData.descriptionHtml,
                  personality: npcData.personality,
                  placeId: place._id
                });
                const savedNpc = await newNpc.save();
                newNpcIds.push(savedNpc._id);
                migratedCount++;
              } else if (Types.ObjectId.isValid(npcData as any)) {
                newNpcIds.push(npcData);
              } else if (npcData && npcData._id) {
                newNpcIds.push(npcData._id);
              }
            }

            await this.placeModel.findByIdAndUpdate(place._id, {
              $set: { 'details.npcs': newNpcIds }
            });
          }
        }
      }
      if (migratedCount > 0) {
        console.log(`Successfully migrated ${migratedCount} embedded NPCs to standalone collection.`);
      }

      // --- MIGRATION: Creatures & Legendary Creatures from string to NamedDescription[] ---
      const placesToMigrateFauna = await this.placeModel.find({
        $or: [
          { 'details.creatures': { $type: 'string' } },
          { 'details.legendaryCreatures': { $type: 'string' } },
          { 'details.updates': { $type: 'string' } }
        ]
      }).lean().exec();

      let faunaMigratedCount = 0;
      for (const place of placesToMigrateFauna) {
        const update: any = { $set: {} };
        const details: any = place.details;

        if (typeof details?.creatures === 'string') {
          const val = details.creatures.trim();
          update.$set['details.creatures'] = val ? [{ name: 'Fauna Registrada', description: val }] : [];
        }

        if (typeof details?.legendaryCreatures === 'string') {
          const val = details.legendaryCreatures.trim();
          update.$set['details.legendaryCreatures'] = val ? [{ name: 'Amenaza Legendaria Registrada', description: val }] : [];
        }

        if (typeof details?.updates === 'string') {
          const val = details.updates.trim();
          update.$set['details.updates'] = val ? [{ name: 'Registro Antiguo', description: val }] : [];
        }

        if (Object.keys(update.$set).length > 0) {
          await this.placeModel.updateOne({ _id: place._id }, update);
          faunaMigratedCount++;
        }
      }
      if (faunaMigratedCount > 0) {
        console.log(`Successfully migrated strings data for ${faunaMigratedCount} places.`);
      }

    } catch (e) {
      console.error('Error during migration', e);
    }
  }

  async create(createPlaceDto: Partial<Place> & { dmNotes?: string }, ownerUserId?: string): Promise<any> {
    const isPrivate = Boolean(parseBooleanFlag(createPlaceDto.isPrivate) ?? false);
    const { dmNotes, dmNotesByUser: _ignoredMap, ...rest } = createPlaceDto as any;
    const newPlace = new this.placeModel({
      ...rest,
      isPrivate,
      ownerUserId: isPrivate && ownerUserId ? String(ownerUserId) : null,
      dmNotesByUser: buildInitialDmNotesMap(dmNotes, ownerUserId),
    });
    const saved = await newPlace.save();
    return attachViewerDmNotes(saved, ownerUserId);
  }

  async findAll(viewerUserId?: string): Promise<any[]> {
    const docs = await this.placeModel
      .find(buildDmVisibilityFilter(viewerUserId), INITIAL_FIELDS)
      .lean()
      .exec();
    return attachViewerDmNotesList(docs, viewerUserId);
  }

  async findOneDetails(id: string, viewerUserId?: string): Promise<any> {
    const place = await this.placeModel
      .findOne({ id })
      .populate('details.npcs')
      .lean()
      .exec();

    if (!place || !canUserAccessDmItem(place, viewerUserId)) {
      throw new NotFoundException('Place not found');
    }

    return attachViewerDmNotes(place, viewerUserId);
  }

  async findOneDetailsById(_id: string, viewerUserId?: string): Promise<any> {
    const place = await this.placeModel
      .findById(_id)
      .populate('details.npcs')
      .lean()
      .exec();

    if (place) {
      if (!canUserAccessDmItem(place, viewerUserId)) throw new NotFoundException('Place/Region not found');
      return attachViewerDmNotes(place, viewerUserId);
    }

    const durmientePlace = await this.durmientePlaceModel.findById(_id).populate('details.npcs').lean().exec();
    if (durmientePlace) {
      if (!canUserAccessDmItem(durmientePlace, viewerUserId)) throw new NotFoundException('Place/Region not found');
      return attachViewerDmNotes(durmientePlace, viewerUserId);
    }

    const region = await this.regionModel
      .findById(_id)
      .populate('details.npcs')
      .lean()
      .exec();

    if (region) {
      if (!canUserAccessDmItem(region, viewerUserId)) throw new NotFoundException('Place/Region not found');
      return attachViewerDmNotes(region, viewerUserId);
    }

    const durmienteRegion = await this.durmienteRegionModel
      .findById(_id)
      .populate('details.npcs')
      .lean()
      .exec();
    if (durmienteRegion) {
      if (!canUserAccessDmItem(durmienteRegion, viewerUserId)) throw new NotFoundException('Place/Region not found');
      return attachViewerDmNotes(durmienteRegion, viewerUserId);
    }

    throw new NotFoundException('Place/Region not found');
  }

  async update(id: string, updatePlaceDto: Partial<Place> & { dmNotes?: string }, viewerUserId?: string): Promise<any> {
    const { model, doc } = await this.getAccessibleModelAndDoc(id, viewerUserId);
    const payload: Record<string, any> = { ...updatePlaceDto };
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
    return attachViewerDmNotes(updated, viewerUserId);
  }

  async updateDmNotes(id: string, dmNotes: string, viewerUserId?: string): Promise<any> {
    const { model, doc } = await this.getAccessibleModelAndDoc(id, viewerUserId);
    const updateQuery = buildDmNotesUpdateOps(dmNotes, viewerUserId);
    if (Object.keys(updateQuery).length === 0) {
      return attachViewerDmNotes(doc, viewerUserId);
    }
    const updated = await model.findByIdAndUpdate(id, updateQuery, { new: true }).lean().exec();
    if (!updated) throw new NotFoundException('Place or Region not found');
    return attachViewerDmNotes(updated, viewerUserId);
  }

  async publish(id: string, viewerUserId?: string): Promise<any> {
    const { model } = await this.getAccessibleModelAndDoc(id, viewerUserId);
    const updated = await model
      .findByIdAndUpdate(id, { $set: { isPrivate: false } }, { new: true })
      .lean()
      .exec();
    if (!updated) throw new NotFoundException('Place or Region not found');
    return attachViewerDmNotes(updated, viewerUserId);
  }

  async updateDescriptionHtml(id: string, descriptionHtml: string, viewerUserId?: string) {
    const { model } = await this.getAccessibleModelAndDoc(id, viewerUserId);
    const place = await model.findByIdAndUpdate(
      id,
      { $set: { 'details.descriptionHtml': descriptionHtml } },
      { new: true }
    );
    if (!place) throw new NotFoundException('Place not found');
    return { ok: true };
  }

  async updateImage(id: string, imageUrl: string, viewerUserId?: string) {
    const { model } = await this.getAccessibleModelAndDoc(id, viewerUserId);
    const place = await model.findByIdAndUpdate(
      id,
      { $set: { 'imageUrl': imageUrl } },
      { new: true }
    ).lean().exec();
    if (!place) throw new NotFoundException('Place not found');
    return attachViewerDmNotes(place, viewerUserId);
  }

  async remove(id: string, viewerUserId?: string): Promise<Place> {
    const existing = await this.placeModel.findById(id).lean().exec();
    if (!existing || !canUserAccessDmItem(existing, viewerUserId)) {
      throw new NotFoundException('Place not found');
    }
    return this.placeModel.findByIdAndDelete(id).exec();
  }

  // --- GENERIC SUB-ITEM HANDLERS ---

  async addSubItem(placeId: string, category: string, dto: { name?: string; description?: string; imageUrl?: string }, viewerUserId?: string) {
    const { model } = await this.getAccessibleModelAndDoc(placeId, viewerUserId);
    const update: any = { $push: {} };
    update.$push[`details.${category}`] = {
      $each: [dto],
      $position: 0
    };
    const place = await model.findByIdAndUpdate(placeId, update, { new: true });
    if (!place) throw new NotFoundException('Place not found');
    const list = (place.details as any)[category];
    return list[list.length - 1];
  }

  async updateSubItem(placeId: string, category: string, itemId: string, dto: { name?: string; description?: string; imageUrl?: string }, viewerUserId?: string) {
    if (!Types.ObjectId.isValid(itemId)) {
      throw new BadRequestException('Invalid item id');
    }
    const { model } = await this.getAccessibleModelAndDoc(placeId, viewerUserId);
    const query: any = { _id: new Types.ObjectId(placeId) };
    query[`details.${category}._id`] = new Types.ObjectId(itemId);

    const update: any = { $set: {} };
    if (dto.name !== undefined) update.$set[`details.${category}.$.name`] = dto.name;
    if (dto.description !== undefined) update.$set[`details.${category}.$.description`] = dto.description;
    if (dto.imageUrl !== undefined) update.$set[`details.${category}.$.imageUrl`] = dto.imageUrl;

    const place = await model.findOneAndUpdate(query, update, { new: true });
    if (!place) throw new NotFoundException('Place or item not found');
    return ((place.details as any)[category] as any[]).find((i: any) => i._id.toString() === itemId);
  }

  async deleteSubItem(placeId: string, category: string, itemId: string, viewerUserId?: string) {
    if (!Types.ObjectId.isValid(itemId)) {
      throw new BadRequestException('Invalid item id');
    }
    const { model } = await this.getAccessibleModelAndDoc(placeId, viewerUserId);
    const update: any = { $pull: {} };
    update.$pull[`details.${category}`] = { _id: new Types.ObjectId(itemId) };
    const place = await model.findByIdAndUpdate(placeId, update, { new: true });
    if (!place) throw new NotFoundException('Place not found');
    return { ok: true };
  }

  async addNpc(placeId: string, dto: any, viewerUserId?: string) {
    const { model } = await this.getAccessibleModelAndDoc(placeId, viewerUserId);
    const npc = new this.npcModel({ ...dto, placeId: new Types.ObjectId(placeId) });
    const created = await npc.save();

    const place = await model.findByIdAndUpdate(
      placeId,
      { $push: { 'details.npcs': created._id } },
      { new: true },
    ).populate('details.npcs');

    if (!place) throw new NotFoundException('Place not found');

    const populatedNpcs: any[] = place.details?.npcs || [];
    return populatedNpcs.find((n: any) => n._id.toString() === created._id.toString());
  }

  async updateNpc(placeId: string, npcId: string, dto: any, viewerUserId?: string) {
    if (!Types.ObjectId.isValid(npcId)) throw new BadRequestException('Invalid npc id');
    const { model } = await this.getAccessibleModelAndDoc(placeId, viewerUserId);

    const updated = await this.npcModel.findByIdAndUpdate(
      npcId,
      { $set: dto },
      { new: true }
    );
    if (!updated) throw new NotFoundException('NPC not found');

    const place = await model.findById(placeId).populate('details.npcs');
    const populatedNpcs: any[] = place?.details?.npcs || [];
    return populatedNpcs.find((n: any) => n._id.toString() === npcId);
  }

  async deleteNpc(placeId: string, npcId: string, viewerUserId?: string) {
    if (!Types.ObjectId.isValid(npcId)) throw new BadRequestException('Invalid npc id');
    const { model } = await this.getAccessibleModelAndDoc(placeId, viewerUserId);

    await this.npcModel.findByIdAndDelete(npcId);

    const place = await model.findByIdAndUpdate(
      placeId,
      { $pull: { 'details.npcs': new Types.ObjectId(npcId) } },
      { new: true }
    );

    if (!place) throw new NotFoundException('Place not found');
    return { ok: true };
  }
}
