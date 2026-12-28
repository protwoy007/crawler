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
