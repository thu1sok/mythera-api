import { Types } from 'mongoose';
import { NarrativeArcsService } from './narrative-arcs.service';

describe('NarrativeArcsService multi-map relatedPlaces resolution', () => {
  const durmientePlaceId = new Types.ObjectId().toString();
  const durmientePrivatePlaceId = new Types.ObjectId().toString();
  const durmienteRegionId = new Types.ObjectId().toString();
  const durmienteMarchId = new Types.ObjectId().toString();
  const legacyPlaceId = new Types.ObjectId().toString();
  const legacyRegionId = new Types.ObjectId().toString();
  const arcId = new Types.ObjectId().toString();
  const sessionId = new Types.ObjectId().toString();

  let service: NarrativeArcsService;
  let arcModelMock: any;
  let durmientePlaceModelMock: any;
  let durmienteRegionModelMock: any;
  let placeModelMock: any;
  let regionModelMock: any;

  const mockFindLeanExec = (docs: any[]) => ({
    find: jest.fn().mockReturnValue({
      lean: jest.fn().mockReturnValue({
        exec: jest.fn().mockResolvedValue(docs),
      }),
    }),
  });

  beforeEach(() => {
    const rawArc = {
      _id: arcId,
      title: 'La Caída del Durmiente',
      descriptionHtml: '<p>Arco principal</p>',
      relatedPlaces: [
        new Types.ObjectId(durmienteRegionId),
        new Types.ObjectId(durmientePrivatePlaceId),
      ],
      sessions: [
        {
          _id: sessionId,
          title: 'Sesión 1',
          type: 'Campaña',
          startLevel: '1',
          players: [],
          contents: [],
          relatedPlaces: [
            new Types.ObjectId(durmientePlaceId),
            new Types.ObjectId(durmienteMarchId),
            new Types.ObjectId(legacyPlaceId),
            new Types.ObjectId(legacyRegionId),
            new Types.ObjectId(durmientePrivatePlaceId),
          ],
        },
      ],
    };

    arcModelMock = {
      find: jest.fn().mockReturnValue({
        populate: jest.fn().mockReturnValue({
          lean: jest.fn().mockReturnValue({
            exec: jest.fn().mockResolvedValue([rawArc]),
          }),
        }),
      }),
      findById: jest.fn().mockReturnValue({
        populate: jest.fn().mockReturnValue({
          lean: jest.fn().mockReturnValue({
            exec: jest.fn().mockResolvedValue(rawArc),
          }),
        }),
      }),
      findByIdAndUpdate: jest.fn().mockReturnValue({
        exec: jest.fn().mockResolvedValue(rawArc),
      }),
      findOneAndUpdate: jest.fn().mockResolvedValue({
        sessions: [{ _id: new Types.ObjectId(sessionId), title: 'Sesión 1' }],
      }),
    };

    durmientePlaceModelMock = mockFindLeanExec([
      {
        _id: durmientePlaceId,
        name: 'Bosque verde',
        type: 'forest',
        isPrivate: false,
        ownerUserId: null,
      },
      {
        _id: durmientePrivatePlaceId,
        name: 'Guarida Secreta DM',
        type: 'ruins',
        isPrivate: true,
        ownerUserId: 'dm-owner-1',
      },
    ]);

    durmienteRegionModelMock = mockFindLeanExec([
      {
        _id: durmienteRegionId,
        name: 'Coto de brumas',
        kind: 'region',
        color: '#7c3aed',
        emblemUrl: 'https://example.com/flag.png',
        isPrivate: false,
        ownerUserId: null,
      },
      {
        _id: durmienteMarchId,
        name: 'Marca del Norte',
        kind: 'march',
        color: '#d97706',
        isPrivate: false,
        ownerUserId: null,
      },
    ]);

    placeModelMock = mockFindLeanExec([
      {
        _id: legacyPlaceId,
        name: 'Albor',
        type: '3',
        isPrivate: false,
        ownerUserId: null,
      },
    ]);

    regionModelMock = mockFindLeanExec([
      {
        _id: legacyRegionId,
        name: 'Cassian',
        color: '#3388ff',
        isPrivate: false,
        ownerUserId: null,
      },
    ]);

    service = new NarrativeArcsService(
      arcModelMock,
      durmientePlaceModelMock,
      durmienteRegionModelMock,
      placeModelMock,
      regionModelMock,
    );
  });

  it('hydrates arc and session relatedPlaces across Durmiente places, Durmiente regions/marches, and legacy places/regions while respecting DM privacy', async () => {
    const arcsForOtherUser: any[] = await service.findAll('player-2');
    expect(arcsForOtherUser).toHaveLength(1);

    // Arc relatedPlaces: public Durmiente region visible, private DM place hidden
    expect(arcsForOtherUser[0].relatedPlaces).toEqual([
      expect.objectContaining({
        _id: durmienteRegionId,
        name: 'Coto de brumas',
        type: 'region',
        kind: 'region',
        source: 'durmiente-region',
      }),
    ]);

    // Session relatedPlaces: public Durmiente place, march, legacy place & region visible; private hidden
    const sessionPlaces = arcsForOtherUser[0].sessions[0].relatedPlaces;
    expect(sessionPlaces.map((p: any) => p.name)).toEqual([
      'Bosque verde',
      'Marca del Norte',
      'Albor',
      'Cassian',
    ]);
    expect(sessionPlaces.map((p: any) => p.source)).toEqual([
      'durmiente-place',
      'durmiente-region',
      'place',
      'region',
    ]);

    // Owner DM sees private DM place in both arc and session
    const arcForOwner: any = await service.findById(arcId, 'dm-owner-1');
    expect(arcForOwner.relatedPlaces.map((p: any) => p.name)).toEqual([
      'Coto de brumas',
      'Guarida Secreta DM',
    ]);
    expect(arcForOwner.sessions[0].relatedPlaces.map((p: any) => p.name)).toContain(
      'Guarida Secreta DM',
    );
  });

  it('sanitizes and deduplicates relatedPlaces when updating an arc or session', async () => {
    await service.update(arcId, {
      title: 'Arco actualizado',
      relatedPlaces: [
        durmientePlaceId,
        durmientePlaceId,
        'local_place_12345',
        '',
        { _id: durmienteRegionId },
      ] as any,
    });

    const [, updatePayload] = arcModelMock.findByIdAndUpdate.mock.calls[0];
    expect(updatePayload.relatedPlaces.map((id: Types.ObjectId) => id.toString())).toEqual([
      durmientePlaceId,
      durmienteRegionId,
    ]);

    await service.updateSession(arcId, sessionId, {
      relatedPlaces: [durmienteMarchId, 'invalid-id', durmienteMarchId],
    });

    const [, sessionUpdate] = arcModelMock.findOneAndUpdate.mock.calls[0];
    expect(
      sessionUpdate.$set['sessions.$.relatedPlaces'].map((id: Types.ObjectId) =>
        id.toString(),
      ),
    ).toEqual([durmienteMarchId]);
  });
});
