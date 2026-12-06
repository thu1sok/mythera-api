export interface DmOwnable {
  isPrivate?: boolean;
  ownerUserId?: string | null;
  dmNotesByUser?: Record<string, string> | Map<string, string>;
}

/**
 * Validates that a user ID can safely be used as a MongoDB dot-notation map key.
 */
export function sanitizeDmUserKey(viewerUserId?: string | null): string | null {
  if (!viewerUserId) return null;
  const trimmed = String(viewerUserId).trim();
  if (!trimmed || trimmed.includes('.') || trimmed.includes('$')) {
    return null;
  }
  return trimmed;
}

/**
 * Extracts only the requesting user's private DM notes from a document.
 */
export function extractViewerDmNotes(
  item?: DmOwnable | null,
  viewerUserId?: string | null,
): string {
  const key = sanitizeDmUserKey(viewerUserId);
  if (!item || !key || !item.dmNotesByUser) return '';

  const rawMap = item.dmNotesByUser;
  if (rawMap instanceof Map) {
    const val = rawMap.get(key);
    return typeof val === 'string' ? val : '';
  }
  if (typeof rawMap === 'object' && Object.prototype.hasOwnProperty.call(rawMap, key)) {
    const val = (rawMap as Record<string, unknown>)[key];
    return typeof val === 'string' ? val : '';
  }
  return '';
}

/**
 * Strips the full per-user notes map and attaches only the viewer's own `dmNotes`.
 * Guarantees one user's private DM notes are never exposed in API payloads to another user.
 */
export function attachViewerDmNotes<T extends Record<string, any>>(
  item: T | null | undefined,
  viewerUserId?: string | null,
): any {
  if (!item) return item;
  const plain = typeof (item as any).toObject === 'function' ? (item as any).toObject() : { ...item };
  const dmNotes = extractViewerDmNotes(plain, viewerUserId);
  delete plain.dmNotesByUser;
  plain.dmNotes = dmNotes;
  return plain;
}

export function attachViewerDmNotesList<T extends Record<string, any>>(
  items: T[],
  viewerUserId?: string | null,
): any[] {
  if (!Array.isArray(items)) return [];
  return items.map((item) => attachViewerDmNotes(item, viewerUserId));
}

/**
 * Returns true if the provided HTML/text contains visible content (not just empty tags/whitespace).
 */
export function hasMeaningfulDmNotes(notes?: string | null): boolean {
  if (typeof notes !== 'string') return false;
  const stripped = notes
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .trim();
  return stripped.length > 0;
}

/**
 * Builds an initial `dmNotesByUser` object on entity creation.
 */
export function buildInitialDmNotesMap(
  dmNotes?: string,
  ownerUserId?: string | null,
): Record<string, string> {
  const key = sanitizeDmUserKey(ownerUserId);
  if (!key || !hasMeaningfulDmNotes(dmNotes)) {
    return {};
  }
  return { [key]: dmNotes! };
}

/**
 * Builds MongoDB `$set` / `$unset` operations that mutate ONLY the viewer's own notes slot.
 */
export function buildDmNotesUpdateOps(
  dmNotes: string | undefined,
  viewerUserId?: string | null,
): { $set?: Record<string, any>; $unset?: Record<string, any> } {
  const key = sanitizeDmUserKey(viewerUserId);
  if (!key || dmNotes === undefined) return {};

  const fieldPath = `dmNotesByUser.${key}`;
  if (!hasMeaningfulDmNotes(dmNotes)) {
    return { $unset: { [fieldPath]: 1 } };
  }
  return { $set: { [fieldPath]: dmNotes } };
}

/**
 * MongoDB query filter that exposes all public markers plus private DM markers
 * belonging exclusively to `viewerUserId`.
 */
export function buildDmVisibilityFilter(viewerUserId?: string | null): Record<string, any> {
  const publicBranch = { isPrivate: { $ne: true } };
  if (!viewerUserId) {
    return publicBranch;
  }
  return {
    $or: [publicBranch, { isPrivate: true, ownerUserId: String(viewerUserId) }],
  };
}

/**
 * Returns true if `viewerUserId` is allowed to read or mutate the marker.
 */
export function canUserAccessDmItem(
  item?: DmOwnable | null,
  viewerUserId?: string | null,
): boolean {
  if (!item) return false;
  if (!item.isPrivate) return true;
  if (!viewerUserId || !item.ownerUserId) return false;
  return String(item.ownerUserId) === String(viewerUserId);
}

/**
 * Parses boolean flags sent via JSON or multipart FormData (`'true'` / `'false'`).
 */
export function parseBooleanFlag(value: unknown): boolean | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value === 'boolean') return value;
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    if (normalized === 'true' || normalized === '1') return true;
    if (normalized === 'false' || normalized === '0') return false;
  }
  return undefined;
}
