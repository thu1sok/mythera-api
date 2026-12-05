export interface DmOwnable {
  isPrivate?: boolean;
  ownerUserId?: string | null;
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
