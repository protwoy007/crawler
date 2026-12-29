import { z } from 'zod';

export const MAX_BATCH_ITEMS = 250;
export const MAX_MESSAGE_BYTES = 512 * 1024; // 512 KB per runtime port batch

export const ItemKindSchema = z.enum([
  'heading',
  'paragraph',
  'list',
  'quote',
  'code',
  'caption',
  'table',
  'control',
  'link',
  'image',
  'background_image',
  'svg',
  'media',
]);

export const ColorRoleSchema = z.enum(['text', 'background', 'border', 'accent']);

export const ItemSchema = z.object({
  key: z.string().min(1).max(300),
  kind: ItemKindSchema,
  order: z.number().int().nonnegative(),
  text: z.string().max(25000),
  level: z.number().int().min(1).max(6).optional(),
  url: z.string().max(2048).optional(),
  alt: z.string().max(2000).optional(),
  size: z
    .object({
      width: z.number().nonnegative().max(100000),
      height: z.number().nonnegative().max(100000),
    })
    .optional(),
  rows: z.array(z.array(z.string().max(2000)).max(100)).max(500).optional(),
  selector: z.string().max(500).optional(),
  mediaType: z.enum(['video', 'audio', 'favicon']).optional(),
  seen: z.number().int().positive(),
  wordCount: z.number().int().nonnegative().optional(),
  tokenId: z.string().max(120).optional(),
});

export const ColorRecordSchema = z.object({
  hex: z.string().regex(/^#[0-9A-Fa-f]{6}$/),
  roles: z.array(ColorRoleSchema).min(1).max(4),
  uses: z.number().int().positive(),
  areaShare: z.number().min(0).max(1),
});

export const FontRecordSchema = z.object({
  family: z.string().min(1).max(200),
  list: z.string().max(600),
  weights: z.array(z.string().max(32)).max(20),
  sizes: z.array(z.string().max(32)).max(40),
  lineHeights: z.array(z.string().max(32)).max(40),
  letterSpacings: z.array(z.string().max(32)).max(40),
  source: z.enum(['web', 'system']),
  files: z.array(z.string().max(2048)).max(50),
});

export const PageInfoSchema = z.object({
  title: z.string().max(500),
  url: z.string().max(2048),
  host: z.string().max(255),
  description: z.string().max(2000),
  language: z.string().max(32),
  canonical: z.string().max(2048).optional(),
  favicon: z.string().max(2048).optional(),
  openGraph: z.array(z.object({ key: z.string().max(120), value: z.string().max(1000) })).max(50),
  twitter: z.array(z.object({ key: z.string().max(120), value: z.string().max(1000) })).max(50),
  jsonLd: z.array(z.string().max(10000)).max(20),
  datetime: z.string().max(100).optional(),
});

export const ThemeDataSchema = z.object({
  cssVariables: z.array(z.object({ name: z.string().max(120), value: z.string().max(500) })).max(300),
  radii: z.array(z.object({ value: z.string().max(64), count: z.number().int().positive() })).max(40),
  shadows: z.array(z.object({ value: z.string().max(500), count: z.number().int().positive() })).max(40),
  spacingSteps: z.array(z.object({ value: z.string().max(64), count: z.number().int().positive() })).max(60),
  breakpoints: z.array(z.string().max(120)).max(40),
  colorScheme: z.enum(['light', 'dark', 'both', 'unknown']),
  themeColor: z.string().max(64).optional(),
  unreadableStylesheets: z.array(z.string().max(2048)).max(100),
});

export const RunCountsSchema = z.object({
  words: z.number().int().nonnegative(),
  images: z.number().int().nonnegative(),
  links: z.number().int().nonnegative(),
  colors: z.number().int().nonnegative(),
  fonts: z.number().int().nonnegative(),
  items: z.number().int().nonnegative(),
  screens: z.number().int().nonnegative(),
  redacted: z.number().int().nonnegative(),
});

export const PortMessageSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('run:start'),
    runId: z.string().min(1).max(120),
    page: PageInfoSchema,
  }),
  z.object({
    type: z.literal('crawl:batch'),
    runId: z.string().min(1).max(120),
    screen: z.number().int().nonnegative(),
    items: z.array(ItemSchema).max(MAX_BATCH_ITEMS),
    colors: z.array(ColorRecordSchema).max(200),
    fonts: z.array(FontRecordSchema).max(100),
    theme: ThemeDataSchema.optional(),
    counts: RunCountsSchema,
  }),
  z.object({
    type: z.literal('run:finish'),
    runId: z.string().min(1).max(120),
    status: z.enum(['done', 'stopped', 'limit_reached', 'error']),
    stopReason: z.enum(['bottom', 'max_screens', 'max_time', 'max_items', 'user_stop', 'route_change', 'error']),
    counts: RunCountsSchema,
    errorMessage: z.string().max(500).optional(),
  }),
  z.object({
    type: z.literal('control:stop'),
    runId: z.string().min(1).max(120),
  }),
  z.object({
    type: z.literal('control:highlight'),
    runId: z.string().min(1).max(120),
    selector: z.string().max(500).optional(),
    tokenId: z.string().max(120).optional(),
  }),
]);

