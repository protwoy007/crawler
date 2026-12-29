import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildScopePreset,
  groupItemsByKind,
  isItemAllowedByScope,
  projectRunForExport,
  sortColors,
  sortFonts,
  sortItems,
} from '../../src/crawl/filtering';
import type { ColorRecord, FontRecord, Item, Run } from '../../src/types/models';

const sampleItems: Item[] = [
  { key: 'i1', kind: 'paragraph', order: 0, text: 'Zebra field observation.', seen: 1, wordCount: 3 },
  { key: 'i2', kind: 'heading', order: 1, level: 1, text: 'Alpha index', seen: 2, wordCount: 2 },
  { key: 'i3', kind: 'image', order: 2, text: 'Plate one', alt: 'Plate one', url: 'https://example.com/a.png', seen: 1, wordCount: 2 },
  { key: 'i4', kind: 'link', order: 3, text: 'Beta link with longer label here', url: 'https://example.com/b', seen: 4, wordCount: 6 },
];

const sampleColors: ColorRecord[] = [
  { hex: '#FFFFFF', roles: ['background'], uses: 10, areaShare: 0.6 },
  { hex: '#0C1219', roles: ['text'], uses: 25, areaShare: 0.15 },
  { hex: '#38BDF8', roles: ['accent'], uses: 4, areaShare: 0.25 },
];

const sampleFonts: FontRecord[] = [
  {
    family: 'Courier New',
    list: '"Courier New", monospace',
    weights: ['400'],
    sizes: ['13px'],
    lineHeights: ['1.4'],
    letterSpacings: ['0'],
    source: 'system',
    files: [],
  },
  {
    family: 'Atkinson Hyperlegible Next',
    list: '"Atkinson Hyperlegible Next", sans-serif',
    weights: ['400', '700'],
    sizes: ['12px', '14px', '18px', '24px'],
    lineHeights: ['1.5'],
    letterSpacings: ['0'],
    source: 'web',
    files: ['atkinson.woff2'],
  },
];

const sampleRun: Run = {
  id: 'run-1',
  tabId: 1,
  page: {
    title: 'Sample',
    url: 'https://example.com',
    host: 'example.com',
    description: '',
    language: 'en',
    openGraph: [],
    twitter: [],
    jsonLd: [],
  },
  startedAt: 1700000000000,
  status: 'done',
  stopReason: 'bottom',
  counts: {
    words: 13,
    images: 1,
    links: 1,
    colors: 3,
    fonts: 2,
    items: 4,
    screens: 2,
    redacted: 0,
  },
  theme: {
    cssVariables: [],
    radii: [],
    shadows: [],
    spacingSteps: [],
    breakpoints: [],
    colorScheme: 'dark',
    unreadableStylesheets: [],
  },
  items: sampleItems,
  colors: sampleColors,
  fonts: sampleFonts,
};

test('scope presets enable expected categories', () => {
  const content = buildScopePreset('content');
  assert.equal(content.heading, true);
  assert.equal(content.paragraph, true);
  assert.equal(content.image, false);
  assert.equal(content.colors, false);
  assert.equal(isItemAllowedByScope(sampleItems[0]!, content), true);
  assert.equal(isItemAllowedByScope(sampleItems[2]!, content), false);

  const design = buildScopePreset('design');
  assert.equal(design.colors, true);
  assert.equal(design.fonts, true);
  assert.equal(design.theme, true);
  assert.equal(design.paragraph, false);

  const media = buildScopePreset('media_links');
  assert.equal(media.image, true);
  assert.equal(media.link, true);
  assert.equal(media.heading, false);
});

test('sortItems handles all sort keys including pinned_first', () => {
  assert.deepEqual(
    sortItems(sampleItems, 'order').map((i) => i.key),
    ['i1', 'i2', 'i3', 'i4']
  );
  assert.deepEqual(
    sortItems(sampleItems, 'alpha_asc').map((i) => i.key),
    ['i2', 'i4', 'i3', 'i1']
  );
  assert.deepEqual(
    sortItems(sampleItems, 'alpha_desc').map((i) => i.key),
    ['i1', 'i3', 'i4', 'i2']
  );
  assert.deepEqual(
    sortItems(sampleItems, 'length_desc').map((i) => i.key)[0],
    'i4'
  );
  assert.deepEqual(
    sortItems(sampleItems, 'seen_desc').map((i) => i.key),
    ['i4', 'i2', 'i1', 'i3']
  );
  assert.deepEqual(
    sortItems(sampleItems, 'pinned_first', new Set(['i3'])).map((i) => i.key),
    ['i3', 'i1', 'i2', 'i4']
  );
});

test('sortColors and sortFonts order deterministically', () => {
  assert.deepEqual(
    sortColors(sampleColors, 'area_desc').map((c) => c.hex),
    ['#FFFFFF', '#38BDF8', '#0C1219']
  );
  assert.deepEqual(
    sortColors(sampleColors, 'uses_desc').map((c) => c.hex),
    ['#0C1219', '#FFFFFF', '#38BDF8']
  );
  assert.deepEqual(
    sortColors(sampleColors, 'light_asc').map((c) => c.hex),
    ['#0C1219', '#38BDF8', '#FFFFFF']
  );
  assert.deepEqual(
    sortColors(sampleColors, 'light_desc').map((c) => c.hex),
    ['#FFFFFF', '#38BDF8', '#0C1219']
  );
  assert.deepEqual(
    sortColors(sampleColors, 'hex_asc').map((c) => c.hex),
    ['#0C1219', '#38BDF8', '#FFFFFF']
  );

  assert.deepEqual(
    sortFonts(sampleFonts, 'name_asc').map((f) => f.family),
    ['Atkinson Hyperlegible Next', 'Courier New']
  );
  assert.deepEqual(
    sortFonts(sampleFonts, 'sizes_desc').map((f) => f.family),
    ['Atkinson Hyperlegible Next', 'Courier New']
  );
  assert.deepEqual(
    sortFonts(sampleFonts, 'source_web').map((f) => f.family),
    ['Atkinson Hyperlegible Next', 'Courier New']
  );
});

test('groupItemsByKind groups with human labels', () => {
  const groups = groupItemsByKind(sampleItems);
  assert.equal(groups.length, 4);
  assert.equal(groups[0]?.label, 'Paragraphs');
  assert.equal(groups[1]?.label, 'Headings');
});

test('projectRunForExport excludes unselected entries and recomputes counts', () => {
  const projected = projectRunForExport(
    sampleRun,
    new Set(['i3', 'i4']),
    new Set(['#38BDF8']),
    new Set(['Courier New'])
  );
  assert.equal(projected.items.length, 2);
  assert.equal(projected.colors.length, 2);
  assert.equal(projected.fonts.length, 1);
  assert.equal(projected.counts.words, 5);
  assert.equal(projected.counts.images, 0);
  assert.equal(projected.counts.links, 0);
  assert.equal(projected.counts.colors, 2);
  assert.equal(projected.counts.fonts, 1);
  assert.equal(projected.counts.items, 2);
});
