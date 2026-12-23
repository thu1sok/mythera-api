import { randomUUID } from 'crypto';
import { AdventureHexCell, Campaign, EncounterNote, EventBlock, EventBlockGroup, LairPlan, LooseTreasure } from '../schema/campaigns/campaign.schema';
import { EncounterNoteDto, LairPlanDto, LooseTreasureDto } from './dto/campaign.dto';

/** Lo que cuelga de un bloque de encuentro: guarida, notas y tesoros sueltos. Limpiar y buscar. */

const text = (v: unknown) => (typeof v === 'string' ? v : '');
const idOf = (v: unknown) => text(v).trim() || randomUUID();
const int = (v: unknown, fallback: number) => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Math.trunc(Number(v)) : fallback);

export function normalizeLair(raw?: LairPlanDto | null): LairPlan | null {
  if (!raw || typeof raw !== 'object') return null;
  // «A partir de la ronda N, en la X» son dos datos: con uno solo no hay cambio.
  const changes = raw.fromRound != null && raw.laterInitiative != null;
  return {
    title: text(raw.title).trim(),
    initiative: int(raw.initiative, 20),
    fromRound: changes ? int(raw.fromRound, 2) : null,
    laterInitiative: changes ? int(raw.laterInitiative, 20) : null,
    blocks: (raw.blocks ?? []).filter(Boolean).map((b) => ({
      id: idOf(b.id),
      title: text(b.title).trim(),
      descriptionHtml: text(b.descriptionHtml),
      checkKind: b.checkKind === 'skill' || b.checkKind === 'ability' ? b.checkKind : 'save',
      checkTarget: text(b.checkTarget).trim(),
      dc: Math.max(1, Math.min(40, int(b.dc, 12))),
      successText: text(b.successText),
      failureText: text(b.failureText),
    })),
  };
}

export function normalizeNotes(raw?: EncounterNoteDto[]): EncounterNote[] {
  return (Array.isArray(raw) ? raw : []).filter((n) => text(n?.text).trim()).map((n) => ({ id: idOf(n.id), text: n.text.trim() }));
}

export function normalizeLoose(raw?: LooseTreasureDto[]): LooseTreasure[] {
  return (Array.isArray(raw) ? raw : [])
    .filter((t) => text(t?.name).trim())
    .map((t) => ({ id: idOf(t.id), name: t.name.trim(), quantity: Math.max(1, int(t.quantity, 1)), notes: text(t.notes).trim() }));
}

type WithBlocks = { blocks?: EventBlock[]; blockGroups?: EventBlockGroup[] };

/** El bloque de encuentro con ese id, esté donde esté en la campaña, y en qué aventura. */
export function findEncounterBlock(campaign: Pick<Campaign, 'adventures'>, blockId: string): { block: EventBlock; adventureTitle: string } | null {
  const inside = (x: WithBlocks) =>
    [...(x.blockGroups ?? []).flatMap((g) => g.blocks ?? []), ...(x.blocks ?? [])].find((b) => b.id === blockId && b.type === 'encounter');
  for (const adventure of campaign.adventures ?? []) {
    for (const hex of (adventure as { hexes?: AdventureHexCell[] }).hexes ?? []) {
      const sides = hex.sideAdventures ?? [];
      const places: WithBlocks[] = [...(hex.events ?? []), ...sides, ...sides.flatMap((s) => (s.hexes ?? []).flatMap((h) => h.events ?? []))];
      for (const place of places) {
        const block = inside(place);
        if (block) return { block, adventureTitle: adventure.title };
      }
    }
  }
  return null;
}
