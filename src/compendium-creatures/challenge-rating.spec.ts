import { Types } from 'mongoose';
import { hasChallenge, xpForChallenge } from './challenge-rating';
import { CompendiumCreaturesService } from './compendium-creatures.service';

describe('los PX de una criatura salen de su valor de desafío', () => {
  it('como en el manual', () => {
    expect(['0', '1/8', '1/4', '1/2', '1', '2', '5', '10', '20', '30'].map(xpForChallenge)).toEqual([10, 25, 50, 100, 200, 450, 1800, 5900, 25000, 155000]);
    expect(xpForChallenge(' 1/4 ')).toBe(50);
  });

  it('sin valor de desafío, 0, no 200', () => {
    expect([undefined, null, '', '?', '31', 'toString'].map(xpForChallenge)).toEqual([0, 0, 0, 0, 0, 0]);
    expect([hasChallenge('0'), hasChallenge(''), hasChallenge('toString')]).toEqual([true, false, false]);
  });

  const id = new Types.ObjectId().toHexString();
  const q = (x: unknown) => ({ sort: () => q(x), lean: () => q(x), exec: async () => x });
  const model = (docs: unknown[]) => {
    const m: any = jest.fn((d) => ({ ...d, save: async () => ({ toObject: () => d }) }));
    m.find = () => q(docs);
    m.findById = () => q(docs[0]);
    m.findByIdAndUpdate = jest.fn((_id, u) => q({ ...(docs[0] as object), ...u.$set }));
    return m;
  };

  it('una guardada con los 200 de antes se lee con los suyos', async () => {
    const s = new CompendiumCreaturesService(model([{ name: 'Lobo', challengeRating: '1/4', xp: 200 }, { name: 'Rara', xp: 200 }]));
    expect((await s.findAll()).map((c) => c.xp)).toEqual([50, 0]);
    expect((await s.findOne(id)).xp).toBe(50);
  });

  it('al crear o cambiar manda el valor de desafío, no los PX que lleguen', async () => {
    const m = model([{ name: 'Lobo', challengeRating: '1/4', xp: 50 }]);
    const s = new CompendiumCreaturesService(m);
    expect((await s.create({ name: 'Ogro', challengeRating: '2', xp: 9 } as never)).xp).toBe(450);
    expect(await s.create({ name: 'Sin VD' } as never)).toEqual(expect.objectContaining({ challengeRating: '', xp: 0 }));
    await s.update(id, { challengeRating: '3', xp: 200 } as never);
    expect(m.findByIdAndUpdate.mock.calls[0][1].$set).toEqual(expect.objectContaining({ challengeRating: '3', xp: 700 }));
    await s.update(id, { xp: 9999 } as never);
    expect(m.findByIdAndUpdate.mock.calls[1][1].$set.xp).toBeUndefined();
  });
});
