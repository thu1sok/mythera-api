import { RegionPoint } from '../../schema/regions/regions.schema';
import { hasMeaningfulDmNotes } from '../../shared/utils/dm-visibility.util';

/**
 * Sanitizes a single polygon ring into valid numeric `{ x, y }` coordinates.
 */
export function sanitizePolygonRing(rawRing: unknown): RegionPoint[] {
  let parsed = rawRing;
  if (typeof parsed === 'string') {
    try {
      parsed = JSON.parse(parsed);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(parsed)) return [];

  return parsed
    .map((pt: any) => ({
      x: Number(pt?.x),
      y: Number(pt?.y),
    }))
    .filter((pt) => Number.isFinite(pt.x) && Number.isFinite(pt.y));
}

/**
 * Normalizes multi-polygon territory definitions while preserving full backward
 * compatibility with legacy single-polygon `points` arrays.
 */
export function normalizeRegionPolygons(
  rawPolygons?: unknown,
  rawPoints?: unknown,
): RegionPoint[][] {
  let parsedPolygons = rawPolygons;
  if (typeof parsedPolygons === 'string') {
    try {
      parsedPolygons = JSON.parse(parsedPolygons);
    } catch {
      parsedPolygons = undefined;
    }
  }

  const validRings: RegionPoint[][] = [];
  if (Array.isArray(parsedPolygons)) {
    for (const candidate of parsedPolygons) {
      const ring = sanitizePolygonRing(candidate);
      if (ring.length >= 3) {
        validRings.push(ring);
      }
    }
  }

  if (validRings.length > 0) {
    return validRings;
  }

  const fallbackRing = sanitizePolygonRing(rawPoints);
  return fallbackRing.length >= 3 ? [fallbackRing] : [];
}

/**
 * Extracts normalized polygons from a region/march document or DTO.
 */
export function getDocumentPolygons(doc?: {
  points?: unknown;
  polygons?: unknown;
} | null): RegionPoint[][] {
  if (!doc) return [];
  return normalizeRegionPolygons(doc.polygons, doc.points);
}

/**
 * Merges per-user private DM notes maps when one territory is absorbed into another,
 * ensuring no user's private notes are ever lost during a merge.
 */
export function mergeDmNotesByUser(
  targetMap?: Record<string, string> | Map<string, string> | null,
  sourceMap?: Record<string, string> | Map<string, string> | null,
): Record<string, string> {
  const toPlain = (
    raw?: Record<string, string> | Map<string, string> | null,
  ): Record<string, string> => {
    if (!raw) return {};
    if (raw instanceof Map) {
      const obj: Record<string, string> = {};
      raw.forEach((v, k) => {
        if (typeof v === 'string') obj[String(k)] = v;
      });
      return obj;
    }
    return typeof raw === 'object' ? { ...raw } : {};
  };

  const merged = toPlain(targetMap);
  const source = toPlain(sourceMap);

  for (const [userKey, sourceNotes] of Object.entries(source)) {
    if (!hasMeaningfulDmNotes(sourceNotes)) continue;
    const existing = merged[userKey];
    if (!hasMeaningfulDmNotes(existing)) {
      merged[userKey] = sourceNotes;
    } else if (existing.trim() !== sourceNotes.trim()) {
      merged[userKey] = `${existing}<hr>${sourceNotes}`;
    }
  }

  return merged;
}
