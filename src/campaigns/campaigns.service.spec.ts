import { NotFoundException, UnauthorizedException } from '@nestjs/common';
import { Types } from 'mongoose';
import { CampaignsService } from './campaigns.service';

describe('CampaignsService', () => {
  const validId = new Types.ObjectId().toHexString();

  function createMockModel() {
    const mockModel: any = jest.fn().mockImplementation((payload) => ({
      ...payload,
      _id: validId,
      save: jest.fn().mockResolvedValue({
        toObject: () => ({ _id: validId, ...payload }),
      }),
    }));
    mockModel.find = jest.fn();
    mockModel.findOne = jest.fn();
    mockModel.findOneAndUpdate = jest.fn();
    mockModel.findOneAndDelete = jest.fn();
    return mockModel;
  }

  it('rejects unauthenticated access', async () => {
    const model = createMockModel();
    const service = new CampaignsService(model);
    await expect(service.findAllForUser(undefined)).rejects.toThrow(UnauthorizedException);
  });

  it('scopes findAllForUser strictly by ownerUserId', async () => {
    const model = createMockModel();
    const exec = jest.fn().mockResolvedValue([{ _id: validId, title: 'Mi campaña', ownerUserId: 'user-1' }]);
    const lean = jest.fn().mockReturnValue({ exec });
    const sort = jest.fn().mockReturnValue({ lean });
    model.find.mockReturnValue({ sort });

    const service = new CampaignsService(model);
    const result = await service.findAllForUser('user-1');

    expect(model.find).toHaveBeenCalledWith({ ownerUserId: 'user-1' });
    expect(result).toHaveLength(1);
  });

  it('throws NotFoundException when another user tries to read a campaign', async () => {
    const model = createMockModel();
    model.findOne.mockReturnValue({
      lean: jest.fn().mockReturnValue({ exec: jest.fn().mockResolvedValue(null) }),
    });

    const service = new CampaignsService(model);
    await expect(service.findOneForUser(validId, 'other-user')).rejects.toThrow(NotFoundException);
    expect(model.findOne).toHaveBeenCalledWith({ _id: validId, ownerUserId: 'other-user' });
  });

  it('normalizes adventures, deduplicates hexes, and keeps quick_note events & side adventures', async () => {
    const model = createMockModel();
    const service = new CampaignsService(model);

    const created = await service.createForUser(
      {
        title: '  Cenizas del Durmiente  ',
        descriptionHtml: '<p>Una gran campaña</p>',
        adventures: [
          {
            title: 'El Bosque en Llamas',
            descriptionHtml: '<p>Inicio</p>',
            hexes: [
              {
                col: 12,
                row: 8,
                events: [
                  { type: 'encounter', title: 'Emboscada', descriptionHtml: '<p>3 bandidos</p>' },
                  { type: 'quick_note', title: 'Recordatorio', descriptionHtml: '<p>Olor a humo</p>' },
                ],
                sideAdventures: [
                  {
                    title: 'Guarida Secreta',
                    descriptionHtml: '<p>Cueva oculta</p>',
                    hexes: [
                      {
                        col: 13,
                        row: 8,
                        events: [
                          {
                            type: 'treasure',
                            title: 'Cofre',
                            descriptionHtml: '<p>50 PO</p>',
                            treasureItems: [
                              { itemId: 'item-1', itemSlug: 'capa-sombras', quantity: 1, notes: 'Envuelta en tela' },
                            ],
                          },
                          { type: 'quick_note', title: 'Nota cueva', descriptionHtml: '<p>Trampa desactivable</p>' },
                        ],
                      },
                    ],
                  },
                ],
              },
              // Duplicate hex should be deduplicated
              { col: 12, row: 8, events: [] },
            ],
          },
        ],
      },
      'dm-user-42',
    );

    expect(created.ownerUserId).toBe('dm-user-42');
    expect(created.title).toBe('Cenizas del Durmiente');
    expect(created.adventures).toHaveLength(1);
    expect(created.adventures[0].hexes).toHaveLength(1);
    expect(created.adventures[0].hexes[0].events).toHaveLength(2);
    expect(created.adventures[0].hexes[0].events[1].type).toBe('quick_note');
    expect(created.adventures[0].hexes[0].sideAdventures).toHaveLength(1);
    expect(created.adventures[0].hexes[0].sideAdventures[0].hexes).toHaveLength(1);
    expect(created.adventures[0].hexes[0].sideAdventures[0].hexes[0].events).toHaveLength(2);
    expect(created.adventures[0].hexes[0].sideAdventures[0].hexes[0].events[0].treasureItems).toEqual([
      { itemId: 'item-1', itemSlug: 'capa-sombras', quantity: 1, notes: 'Envuelta en tela' },
    ]);
    expect(created.travelClock).toEqual({
      day: 1,
      hourOfDay: 8,
      phase: 'morning',
      transport: 'foot',
      roadType: 'offroad',
      phaseProgress: 0,
      phaseShortRests: 0,
      totalDaysCounted: 0,
      totalHoursElapsed: 0,
      totalPhasesElapsed: 0,
      totalHexesTraveled: 0,
      shortRestsCount: 0,
      longRestsCount: 0,
      speedConfig: { foot: 2, horse: 3, cart: 2 },
      partyPosition: null,
    });
  });

  it('persists custom travelClock state including transport, roadType, totalDaysCounted, and partyPosition', async () => {
    const model = createMockModel();
    const service = new CampaignsService(model);

    const created = await service.createForUser(
      {
        title: 'Ruta del Norte',
        travelClock: {
          day: 3,
          hourOfDay: 22,
          phase: 'dusk',
          transport: 'horse',
          roadType: 'paved_road',
          phaseProgress: 2,
          totalDaysCounted: 2,
          totalHoursElapsed: 62,
          totalPhasesElapsed: 10,
          totalHexesTraveled: 11,
          shortRestsCount: 2,
          longRestsCount: 2,
          speedConfig: { foot: 2, horse: 3, cart: 2 },
          partyPosition: { col: 114, row: 162, adventureId: 'adv_1', hexId: 'hex_114_162' },
        },
      },
      'dm-user-42',
    );

    expect(created.travelClock.day).toBe(3);
    expect(created.travelClock.hourOfDay).toBe(22);
    expect(created.travelClock.phase).toBe('dusk');
    expect(created.travelClock.transport).toBe('horse');
    expect(created.travelClock.roadType).toBe('paved_road');
    expect(created.travelClock.totalDaysCounted).toBe(2);
    expect(created.travelClock.totalHoursElapsed).toBe(62);
    expect(created.travelClock.partyPosition).toEqual({
      col: 114,
      row: 162,
      adventureId: 'adv_1',
      hexId: 'hex_114_162',
    });
  });
});
