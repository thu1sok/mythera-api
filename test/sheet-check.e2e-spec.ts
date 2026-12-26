import { Logger } from '@nestjs/common';
import { Types } from 'mongoose';
import { SheetCheckService } from '../src/character-sheets/sheet-check.service';
import { Live, startApp } from './live-helpers';

describe('Comprobador de fichas al arrancar', () => {
  let live: Live;

  beforeAll(async () => {
    live = await startApp();
    await live.db.collection('charactersheets').deleteMany({});
  }, 30000);

  afterAll(async () => {
    await live.db.dropDatabase();
    await live.close();
  });

  it('avisa de la ficha con Arcana, no de la buena, y no toca ninguna', async () => {
    const characterId = new Types.ObjectId();
    await live.db.collection('characters').insertOne({ _id: characterId, characterName: 'Ilse' });
    const sheet = (value: string, owner: Types.ObjectId) => ({
      characterId: owner,
      completed: true,
      build: { raceSlug: 'humano', proficiencies: [{ category: 'SKILL', value, level: 'competente' }] },
    });
    const sheets = live.db.collection('charactersheets');
    await sheets.insertMany([sheet('arcana', characterId), sheet('nobleza', new Types.ObjectId())]);
    const before = await sheets.find().toArray();

    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
    await live.app.get(SheetCheckService).onApplicationBootstrap();
    expect(warn.mock.calls.map((c) => c[0])).toEqual([
      "habilidad 'arcana' ya no está en el compendio · 1 de 2 fichas: Ilse (competencias)",
    ]);
    warn.mockRestore();
    expect(await sheets.find().toArray()).toEqual(before);
  });
});
