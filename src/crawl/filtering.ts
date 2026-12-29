import { relativeLuminance } from './color';
import type {
  CollectionScope,
  ColorRecord,
  FontRecord,
  Item,
  ItemKind,
  Run,
} from '../types/models';
import { DEFAULT_COLLECTION_SCOPE } from '../types/models';

export type ItemSortKey =
  | 'order'
  | 'alpha_asc'
  | 'alpha_desc'
  | 'kind'
  | 'length_desc'
  | 'seen_desc'
  | 'pinned_first';

export type ColorSortKey = 'area_desc' | 'uses_desc' | 'light_asc' | 'light_desc' | 'hex_asc';
export type FontSortKey = 'name_asc' | 'sizes_desc' | 'source_web';

export type ScopePresetId = 'all' | 'content' | 'design' | 'media_links';

export function buildScopePreset(preset: ScopePresetId): CollectionScope {
  if (preset === 'all') {
    return { ...DEFAULT_COLLECTION_SCOPE };
  }
  if (preset === 'content') {
    return {
      heading: true,
      paragraph: true,
      list: true,
      quote: true,
      code: true,
      caption: true,
      table: true,
      control: false,
      link: false,
      image: false,
      background_image: false,
      svg: false,
      media: false,
      colors: false,
      fonts: false,
      theme: false,
      pageMeta: true,
    };
  }
  if (preset === 'design') {
    return {
      heading: false,
      paragraph: false,
      list: false,
      quote: false,
      code: false,
      caption: false,
      table: false,
      control: false,
      link: false,
      image: false,
      background_image: true,
      svg: true,
      media: false,
      colors: true,
      fonts: true,
      theme: true,
      pageMeta: false,
    };
  }
  return {
    heading: false,
    paragraph: false,
    list: false,
    quote: false,
    code: false,
    caption: false,
    table: false,
    control: false,
    link: true,
    image: true,
    background_image: true,
    svg: true,
    media: true,
    colors: false,
    fonts: false,
    theme: false,
    pageMeta: true,
  };
}

export function isItemAllowedByScope(item: Item, scope: CollectionScope): boolean {
  return Boolean(scope[item.kind]);
}

export function sortItems(
  items: Item[],
  sortBy: ItemSortKey,
  pinnedKeys: Set<string> = new Set()
): Item[] {
  const copy = [...items];
  copy.sort((a, b) => {
    if (sortBy === 'pinned_first') {
      const pa = pinnedKeys.has(a.key) ? 0 : 1;
      const pb = pinnedKeys.has(b.key) ? 0 : 1;
      if (pa !== pb) return pa - pb;
      return a.order - b.order;
    }
    switch (sortBy) {
      case 'alpha_asc':
        return a.text.localeCompare(b.text);
      case 'alpha_desc':
        return b.text.localeCompare(a.text);
      case 'kind':
        return a.kind.localeCompare(b.kind) || a.order - b.order;
      case 'length_desc':
        return b.text.length - a.text.length || a.order - b.order;
      case 'seen_desc':
        return b.seen - a.seen || a.order - b.order;
      case 'order':
      default:
        return a.order - b.order;
    }
  });
  return copy;
}

export function sortColors(colors: ColorRecord[], sortBy: ColorSortKey): ColorRecord[] {
  const copy = [...colors];
  copy.sort((a, b) => {
    switch (sortBy) {
      case 'uses_desc':
        return b.uses - a.uses || b.areaShare - a.areaShare;
      case 'light_asc':
        return relativeLuminance(a.hex) - relativeLuminance(b.hex);
      case 'light_desc':
        return relativeLuminance(b.hex) - relativeLuminance(a.hex);
      case 'hex_asc':
        return a.hex.localeCompare(b.hex);
      case 'area_desc':
      default:
        return b.areaShare - a.areaShare || b.uses - a.uses;
    }
  });
  return copy;
}

export function sortFonts(fonts: FontRecord[], sortBy: FontSortKey): FontRecord[] {
  const copy = [...fonts];
  copy.sort((a, b) => {
    switch (sortBy) {
      case 'sizes_desc':
        return b.sizes.length - a.sizes.length || a.family.localeCompare(b.family);
      case 'source_web':
        if (a.source !== b.source) return a.source === 'web' ? -1 : 1;
        return a.family.localeCompare(b.family);
      case 'name_asc':
      default:
        return a.family.localeCompare(b.family);
    }
  });
  return copy;
}

export interface ItemGroup {
  kind: ItemKind;
  label: string;
  items: Item[];
}

export const ITEM_KIND_LABELS: Record<ItemKind, string> = {
  heading: 'Headings',
  paragraph: 'Paragraphs',
  list: 'List items',
  quote: 'Quotes',
  code: 'Code blocks',
  caption: 'Captions',
  table: 'Tables',
  control: 'Controls',
  link: 'Links',
  image: 'Images',
  background_image: 'Background images',
  svg: 'Inline SVGs',
  media: 'Video & audio',
};

export function groupItemsByKind(items: Item[]): ItemGroup[] {
  const map = new Map<ItemKind, Item[]>();
  for (const item of items) {
    const arr = map.get(item.kind);
    if (arr) {
      arr.push(item);
    } else {
      map.set(item.kind, [item]);
    }
  }
  return Array.from(map.entries()).map(([kind, groupItems]) => ({
    kind,
    label: ITEM_KIND_LABELS[kind],
    items: groupItems,
  }));
}

/**
 * Builds a filtered copy of a Run containing only user-selected (non-excluded)
 * items, colors, and fonts for clean selective exports.
 */
export function projectRunForExport(
  run: Run,
  excludedItems: Set<string>,
  excludedColors: Set<string>,
  excludedFonts: Set<string>
): Run {
  const items = run.items.filter((it) => !excludedItems.has(it.key));
  const colors = run.colors.filter((c) => !excludedColors.has(c.hex));
  const fonts = run.fonts.filter((f) => !excludedFonts.has(f.family));

  let words = 0;
  let images = 0;
  let links = 0;
  for (const item of items) {
    words += item.wordCount ?? 0;
    if (item.kind === 'image' || item.kind === 'background_image' || item.kind === 'svg') {
      images += 1;
    }
    if (item.kind === 'link') links += 1;
  }

  return {
    ...run,
    items,
    colors,
    fonts,
    counts: {
      ...run.counts,
      words,
      images,
      links,
      colors: colors.length,
      fonts: fonts.length,
      items: items.length,
    },
  };
}