export type ValidPortMessage = z.infer<typeof PortMessageSchema>;

export interface MessageValidationContext {
  expectedSenderId?: string;
  senderId?: string;
  expectedTabId?: number | string;
  senderTabId?: number | string;
  expectedRunId?: string;
}

export function validatePortMessage(
  raw: unknown,
  ctx: MessageValidationContext = {}
): { ok: true; data: ValidPortMessage } | { ok: false; error: string } {
  if (ctx.expectedSenderId && ctx.senderId !== ctx.expectedSenderId) {
    return { ok: false, error: 'Sender ID mismatch' };
  }
  if (
    ctx.expectedTabId !== undefined &&
    ctx.senderTabId !== undefined &&
    ctx.expectedTabId !== ctx.senderTabId
  ) {
    return { ok: false, error: 'Tab does not match active run' };
  }

  let serializedBytes = 0;
  try {
    serializedBytes = JSON.stringify(raw).length;
  } catch {
    return { ok: false, error: 'Message could not be serialized' };
  }
  if (serializedBytes > MAX_MESSAGE_BYTES) {
    return { ok: false, error: `Batch exceeds ${MAX_MESSAGE_BYTES} byte limit` };
  }

  const parsed = PortMessageSchema.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? 'Invalid message payload' };
  }

  if (ctx.expectedRunId && parsed.data.runId !== ctx.expectedRunId) {
    return { ok: false, error: 'Run ID does not match active run' };
  }

  return { ok: true, data: parsed.data };
}

function clampStr(value: string | undefined, max: number): string {
  if (!value) return '';
  return value.length > max ? value.slice(0, max) : value;
}

function clampOptionalStr(value: string | undefined, max: number): string | undefined {
  if (!value) return undefined;
  return value.length > max ? value.slice(0, max) : value;
}

function clampOptionalUrl(value: string | undefined, max = 2048): string | undefined {
  if (!value) return undefined;
  // Drop oversized URLs rather than truncating them into broken/invalid links.
  if (value.length > max) return undefined;
  return value;
}

function clampDim(value: number | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return 0;
  return Math.min(100000, Math.round(value));
}

export function sanitizePageInfoForPort(page: {
  title: string;
  url: string;
  host: string;
  description: string;
  language: string;
  canonical?: string;
  favicon?: string;
  openGraph: Array<{ key: string; value: string }>;
  twitter: Array<{ key: string; value: string }>;
  jsonLd: string[];
  datetime?: string;
}) {
  return {
    title: clampStr(page.title, 500) || 'Untitled page',
    url: clampStr(page.url, 2048) || 'https://example.local/',
    host: clampStr(page.host, 255) || 'page',
    description: clampStr(page.description, 2000),
    language: clampStr(page.language, 32) || 'en',
    canonical: clampOptionalUrl(page.canonical),
    favicon: clampOptionalUrl(page.favicon),
    openGraph: page.openGraph.slice(0, 50).map((e) => ({
      key: clampStr(e.key, 120),
      value: clampStr(e.value, 1000),
    })),
    twitter: page.twitter.slice(0, 50).map((e) => ({
      key: clampStr(e.key, 120),
      value: clampStr(e.value, 1000),
    })),
    jsonLd: page.jsonLd.slice(0, 20).map((s) => clampStr(s, 10000)),
    datetime: clampOptionalStr(page.datetime, 100),
  };
}

export function sanitizeItemForPort<
  T extends {
    key: string;
    kind: z.infer<typeof ItemKindSchema>;
    order: number;
    text: string;
    level?: number;
    url?: string;
    alt?: string;
    size?: { width: number; height: number };
    rows?: string[][];
    selector?: string;
    mediaType?: 'video' | 'audio' | 'favicon';
    seen: number;
    wordCount?: number;
    tokenId?: string;
    rect?: unknown;
  },
>(item: T) {
  const safeKey = clampStr(item.key, 300) || `${item.kind}-${Math.max(0, Math.round(item.order))}`;
  const safeLevel =
    typeof item.level === 'number' && Number.isFinite(item.level)
      ? Math.max(1, Math.min(6, Math.round(item.level)))
      : undefined;
  const safeRows = item.rows
    ? item.rows
        .slice(0, 500)
        .map((row) => row.slice(0, 100).map((cell) => clampStr(cell, 2000)))
    : undefined;

  return {
    key: safeKey,
    kind: item.kind,
    order: Math.max(0, Math.round(Number.isFinite(item.order) ? item.order : 0)),
    text: clampStr(item.text, 25000),
    ...(safeLevel !== undefined ? { level: safeLevel } : {}),
    ...(clampOptionalUrl(item.url) ? { url: clampOptionalUrl(item.url) } : {}),
    ...(clampOptionalStr(item.alt, 2000) !== undefined ? { alt: clampOptionalStr(item.alt, 2000) } : {}),
    ...(item.size
      ? { size: { width: clampDim(item.size.width), height: clampDim(item.size.height) } }
      : {}),
    ...(safeRows ? { rows: safeRows } : {}),
    ...(clampOptionalStr(item.selector, 500) !== undefined
      ? { selector: clampOptionalStr(item.selector, 500) }
      : {}),
    ...(item.mediaType ? { mediaType: item.mediaType } : {}),
    seen: Math.max(1, Math.round(Number.isFinite(item.seen) ? item.seen : 1)),
    ...(typeof item.wordCount === 'number' && Number.isFinite(item.wordCount)
      ? { wordCount: Math.max(0, Math.round(item.wordCount)) }
      : {}),
    ...(clampOptionalStr(item.tokenId, 120) !== undefined
      ? { tokenId: clampOptionalStr(item.tokenId, 120) }
      : {}),
  };
}

