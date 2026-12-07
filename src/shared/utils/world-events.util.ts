import { randomUUID } from 'crypto';
import { WorldEvent } from '../schemas/world-event.schema';
import { WorldEventDto } from '../dtos/update-world-impact.dto';

export function normalizeWorldEvents(events?: WorldEventDto[] | null): WorldEvent[] {
  if (!Array.isArray(events)) return [];
  const now = new Date().toISOString();

  return events
    .filter((item) => item && typeof item.title === 'string' && item.title.trim().length > 0)
    .map((item) => ({
      id: item.id && String(item.id).trim() ? String(item.id).trim() : randomUUID(),
      title: item.title.trim(),
      descriptionHtml: typeof item.descriptionHtml === 'string' ? item.descriptionHtml : '',
      occurredAt: typeof item.occurredAt === 'string' ? item.occurredAt.trim() : '',
      campaignId: item.campaignId ? String(item.campaignId).trim() : null,
      campaignTitle: typeof item.campaignTitle === 'string' ? item.campaignTitle.trim() : '',
      createdAt: item.createdAt || now,
      updatedAt: now,
    }));
}
