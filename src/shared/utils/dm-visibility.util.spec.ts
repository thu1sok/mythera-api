import { NotFoundException } from '@nestjs/common';
import {
  attachViewerDmNotes,
  attachViewerDmNotesList,
  buildDmNotesUpdateOps,
  buildDmVisibilityFilter,
  buildInitialDmNotesMap,
  canUserAccessDmItem,
  extractViewerDmNotes,
  hasMeaningfulDmNotes,
  parseBooleanFlag,
  sanitizeDmUserKey,
} from './dm-visibility.util';
import { DurmientePlacesService } from '../../durmiente-places/durmiente-places.service';

describe('DM visibility utilities and DurmientePlacesService isolation', () => {
  describe('buildDmVisibilityFilter', () => {
    it('returns only public documents when viewerUserId is absent', () => {
      expect(buildDmVisibilityFilter(undefined)).toEqual({ isPrivate: { $ne: true } });
      expect(buildDmVisibilityFilter(null)).toEqual({ isPrivate: { $ne: true } });
    });

    it('returns public documents plus private documents belonging exclusively to viewerUserId', () => {
      expect(buildDmVisibilityFilter('user-dm-1')).toEqual({
        $or: [
          { isPrivate: { $ne: true } },
          { isPrivate: true, ownerUserId: 'user-dm-1' },
        ],
      });
    });
  });

  describe('canUserAccessDmItem', () => {
    it('allows any user to access public or legacy documents', () => {
      expect(canUserAccessDmItem({ isPrivate: false }, 'anyone')).toBe(true);
      expect(canUserAccessDmItem({}, 'anyone')).toBe(true);
      expect(canUserAccessDmItem({}, null)).toBe(true);
    });

    it('restricts private DM documents strictly to their owner', () => {
      const secretPlace = { isPrivate: true, ownerUserId: 'dm-alice' };
      expect(canUserAccessDmItem(secretPlace, 'dm-alice')).toBe(true);
      expect(canUserAccessDmItem(secretPlace, 'player-bob')).toBe(false);
      expect(canUserAccessDmItem(secretPlace, null)).toBe(false);
      expect(canUserAccessDmItem({ isPrivate: true, ownerUserId: null }, 'dm-alice')).toBe(false);
    });
  });

  describe('parseBooleanFlag', () => {
    it('parses booleans and multipart FormData string values cleanly', () => {
      expect(parseBooleanFlag(true)).toBe(true);
      expect(parseBooleanFlag(false)).toBe(false);
      expect(parseBooleanFlag('true')).toBe(true);
      expect(parseBooleanFlag('1')).toBe(true);
      expect(parseBooleanFlag('false')).toBe(false);
      expect(parseBooleanFlag('0')).toBe(false);
      expect(parseBooleanFlag('')).toBeUndefined();
      expect(parseBooleanFlag(undefined)).toBeUndefined();
    });
  });

  describe('DurmientePlacesService DM access control & publishing', () => {
    let service: DurmientePlacesService;
    let placeModelMock: any;
    let regionModelMock: any;

    beforeEach(() => {
      placeModelMock = {
        find: jest.fn().mockReturnValue({
          lean: jest.fn().mockReturnValue({ exec: jest.fn().mockResolvedValue([]) }),
        }),
        findById: jest.fn(),
        findByIdAndUpdate: jest.fn(),
        findByIdAndDelete: jest.fn(),
        updateMany: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue({ modifiedCount: 3 }),
        }),
      };
      regionModelMock = {
        findById: jest.fn().mockReturnValue({
          lean: jest.fn().mockReturnValue({ exec: jest.fn().mockResolvedValue(null) }),
        }),
      };
      service = new DurmientePlacesService(placeModelMock, regionModelMock);
    });

    it('passes the viewer DM visibility filter to findAll', async () => {
      await service.findAll('user-42');
      expect(placeModelMock.find).toHaveBeenCalledWith(
        buildDmVisibilityFilter('user-42'),
        expect.stringContaining('isPrivate ownerUserId'),
      );
    });

    it('throws NotFoundException when another user requests details of a private DM place', async () => {
      placeModelMock.findById.mockReturnValue({
        populate: jest.fn().mockReturnValue({
          lean: jest.fn().mockReturnValue({
            exec: jest.fn().mockResolvedValue({
              _id: 'place-secret',
              name: 'Guarida Secreta',
              isPrivate: true,
              ownerUserId: 'dm-alice',
            }),
          }),
        }),
      });

      await expect(service.findOneDetailsById('place-secret', 'player-bob')).rejects.toThrow(
        NotFoundException,
      );

      const allowed = await service.findOneDetailsById('place-secret', 'dm-alice');
      expect(allowed.name).toBe('Guarida Secreta');
    });

    it('only allows the owner to publish a private DM place', async () => {
      placeModelMock.findById.mockReturnValue({
        lean: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue({
            _id: 'place-secret',
            name: 'Guarida Secreta',
            isPrivate: true,
            ownerUserId: 'dm-alice',
          }),
        }),
      });
      placeModelMock.findByIdAndUpdate.mockReturnValue({
        lean: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue({
            _id: 'place-secret',
            name: 'Guarida Secreta',
            isPrivate: false,
            ownerUserId: 'dm-alice',
          }),
        }),
      });

      await expect(service.publish('place-secret', 'player-bob')).rejects.toThrow(
        NotFoundException,
      );

      const published = await service.publish('place-secret', 'dm-alice');
      expect(published.isPrivate).toBe(false);
      expect(placeModelMock.findByIdAndUpdate).toHaveBeenCalledWith(
        'place-secret',
        { $set: { isPrivate: false } },
        { new: true },
      );
    });

    it('publishes only the requesting owner private places in publishAllByOwner', async () => {
      const result = await service.publishAllByOwner('dm-alice');
      expect(result).toEqual({ modifiedCount: 3 });
      expect(placeModelMock.updateMany).toHaveBeenCalledWith(
        { isPrivate: true, ownerUserId: 'dm-alice' },
        { $set: { isPrivate: false } },
      );
    });

    it('isolates per-user DM notes on updateDmNotes and strips dmNotesByUser from response', async () => {
      placeModelMock.findById.mockReturnValue({
        lean: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue({
            _id: 'place-public',
            name: 'Cruce del Molino',
            isPrivate: false,
            ownerUserId: 'dm-alice',
            dmNotesByUser: {
              'dm-alice': '<p>Caravana volcada, CD 14 Percepción</p>',
            },
          }),
        }),
      });

      placeModelMock.findByIdAndUpdate.mockReturnValue({
        lean: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue({
            _id: 'place-public',
            name: 'Cruce del Molino',
            isPrivate: false,
            ownerUserId: 'dm-alice',
            dmNotesByUser: {
              'dm-alice': '<p>Caravana volcada, CD 14 Percepción</p>',
              'dm-bob': '<p>Nota privada de Bob</p>',
            },
          }),
        }),
      });

      const updated = await service.updateDmNotes(
        'place-public',
        '<p>Nota privada de Bob</p>',
        'dm-bob',
      );

      expect(placeModelMock.findByIdAndUpdate).toHaveBeenCalledWith(
        'place-public',
        { $set: { 'dmNotesByUser.dm-bob': '<p>Nota privada de Bob</p>' } },
        { new: true },
      );
      expect(updated.dmNotes).toBe('<p>Nota privada de Bob</p>');
      expect(updated.dmNotesByUser).toBeUndefined();
    });

    it('rejects updateDmNotes when another user targets a private DM marker', async () => {
      placeModelMock.findById.mockReturnValue({
        lean: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue({
            _id: 'place-secret',
            name: 'Cripta Oculta',
            isPrivate: true,
            ownerUserId: 'dm-alice',
          }),
        }),
      });

      await expect(
        service.updateDmNotes('place-secret', '<p>Intento ajeno</p>', 'player-bob'),
      ).rejects.toThrow(NotFoundException);
      expect(placeModelMock.findByIdAndUpdate).not.toHaveBeenCalled();
    });
  });

  describe('Per-user DM notes utilities', () => {
    it('sanitizes user keys against MongoDB dot/dollar injection', () => {
      expect(sanitizeDmUserKey('user-123')).toBe('user-123');
      expect(sanitizeDmUserKey('  user_abc  ')).toBe('user_abc');
      expect(sanitizeDmUserKey('bad.key')).toBeNull();
      expect(sanitizeDmUserKey('$gt')).toBeNull();
      expect(sanitizeDmUserKey('')).toBeNull();
    });

    it('extracts and attaches only the viewer DM notes while stripping dmNotesByUser', () => {
      const doc = {
        _id: 'tag-1',
        name: 'Bosque Sombrío',
        isPrivate: false,
        dmNotesByUser: {
          'dm-alice': '<p>Emboscada de bandidos (CD 14 Percepción)</p>',
          'dm-bob': '<p>Otra campaña</p>',
        },
      };

      expect(extractViewerDmNotes(doc, 'dm-alice')).toBe(
        '<p>Emboscada de bandidos (CD 14 Percepción)</p>',
      );
      expect(extractViewerDmNotes(doc, 'player-charlie')).toBe('');

      const forAlice = attachViewerDmNotes(doc, 'dm-alice');
      expect(forAlice.dmNotes).toBe('<p>Emboscada de bandidos (CD 14 Percepción)</p>');
      expect(forAlice.dmNotesByUser).toBeUndefined();

      const forCharlie = attachViewerDmNotes(doc, 'player-charlie');
      expect(forCharlie.dmNotes).toBe('');
      expect(forCharlie.dmNotesByUser).toBeUndefined();

      const listForBob = attachViewerDmNotesList([doc], 'dm-bob');
      expect(listForBob).toHaveLength(1);
      expect(listForBob[0].dmNotes).toBe('<p>Otra campaña</p>');
      expect(listForBob[0].dmNotesByUser).toBeUndefined();
    });

    it('builds $set for meaningful HTML and $unset for empty/blank HTML', () => {
      expect(hasMeaningfulDmNotes('<p>CD 14 Percepción</p>')).toBe(true);
      expect(hasMeaningfulDmNotes('<p><br></p>')).toBe(false);
      expect(hasMeaningfulDmNotes('  &nbsp;  ')).toBe(false);

      expect(buildInitialDmNotesMap('<p>Pista</p>', 'dm-alice')).toEqual({
        'dm-alice': '<p>Pista</p>',
      });
      expect(buildInitialDmNotesMap('<p><br></p>', 'dm-alice')).toEqual({});

      expect(buildDmNotesUpdateOps('<p>Caravana tirada</p>', 'dm-alice')).toEqual({
        $set: { 'dmNotesByUser.dm-alice': '<p>Caravana tirada</p>' },
      });
      expect(buildDmNotesUpdateOps('<p>&nbsp;</p>', 'dm-alice')).toEqual({
        $unset: { 'dmNotesByUser.dm-alice': 1 },
      });
      expect(buildDmNotesUpdateOps(undefined, 'dm-alice')).toEqual({});
    });
  });
});
