import { Encounter, Participant } from '../schema/game-days/encounter.schema';
import { encounterForTable, logEntryForTable, participantForTable } from './table-view';

const lobo: Participant = {
  id: 'l', kind: 'creature', name: 'Lobo', initiative: 12, initiativeMethod: 'auto', dexMod: 2, creatureId: 'cr1',
  armorClass: 13, hpCurrent: 7, hpMax: 11, conditions: ['Cegado'], addedAt: new Date(0),
};

describe('lo que le llega a quien no es el máster', () => {
  it('de una criatura, ni CA, ni vida, ni Destreza, ni de qué ficha del bestiario sale', () => {
    const out = participantForTable(lobo);
    expect(out).toEqual(expect.objectContaining({ name: 'Lobo', initiative: 12, conditions: ['Cegado'], armorClass: null, hpCurrent: null, hpMax: null, dexMod: 0, down: false }));
    expect(out).not.toHaveProperty('creatureId');
  });

  it('que ha caído sí se sabe; y lo que el máster mete a mano se tapa igual', () => {
    expect(participantForTable({ ...lobo, hpCurrent: 0 })).toEqual(expect.objectContaining({ down: true, hpCurrent: null }));
    expect(participantForTable({ ...lobo, kind: 'manual' })).toEqual(expect.objectContaining({ armorClass: null, hpCurrent: null, hpMax: null }));
  });

  it('un personaje sale como está', () => {
    const ana = { ...lobo, kind: 'character' as const, sheetId: 's1' };
    expect(participantForTable(ana)).toBe(ana);
  });

  it('un campo nuevo del encuentro no sale hasta que alguien lo ponga aposta', () => {
    const enc = { title: 'La cueva', participants: [lobo], order: ['l'], gone: [{ id: 'x' }], notes: ['secreto'], loQueSea: 1 } as unknown as Encounter;
    const out = encounterForTable(enc);
    expect(out).toEqual(expect.objectContaining({ title: 'La cueva', order: ['l'] }));
    for (const k of ['gone', 'notes', 'loQueSea']) expect(out).not.toHaveProperty(k);
  });

  it('en el registro se ve el golpe; la vida que queda, solo la de un personaje', () => {
    const data = { amount: 4, before: 11, after: 7, max: 11 };
    expect(logEntryForTable({ type: 'damage', data }).data).toEqual({ amount: 4 });
    expect(logEntryForTable({ type: 'healing', data }).data).toEqual({ amount: 4 });
    expect(logEntryForTable({ type: 'damage', data: { ...data, kind: 'character' } }).data).toEqual({ ...data, kind: 'character' });
    expect(logEntryForTable({ type: 'participant-added', data: { kind: 'creature', creatureId: 'cr1' } }).data).toEqual({ kind: 'creature' });
  });
});
