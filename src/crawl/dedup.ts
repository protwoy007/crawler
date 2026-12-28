import type { CrawlLimits, Item, ItemKind, StopReason } from '../types/models';

export function normalizeTextForDedup(input: string): string {
  return input
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/[^\p{L}\p{N}\s:/._-]+/gu, '')
    .trim();
}

export function createItemKey(kind: ItemKind, text: string, url?: string): string {
  const normText = normalizeTextForDedup(text).slice(0, 180);
  const normUrl = (url ?? '').trim().toLowerCase().slice(0, 220);
  return `${kind}|${normText}|${normUrl}`;
}

export function mergeItemsDedup(existing: Map<string, Item>, incoming: Item[]): Item[] {
  const added: Item[] = [];
  for (const item of incoming) {
    const prev = existing.get(item.key);
    if (prev) {
      prev.seen += item.seen || 1;
    } else {
      const next: Item = { ...item, seen: item.seen || 1 };
      existing.set(item.key, next);
      added.push(next);
    }
  }
  return added;
}

export function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).filter(Boolean).length;
}

export function checkCrawlLimits(state: {
  screens: number;
  elapsedMs: number;
  items: number;
  limits: CrawlLimits;
}): StopReason | null {
  if (state.screens >= state.limits.maxScreens) return 'max_screens';
  if (state.elapsedMs >= state.limits.maxDurationMs) return 'max_time';
  if (state.items >= state.limits.maxItems) return 'max_items';
  return null;
}

export function describeStopReason(reason: StopReason | undefined): string {
  switch (reason) {
    case 'bottom':
      return 'Reached bottom of page';
    case 'max_screens':
      return 'Screen limit reached';
    case 'max_time':
      return 'Time limit reached';
    case 'max_items':
      return 'Item limit reached';
    case 'user_stop':
      return 'Stopped by you';
    case 'route_change':
      return 'Stopped when the page changed';
    case 'error':
      return 'Stopped after an error';
    default:
      return 'Finished';
  }
}
