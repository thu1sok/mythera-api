/**
 * Bonificador de iniciativa de una criatura, igual que lo calcula el front
 * (creature-55.utils.ts · computeInitiative): si trae `initiativeBonus` manda ese;
 * si no, mod. de Destreza + BC × (0, 1 o 2) según su competencia en iniciativa.
 */
export interface CreatureForInitiative {
  abilityScores?: { dex?: number } | null;
  proficiencyBonus?: number | null;
  initiativeProficiency?: 'none' | 'proficient' | 'expertise' | null;
  initiativeBonus?: number | null;
}

export const abilityMod = (score: number) => Math.floor((score - 10) / 2);

export function creatureDexMod(c: CreatureForInitiative): number {
  return abilityMod(Number(c.abilityScores?.dex ?? 10));
}

export function creatureInitiativeBonus(c: CreatureForInitiative): number {
  if (c.initiativeBonus !== null && c.initiativeBonus !== undefined && Number.isFinite(Number(c.initiativeBonus))) {
    return Math.trunc(Number(c.initiativeBonus));
  }
  const pb = Number(c.proficiencyBonus || 2);
  const mult = c.initiativeProficiency === 'expertise' ? 2 : c.initiativeProficiency === 'proficient' ? 1 : 0;
  return creatureDexMod(c) + mult * pb;
}

export function rollD20(rng: () => number = Math.random): number {
  return 1 + Math.floor(rng() * 20);
}