export function sanitizeColorsForPort(
  colors: Array<{ hex: string; roles: Array<z.infer<typeof ColorRoleSchema>>; uses: number; areaShare: number }>
) {
  return colors
    .filter((c) => /^#[0-9A-Fa-f]{6}$/.test(c.hex) && c.roles.length > 0)
    .slice(0, 200)
    .map((c) => ({
      hex: c.hex,
      roles: c.roles.slice(0, 4),
      uses: Math.max(1, Math.round(Number.isFinite(c.uses) ? c.uses : 1)),
      areaShare: Math.max(0, Math.min(1, Number.isFinite(c.areaShare) ? c.areaShare : 0)),
    }));
}

export function sanitizeFontsForPort(
  fonts: Array<{
    family: string;
    list: string;
    weights: string[];
    sizes: string[];
    lineHeights: string[];
    letterSpacings: string[];
    source: 'web' | 'system';
    files: string[];
  }>
) {
  return fonts
    .filter((f) => f.family && f.family.trim().length > 0)
    .slice(0, 100)
    .map((f) => ({
      family: clampStr(f.family.trim(), 200),
      list: clampStr(f.list, 600),
      weights: f.weights.slice(0, 20).map((w) => clampStr(w, 32)),
      sizes: f.sizes.slice(0, 40).map((s) => clampStr(s, 32)),
      lineHeights: f.lineHeights.slice(0, 40).map((lh) => clampStr(lh, 32)),
      letterSpacings: f.letterSpacings.slice(0, 40).map((ls) => clampStr(ls, 32)),
      source: f.source,
      files: f.files.filter((u) => u.length <= 2048).slice(0, 50),
    }));
}

export function sanitizeThemeForPort(theme: {
  cssVariables: Array<{ name: string; value: string }>;
  radii: Array<{ value: string; count: number }>;
  shadows: Array<{ value: string; count: number }>;
  spacingSteps: Array<{ value: string; count: number }>;
  breakpoints: string[];
  colorScheme: 'light' | 'dark' | 'both' | 'unknown';
  themeColor?: string;
  unreadableStylesheets: string[];
}) {
  return {
    cssVariables: theme.cssVariables.slice(0, 300).map((v) => ({
      name: clampStr(v.name, 120),
      value: clampStr(v.value, 500),
    })),
    radii: theme.radii.slice(0, 40).map((r) => ({
      value: clampStr(r.value, 64),
      count: Math.max(1, Math.round(r.count)),
    })),
    shadows: theme.shadows.slice(0, 40).map((s) => ({
      value: clampStr(s.value, 500),
      count: Math.max(1, Math.round(s.count)),
    })),
    spacingSteps: theme.spacingSteps.slice(0, 60).map((sp) => ({
      value: clampStr(sp.value, 64),
      count: Math.max(1, Math.round(sp.count)),
    })),
    breakpoints: theme.breakpoints.slice(0, 40).map((b) => clampStr(b, 120)),
    colorScheme: theme.colorScheme,
    ...(clampOptionalStr(theme.themeColor, 64)
      ? { themeColor: clampOptionalStr(theme.themeColor, 64) }
      : {}),
    unreadableStylesheets: theme.unreadableStylesheets
      .filter((u) => u.length <= 2048)
      .slice(0, 100),
  };
}

/**
 * Splits sanitized items into chunks staying comfortably below MAX_MESSAGE_BYTES
 * and MAX_BATCH_ITEMS so massive feeds (e.g., Facebook) never drop a single item.
 */
export function chunkItemsForPort<T>(
  items: T[],
  maxBytes = 280 * 1024,
  maxCount = 180
): T[][] {
  if (items.length === 0) return [];
  const chunks: T[][] = [];
  let current: T[] = [];
  let currentBytes = 0;

  for (const item of items) {
    let size = 256;
    try {
      size = JSON.stringify(item).length + 2;
    } catch {
      continue;
    }
    if (size > maxBytes) {
      // Single item is extraordinarily large; push alone if within hard limit.
      if (current.length > 0) {
        chunks.push(current);
        current = [];
        currentBytes = 0;
      }
      if (size <= MAX_MESSAGE_BYTES - 16 * 1024) {
        chunks.push([item]);
      }
      continue;
    }
    if (current.length >= maxCount || currentBytes + size > maxBytes) {
      if (current.length > 0) chunks.push(current);
      current = [item];
      currentBytes = size;
    } else {
      current.push(item);
      currentBytes += size;
    }
  }
  if (current.length > 0) chunks.push(current);
  return chunks;
}

