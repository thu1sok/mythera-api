import { Encounter, Participant } from '../schema/game-days/encounter.schema';
import { encounterForMaster, encounterForTable, logEntryForTable, participantForTable } from './table-view';

const wolf: Participant = {
  id: 'l', kind: 'creature', name: 'Lobo', initiative: 12, initiativeMethod: 'auto', dexMod: 2, creatureId: 'cr1',
  armorClass: 13, hpCurrent: 7, hpMax: 11, conditions: ['Cegado'], addedAt: new Date(0),
};

describe('lo que le llega a quien no es el máster', () => {
  it('de una criatura, ni CA, ni vida, ni Destreza, ni de qué ficha del bestiario sale', () => {
    const out = participantForTable(wolf);
    expect(out).toEqual(expect.objectContaining({ name: 'Lobo', initiative: 12, conditions: ['Cegado'], armorClass: null, hpCurrent: null, hpMax: null, dexMod: 0, down: false }));
    expect(out).not.toHaveProperty('creatureId');
  });

  it('que ha caído sí se sabe; y lo que el máster mete a mano se tapa igual', () => {
    expect(participantForTable({ ...wolf, hpCurrent: 0 })).toEqual(expect.objectContaining({ down: true, hpCurrent: null }));
    expect(participantForTable({ ...wolf, kind: 'manual' })).toEqual(expect.objectContaining({ armorClass: null, hpCurrent: null, hpMax: null }));
  });

  it('un personaje sale como está', () => {
    const ana = { ...wolf, kind: 'character' as const, sheetId: 's1' };
    expect(participantForTable(ana)).toBe(ana);
  });

  it('un campo nuevo del encuentro no sale hasta que alguien lo ponga aposta', () => {
    const enc = { title: 'La cueva', participants: [wolf], order: ['l'], round: 1, gone: [{ id: 'x' }], notes: ['secreto'], whatever: 1 } as unknown as Encounter;
    const out = encounterForTable(enc);
    expect(out).toEqual(expect.objectContaining({ title: 'La cueva', order: ['l'] }));
    for (const k of ['gone', 'notes', 'loQueSea']) expect(out).not.toHaveProperty(k);
  });

  it('tirando iniciativas no le llega vida, CA ni estados a nadie; con la ronda 1, a cada cual lo suyo', () => {
    const fallen = { ...wolf, hpCurrent: 0 };
    const at = (round: number) => ({ round, participants: [fallen], order: ['l'], gone: [{ id: 'x', name: 'x', down: true }] }) as unknown as Encounter;
    for (const view of [encounterForMaster, encounterForTable]) {
      const out = view(at(0));
      expect(out.phase).toBe('initiative');
      expect(out.participants[0]).toEqual(expect.objectContaining({ name: 'Lobo', initiative: 12, armorClass: null, hpCurrent: null, hpMax: null, conditions: [] }));
      expect(JSON.stringify(out)).not.toContain('"down":true');
      expect(view(at(1)).phase).toBe('combat');
    }
    expect(encounterForMaster(at(1)).participants[0]).toEqual({ ...fallen, nextInitiative: null });
    expect(encounterForTable(at(1)).participants[0]).toEqual(expect.objectContaining({ down: true, hpCurrent: null, conditions: ['Cegado'] }));
  });

  it('la iniciativa de la próxima ronda la ve toda la mesa, solo en combate y solo si cambia; quién ha jugado ya, no viaja', () => {
    const at = (round: number, over: object) => ({ participants: [{ ...wolf, ...over }], order: ['l'], round, currentId: null, playedIds: ['l'] }) as never;
    for (const view of [encounterForMaster, encounterForTable]) {
      const next = (round: number, over: object) => view(at(round, over)).participants[0].nextInitiative;
      expect([next(2, { nextInitiative: 20 }), next(2, { nextInitiative: 12 }), next(2, {}), next(0, { nextInitiative: 20 })]).toEqual([20, null, null, null]);
      const lair = { kind: 'lair', lair: { initiative: 12, fromRound: 3, laterInitiative: 5 } };
      expect([next(1, lair), next(2, lair)]).toEqual([null, 5]);
    }
    expect(encounterForTable(at(2, {}))).not.toHaveProperty('playedIds');
  });

  it('en el registro se ve el golpe; la vida que queda, solo la de un personaje', () => {
    const data = { amount: 4, before: 11, after: 7, max: 11 };
    expect(logEntryForTable({ type: 'damage', data }).data).toEqual({ amount: 4 });
    expect(logEntryForTable({ type: 'healing', data }).data).toEqual({ amount: 4 });
    const roll = { expression: '1d6+2', dice: [2] };
    expect(logEntryForTable({ type: 'damage', data: { ...data, roll } }).data).toEqual({ amount: 4, roll });
    expect(logEntryForTable({ type: 'damage', data: { ...data, kind: 'character' } }).data).toEqual({ ...data, kind: 'character' });
    expect(logEntryForTable({ type: 'participant-added', data: { kind: 'creature', creatureId: 'cr1' } }).data).toEqual({ kind: 'creature' });
  });
});
