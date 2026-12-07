import { BadRequestException, NotFoundException } from '@nestjs/common';
import { DurmienteRegionsService } from './durmiente-regions.service';
import { mergeDmNotesByUser, normalizeRegionPolygons } from './utils/region-polygons.util';

const mainlandRing = [
  { x: 0.2, y: 0.2 },
  { x: 0.4, y: 0.2 },
  { x: 0.3, y: 0.4 },
];

const islandRing = [
  { x: 0.6, y: 0.6 },
  { x: 0.7, y: 0.6 },
  { x: 0.65, y: 0.75 },
];

describe('DurmienteRegionsService multi-polygon & merge', () => {
  describe('region-polygons.util', () => {
    it('falls back to legacy points when polygons is missing', () => {
      expect(normalizeRegionPolygons(undefined, mainlandRing)).toEqual([mainlandRing]);
    });

    it('parses JSON-encoded polygons and ignores rings with fewer than 3 points', () => {
      const encoded = JSON.stringify([mainlandRing, [{ x: 0.1, y: 0.1 }], islandRing]);
      expect(normalizeRegionPolygons(encoded, undefined)).toEqual([mainlandRing, islandRing]);
    });

    it('merges per-user DM notes without losing either user notes', () => {
      const merged = mergeDmNotesByUser(
        { u1: '<p>Mainland secret</p>', u2: '<p>Only target</p>' },
        { u1: '<p>Island secret</p>', u3: '<p>Only source</p>' },
      );
      expect(merged.u1).toBe('<p>Mainland secret</p><hr><p>Island secret</p>');
      expect(merged.u2).toBe('<p>Only target</p>');
      expect(merged.u3).toBe('<p>Only source</p>');
    });
  });

  describe('service.merge', () => {
    const createMockModel = (docsById: Record<string, any>) => {
      const findByIdAndUpdate = jest.fn().mockImplementation((id: string, update: any) => ({
        lean: () => ({
          exec: async () => ({ ...docsById[id], ...(update.$set || {}) }),
        }),
      }));
      const findByIdAndDelete = jest.fn().mockImplementation(() => ({
        exec: async () => ({ deleted: true }),
      }));
      const updateMany = jest.fn().mockImplementation(() => ({
        exec: async () => ({ modifiedCount: 2 }),
      }));
      const model: any = {
        findById: jest.fn().mockImplementation((id: string) => ({
          lean: () => ({
            exec: async () => docsById[id] ?? null,
          }),
        })),
        findByIdAndUpdate,
        findByIdAndDelete,
        updateMany,
      };
      return model;
    };

    it('merges two marches into a multi-polygon march, preserves DM notes, and deletes the source march', async () => {
      const docs = {
        'm-main': {
          _id: 'm-main',
          name: 'Marca Costera',
          kind: 'march',
          color: '#d97706',
          points: mainlandRing,
          isPrivate: false,
          dmNotesByUser: { u1: '<p>Puerto principal</p>' },
        },
        'm-island': {
          _id: 'm-island',
          name: 'Isla Exterior',
          kind: 'march',
          color: '#10b981',
          points: islandRing,
          emblemUrl: 'https://cdn/emblem.png',
          isPrivate: false,
          dmNotesByUser: { u1: '<p>Faro abandonado</p>' },
        },
      };
      const model = createMockModel(docs);
      const service = new DurmienteRegionsService(model);

      const res = await service.merge('m-main', 'm-island', 'u1');

      expect(res.removedRegionId).toBe('m-island');
      expect(res.reparentedMarchesCount).toBe(0);
      expect(res.region.polygons).toEqual([mainlandRing, islandRing]);
      expect(res.region.points).toEqual(mainlandRing);
      expect(res.region.emblemUrl).toBe('https://cdn/emblem.png');
      expect(res.region.dmNotes).toBe('<p>Puerto principal</p><hr><p>Faro abandonado</p>');
      expect(model.updateMany).not.toHaveBeenCalled();
      expect(model.findByIdAndDelete).toHaveBeenCalledWith('m-island');
    });

    it('merges two regions and reparents child marches from source region to target region', async () => {
      const docs = {
        'r-main': {
          _id: 'r-main',
          name: 'Coto de Brumas',
          kind: 'region',
          color: '#7c3aed',
          points: mainlandRing,
          isPrivate: false,
        },
        'r-island': {
          _id: 'r-island',
          name: 'Archipiélago',
          kind: 'region',
          color: '#6366f1',
          points: islandRing,
          isPrivate: false,
        },
      };
      const model = createMockModel(docs);
      const service = new DurmienteRegionsService(model);

      const res = await service.merge('r-main', 'r-island', 'u1');

      expect(res.reparentedMarchesCount).toBe(2);
      expect(res.region.polygons).toEqual([mainlandRing, islandRing]);
      expect(model.updateMany).toHaveBeenCalledWith(
        { kind: 'march', parentRegionId: 'r-island' },
        { $set: { parentRegionId: 'r-main' } },
      );
      expect(model.findByIdAndDelete).toHaveBeenCalledWith('r-island');
    });

    it('rejects merging a region with a march', async () => {
      const docs = {
        'r-1': { _id: 'r-1', name: 'Región', kind: 'region', points: mainlandRing },
        'm-1': { _id: 'm-1', name: 'Marca', kind: 'march', points: islandRing },
      };
      const service = new DurmienteRegionsService(createMockModel(docs));
      await expect(service.merge('r-1', 'm-1', 'u1')).rejects.toThrow(BadRequestException);
    });

    it('rejects merging a territory with itself', async () => {
      const service = new DurmienteRegionsService(createMockModel({}));
      await expect(service.merge('r-1', 'r-1', 'u1')).rejects.toThrow(BadRequestException);
    });

    it('blocks merging a private territory owned by another user', async () => {
      const docs = {
        'm-1': { _id: 'm-1', name: 'M1', kind: 'march', points: mainlandRing, isPrivate: false },
        'm-2': {
          _id: 'm-2',
          name: 'M2',
          kind: 'march',
          points: islandRing,
          isPrivate: true,
          ownerUserId: 'other-user',
        },
      };
      const service = new DurmienteRegionsService(createMockModel(docs));
      await expect(service.merge('m-1', 'm-2', 'u1')).rejects.toThrow(NotFoundException);
    });
  });

  describe('service.update with polygons', () => {
    it('syncs points to polygons[0] when updating multi-polygon territories', async () => {
      const existing = {
        _id: 'm-1',
        name: 'Marca',
        kind: 'march',
        points: mainlandRing,
        polygons: [mainlandRing],
      };
      const model: any = {
        findById: jest.fn().mockReturnValue({ lean: () => ({ exec: async () => existing }) }),
        findByIdAndUpdate: jest.fn().mockImplementation((_id: string, update: any) => ({
          lean: () => ({ exec: async () => ({ ...existing, ...(update.$set || {}) }) }),
        })),
      };
      const service = new DurmienteRegionsService(model);

      const updated = await service.update('m-1', { polygons: [islandRing, mainlandRing] }, undefined, undefined, 'u1');
      expect(updated.polygons).toEqual([islandRing, mainlandRing]);
      expect(updated.points).toEqual(islandRing);
    });
  });
});
