export type ItemKind =
  | 'heading'
  | 'paragraph'
  | 'list'
  | 'quote'
  | 'code'
  | 'caption'
  | 'table'
  | 'control'
  | 'link'
  | 'image'
  | 'background_image'
  | 'svg'
  | 'media';

export type ColorRole = 'text' | 'background' | 'border' | 'accent';

export type RunStatus =
  | 'idle'
  | 'asking'
  | 'restricted'
  | 'collecting'
  | 'paused'
  | 'done'
  | 'stopped'
  | 'limit_reached'
  | 'error';

export type StopReason =
  | 'bottom'
  | 'max_screens'
  | 'max_time'
  | 'max_items'
  | 'user_stop'
  | 'route_change'
  | 'error';

export type SpeedPreset = 'calm' | 'normal' | 'fast' | 'turbo';
export type ThemePreference = 'system' | 'light' | 'dark';

export interface Item {
  key: string;
  kind: ItemKind;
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
  /** Ephemeral DOM box during live collection only (never required in storage). */
  rect?: { x: number; y: number; width: number; height: number };
  /** Internal opaque token for Show on page highlight (no DOM mutation). */
  tokenId?: string;
}

export interface ColorRecord {
  hex: string;
  roles: ColorRole[];
  uses: number;
  areaShare: number;
  oklab?: [number, number, number];
}

export interface FontRecord {
  family: string;
  list: string;
  weights: string[];
  sizes: string[];
  lineHeights: string[];
  letterSpacings: string[];
  source: 'web' | 'system';
  files: string[];
}

export interface ThemeData {
  cssVariables: Array<{ name: string; value: string }>;
  radii: Array<{ value: string; count: number }>;
  shadows: Array<{ value: string; count: number }>;
  spacingSteps: Array<{ value: string; count: number }>;
  breakpoints: string[];
  colorScheme: 'light' | 'dark' | 'both' | 'unknown';
  themeColor?: string;
  unreadableStylesheets: string[];
}

export interface PageInfo {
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
}

export interface RunCounts {
  words: number;
  images: number;
  links: number;
  colors: number;
  fonts: number;
  items: number;
  screens: number;
  redacted: number;
}

export interface Run {
  id: string;
  tabId: number | string;
  fixtureId?: string;
  page: PageInfo;
  startedAt: number;
  endedAt?: number;
  status: RunStatus;
  stopReason?: StopReason;
  counts: RunCounts;
  theme: ThemeData;
  items: Item[];
  colors: ColorRecord[];
  fonts: FontRecord[];
  errorMessage?: string;
}

export interface CollectionScope {
  heading: boolean;
  paragraph: boolean;
  list: boolean;
  quote: boolean;
  code: boolean;
  caption: boolean;
  table: boolean;
  control: boolean;
  link: boolean;
  image: boolean;
  background_image: boolean;
  svg: boolean;
  media: boolean;
  colors: boolean;
  fonts: boolean;
  theme: boolean;
  pageMeta: boolean;
}

export const DEFAULT_COLLECTION_SCOPE: CollectionScope = {
  heading: true,
  paragraph: true,
  list: true,
  quote: true,
  code: true,
  caption: true,
  table: true,
  control: true,
  link: true,
  image: true,
  background_image: true,
  svg: true,
  media: true,
  colors: true,
  fonts: true,
  theme: true,
  pageMeta: true,
};

export interface ExportFileSelection {
  markdown: boolean;
  json: boolean;
  themeCss: boolean;
  itemsCsv: boolean;
  colorsCsv: boolean;
  fontsCsv: boolean;
}

export const DEFAULT_EXPORT_SELECTION: ExportFileSelection = {
  markdown: true,
  json: true,
  themeCss: true,
  itemsCsv: true,
  colorsCsv: true,
  fontsCsv: true,
};

export interface Settings {
  speed: SpeedPreset;
  maxScreens: number;
  maxMinutes: number;
  maxItems: number;
  theme: ThemePreference;
  collectionScope: CollectionScope;
  /** Keep scrolling & collecting across SPA route, hash, query, and same-origin page changes. */
  followRouteChanges: boolean;
  /** Re-discover scroll containers and nudge slow infinite-scroll sentinels before finishing. */
  autoExpandScroll: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  speed: 'normal',
  maxScreens: 60,
  maxMinutes: 3,
  maxItems: 10000,
  theme: 'dark',
  collectionScope: DEFAULT_COLLECTION_SCOPE,
  followRouteChanges: true,
  autoExpandScroll: true,
};

export interface CrawlLimits {
  maxScreens: number;
  maxDurationMs: number;
  maxItems: number;
}

export type FixtureId =
  | 'light-article'
  | 'dark-editorial'
  | 'infinite-scroll'
  | 'virtualized-list'
  | 'inner-scroll'
  | 'shadow-dom'
  | 'form-secrets'
  | 'hostile-strings'
  | 'restricted-page';

export interface TargetCandidate {
  key: string;
  kind: ItemKind;
  label: string;
  rect: { x: number; y: number; width: number; height: number };
  color?: string;
  thumbnailUrl?: string;
  bundleType: 'text' | 'image' | 'color' | 'font' | 'link';
}
