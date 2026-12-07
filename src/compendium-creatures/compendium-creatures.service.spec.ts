import { NotFoundException } from '@nestjs/common';
import { Types } from 'mongoose';
import { CompendiumCreaturesService } from './compendium-creatures.service';

describe('CompendiumCreaturesService', () => {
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
    mockModel.findById = jest.fn();
    mockModel.findByIdAndUpdate = jest.fn();
    mockModel.findByIdAndDelete = jest.fn();
    return mockModel;
  }

  it('derives official CR XP and proficiency bonus and preserves D&D 5.5 fields', async () => {
    const model = createMockModel();
    const service = new CompendiumCreaturesService(model);

    const created = await service.create(
      {
        name: '  Lobo Ceniza  ',
        size: 'Large',
        creatureType: 'monstrosity',
        habitat: ['Bosque', 'Montaña'],
        treasure: ['Ninguno'],
        gear: ['Collar rúnico'],
        armorClass: 15,
        hitPoints: 65,
        hitDice: '10d10 + 10',
        initiativeProficiency: 'proficient',
        challengeRating: '5',
        abilityScores: { str: 18, dex: 14, con: 13, int: 6, wis: 14, cha: 8 },
        savingThrowProficiencies: ['dex', 'con'],
        bonusActions: [{ name: 'Salto abrasador', descriptionHtml: '<p>Se desplaza 15 pies.</p>' }],
        isPrivate: true,
      },
      'dm-1',
    );

    expect(created.name).toBe('Lobo Ceniza');
    expect(created.xp).toBe(1800);
    expect(created.proficiencyBonus).toBe(3);
    expect(created.habitat).toEqual(['Bosque', 'Montaña']);
    expect(created.gear).toEqual(['Collar rúnico']);
    expect(created.initiativeProficiency).toBe('proficient');
    expect(created.isPrivate).toBe(true);
    expect(created.ownerUserId).toBe('dm-1');
    expect(created.bonusActions).toHaveLength(1);
  });

  it('normalizes structured attack, save, damage, and extra dice mechanics on features', async () => {
    const model = createMockModel();
    const service = new CompendiumCreaturesService(model);

    const created = await service.create(
      {
        name: 'Draco Ígneo',
        actions: [
          {
            name: '  Mordisco abrasador  ',
            attackKind: 'melee_weapon',
            attackBonus: 7,
            reachOrRange: ' alcance 10 pies ',
            target: ' un objetivo ',
            saveAbility: 'con',
            saveDc: 14,
            damages: [
              { dice: ' 2d6+4 ', damageType: ' Perforante ', label: ' al impactar ' },
              { dice: '1d8', damageType: 'Fuego' },
              { dice: '   ', damageType: 'Ignorado' },
            ],
            extraDice: ' 1d6 ',
            extraDiceLabel: ' Quemadura ',
            descriptionHtml: '<p>Prende fuego al objetivo.</p>',
          },
        ],
      },
      'dm-1',
    );

    expect(created.actions).toHaveLength(1);
    const bite = created.actions[0];
    expect(bite.name).toBe('Mordisco abrasador');
    expect(bite.attackKind).toBe('melee_weapon');
    expect(bite.attackBonus).toBe(7);
    expect(bite.reachOrRange).toBe('alcance 10 pies');
    expect(bite.target).toBe('un objetivo');
    expect(bite.saveAbility).toBe('con');
    expect(bite.saveDc).toBe(14);
    expect(bite.damages).toEqual([
      { dice: '2d6+4', damageType: 'Perforante', label: 'al impactar' },
      { dice: '1d8', damageType: 'Fuego', label: '' },
    ]);
    expect(bite.extraDice).toBe('1d6');
    expect(bite.extraDiceLabel).toBe('Quemadura');
  });

  it('hides private DM creatures from other users on findOne', async () => {
    const model = createMockModel();
    model.findById.mockReturnValue({
      lean: jest.fn().mockReturnValue({
        exec: jest.fn().mockResolvedValue({
          _id: validId,
          name: 'Jefe Secreto',
          isPrivate: true,
          ownerUserId: 'dm-1',
        }),
      }),
    });

    const service = new CompendiumCreaturesService(model);
    await expect(service.findOne(validId, 'player-2')).rejects.toThrow(NotFoundException);
    const visibleToOwner = await service.findOne(validId, 'dm-1');
    expect(visibleToOwner.name).toBe('Jefe Secreto');
  });

  it('saves reusable feature templates and merges existing creature features without duplicates', async () => {
    const creatureModel = createMockModel();
    const featureModel: any = {
      findOneAndUpdate: jest.fn().mockReturnValue({
        lean: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue({
            _id: validId,
            category: 'reactions',
            name: 'Parada',
            normalizedName: 'parada',
            descriptionHtml: '<p>+2 CA contra un ataque.</p>',
          }),
        }),
        exec: jest.fn().mockResolvedValue({}),
      }),
      find: jest.fn().mockReturnValue({
        sort: jest.fn().mockReturnValue({
          lean: jest.fn().mockReturnValue({
            exec: jest.fn().mockResolvedValue([
              {
                _id: validId,
                category: 'reactions',
                name: 'Parada',
                normalizedName: 'parada',
                descriptionHtml: '<p>+2 CA contra un ataque.</p>',
              },
            ]),
          }),
        }),
      }),
    };

    creatureModel.find.mockReturnValue({
      lean: jest.fn().mockReturnValue({
        exec: jest.fn().mockResolvedValue([
          {
            _id: validId,
            name: 'Capitán de la Guardia',
            isPrivate: false,
            reactions: [
              { id: 'r1', name: 'Parada', descriptionHtml: '<p>Duplicada</p>' },
              { id: 'r2', name: 'Contraataque', descriptionHtml: '<p>Ataca al agresor.</p>' },
            ],
            actions: [
              { id: 'a1', name: 'Espada larga', attackKind: 'melee_weapon', attackBonus: 5 },
            ],
          },
        ]),
      }),
    });

    const service = new CompendiumCreaturesService(creatureModel, featureModel);

    const saved = await service.saveFeatureTemplate(
      {
        category: 'reactions',
        name: ' Parada ',
        descriptionHtml: '<p>+2 CA contra un ataque.</p>',
      },
      'dm-1',
    );
    expect(saved.name).toBe('Parada');
    expect(featureModel.findOneAndUpdate).toHaveBeenCalled();

    const library = await service.findAllFeatureTemplates('dm-1');
    const names = library.map((f) => `${f.category}:${f.name}`);
    expect(names).toContain('reactions:Parada');
    expect(names).toContain('reactions:Contraataque');
    expect(names).toContain('actions:Espada larga');
    expect(names.filter((n) => n === 'reactions:Parada')).toHaveLength(1);
  });
});
