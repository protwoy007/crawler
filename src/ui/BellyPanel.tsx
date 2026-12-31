import React, { useMemo, useRef, useState } from 'react';
import { describeStopReason } from '../crawl/dedup';
import {
  buildScopePreset,
  groupItemsByKind,
  ITEM_KIND_LABELS,
  projectRunForExport,
  sortColors,
  sortFonts,
  sortItems,
  type ColorSortKey,
  type FontSortKey,
  type ItemSortKey,
  type ScopePresetId,
} from '../crawl/filtering';
import {
  buildPlainTextCopy,
  triggerCsvDownload,
  triggerJsonDownload,
  triggerMarkdownDownload,
  triggerZipDownload,
} from '../export/exporters';
import { isSafeImageUrl, isSafeLinkUrl } from '../security/urls';
import {
  DEFAULT_EXPORT_SELECTION,
  type CollectionScope,
  type ExportFileSelection,
  type Item,
  type ItemKind,
  type Run,
  type Settings,
  type SpeedPreset,
  type ThemePreference,
} from '../types/models';
import {
  CloseIcon,
  CopyIcon,
  DownloadIcon,
  FilterIcon,
  HistoryIcon,
  LocateIcon,
  PinIcon,
  SettingsIcon,
  SpecimenBadgeGlyph,
  Glyph, SpiderMark,
} from './Icons';

export type BellyTab =
  | 'everything'
  | 'text'
  | 'images'
  | 'links'
  | 'colors'
  | 'type'
  | 'theme'
  | 'page';

type VisibilityFilter = 'all' | 'selected' | 'excluded';

const TABS: Array<{ id: BellyTab; label: string }> = [
  { id: 'everything', label: 'Everything' },
  { id: 'text', label: 'Text' },
  { id: 'images', label: 'Images' },
  { id: 'links', label: 'Links' },
  { id: 'colors', label: 'Colors' },
  { id: 'type', label: 'Type' },
  { id: 'theme', label: 'Theme' },
  { id: 'page', label: 'Page' },
];

const TEXT_KINDS = new Set<ItemKind>([
  'heading',
  'paragraph',
  'list',
  'quote',
  'code',
  'caption',
  'table',
  'control',
]);

const MEDIA_KINDS = new Set<ItemKind>(['image', 'background_image', 'svg', 'media']);

const SCOPE_FIELDS: Array<{ key: keyof CollectionScope; label: string }> = [
  { key: 'heading', label: 'Headings' },
  { key: 'paragraph', label: 'Paragraphs' },
  { key: 'list', label: 'Lists' },
  { key: 'quote', label: 'Quotes' },
  { key: 'code', label: 'Code' },
  { key: 'caption', label: 'Captions' },
  { key: 'table', label: 'Tables' },
  { key: 'control', label: 'Controls' },
  { key: 'link', label: 'Links' },
  { key: 'image', label: 'Images' },
  { key: 'background_image', label: 'Bg images' },
  { key: 'svg', label: 'SVGs' },
  { key: 'media', label: 'Video/audio' },
  { key: 'colors', label: 'Colors' },
  { key: 'fonts', label: 'Fonts' },
  { key: 'theme', label: 'Theme CSS' },
  { key: 'pageMeta', label: 'Page meta' },
];

const EXPORT_FILES: Array<{ key: keyof ExportFileSelection; label: string }> = [
  { key: 'markdown', label: 'page.md' },
  { key: 'json', label: 'data.json' },
  { key: 'themeCss', label: 'theme.css' },
  { key: 'itemsCsv', label: 'items.csv' },
  { key: 'colorsCsv', label: 'colors.csv' },
  { key: 'fontsCsv', label: 'fonts.csv' },
];

export interface BellyPanelProps {
  run: Run | null;
  history: Run[];
  settings: Settings;
  restrictedMessage: string | null;
  askPrompt: { reasons: string[]; pageTitle: string } | null;
  onAskDecision: (approved: boolean) => void;
  onShowOnPage: (item: Item) => void;
  onSelectHistoryRun: (run: Run) => void;
  onDeleteRun: (id: string) => void;
  onClearHistory: () => void;
  onSettingsChange: (next: Settings) => void;
  onStop: () => void;
  onStart: () => void;
}

function transitionTab(update: () => void): void {
  const doc = document as Document & { startViewTransition?: (cb: () => void) => void };
  if (typeof doc.startViewTransition === 'function') {
    doc.startViewTransition(update);
  } else {
    update();
  }
}

function ScopeControls({
  scope,
  onChange,
}: {
  scope: CollectionScope;
  onChange: (next: CollectionScope) => void;
}) {
  const applyPreset = (preset: ScopePresetId) => {
    onChange(buildScopePreset(preset));
  };

  return (
    <>
      <div className="dl-scope-presets" role="group" aria-label="Scope presets">
        <button type="button" className="dl-chip-btn" onClick={() => applyPreset('all')}>
          All
        </button>
        <button type="button" className="dl-chip-btn" onClick={() => applyPreset('content')}>
          Content only
        </button>
        <button type="button" className="dl-chip-btn" onClick={() => applyPreset('design')}>
          Design only
        </button>
        <button type="button" className="dl-chip-btn" onClick={() => applyPreset('media_links')}>
          Media &amp; links
        </button>
      </div>
      <div className="dl-scope-grid">
        {SCOPE_FIELDS.map(({ key, label }) => (
          <label key={key} className="dl-scope-item">
            <input
              type="checkbox"
              checked={scope[key]}
              onChange={(e) => onChange({ ...scope, [key]: e.target.checked })}
            />
            <span>{label}</span>
          </label>
        ))}
      </div>
    </>
  );
}

export function BellyPanel(props: BellyPanelProps) {
  const {
    run,
    history,
    settings,
    restrictedMessage,
    askPrompt,
    onAskDecision,
    onShowOnPage,
    onSelectHistoryRun,
    onDeleteRun,
    onClearHistory,
    onSettingsChange,
    onStop,
    onStart,
  } = props;

  const [tab, setTab] = useState<BellyTab>('everything');
  const [search, setSearch] = useState('');
  const [drawerMode, setDrawerMode] = useState<'run' | 'history' | 'settings'>('run');
  const [showScope, setShowScope] = useState(false);
  const [showExport, setShowExport] = useState(false);

  const [itemSort, setItemSort] = useState<ItemSortKey>('order');
  const [colorSort, setColorSort] = useState<ColorSortKey>('area_desc');
  const [fontSort, setFontSort] = useState<FontSortKey>('name_asc');
  const [groupByKind, setGroupByKind] = useState(false);
  const [kindFilter, setKindFilter] = useState<ItemKind | 'all'>('all');
  const [visibilityFilter, setVisibilityFilter] = useState<VisibilityFilter>('all');

  const [excludedByRun, setExcludedByRun] = useState<{
    runId: string | null;
    items: Set<string>;
    colors: Set<string>;
    fonts: Set<string>;
    pinned: Set<string>;
  }>({
    runId: null,
    items: new Set(),
    colors: new Set(),
    fonts: new Set(),
    pinned: new Set(),
  });

  const [expandedKey, setExpandedKey] = useState<string | null>(null);
  const [exportSelection, setExportSelection] =
    useState<ExportFileSelection>(DEFAULT_EXPORT_SELECTION);
  const [notice, setNotice] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const userScrolledUpRef = useRef(false);

  // Reset per-run selection sets automatically when switching to a different run ID.
  const activeRunId = run?.id ?? null;
  const activeSets =
    excludedByRun.runId === activeRunId
      ? excludedByRun
      : {
          runId: activeRunId,
          items: new Set<string>(),
          colors: new Set<string>(),
          fonts: new Set<string>(),
          pinned: new Set<string>(),
        };

  const excludedItems = activeSets.items;
  const excludedColors = activeSets.colors;
  const excludedFonts = activeSets.fonts;
  const pinnedItems = activeSets.pinned;

  const updateSets = (
    updater: (prev: {
      items: Set<string>;
      colors: Set<string>;
      fonts: Set<string>;
      pinned: Set<string>;
    }) => {
      items: Set<string>;
      colors: Set<string>;
      fonts: Set<string>;
      pinned: Set<string>;
    }
  ) => {
    setExcludedByRun((current) => {
      const base =
        current.runId === activeRunId
          ? {
              items: current.items,
              colors: current.colors,
              fonts: current.fonts,
              pinned: current.pinned,
            }
          : {
              items: new Set<string>(),
              colors: new Set<string>(),
              fonts: new Set<string>(),
              pinned: new Set<string>(),
            };
      return { runId: activeRunId, ...updater(base) };
    });
  };

  const flashNotice = (msg: string) => {
    setNotice(msg);
    setTimeout(() => {
      setNotice((prev) => (prev === msg ? null : prev));
    }, 2400);
  };

  const handleScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    userScrolledUpRef.current = distanceFromBottom > 48;
  };

  const query = search.trim().toLowerCase();

  // Compute run projection containing only non-excluded specimens for live counts & selective exports.
  const projectedRun = useMemo(() => {
    if (!run) return null;
    return projectRunForExport(run, excludedItems, excludedColors, excludedFonts);
  }, [run, excludedItems, excludedColors, excludedFonts]);

  // Base items belonging to current category tab (before sub-kind/search/visibility filter).
  const tabBaseItems = useMemo(() => {
    if (!run) return [];
    return run.items.filter((item) => {
      if (tab === 'text') return TEXT_KINDS.has(item.kind);
      if (tab === 'images') return MEDIA_KINDS.has(item.kind);
      if (tab === 'links') return item.kind === 'link';
      return true;
    });
  }, [run, tab]);

  // Sub-kind counts available inside the current tab for quick chip filtering.
  const availableKindCounts = useMemo(() => {
    const map = new Map<ItemKind, number>();
    for (const item of tabBaseItems) {
      map.set(item.kind, (map.get(item.kind) ?? 0) + 1);
    }
    return Array.from(map.entries());
  }, [tabBaseItems]);

  const effectiveKindFilter: ItemKind | 'all' =
    kindFilter !== 'all' && availableKindCounts.some(([k]) => k === kindFilter)
      ? kindFilter
      : 'all';

  const visibleItems = useMemo(() => {
    const filtered = tabBaseItems.filter((item) => {
      if (effectiveKindFilter !== 'all' && item.kind !== effectiveKindFilter) return false;
      const isExcluded = excludedItems.has(item.key);
      if (visibilityFilter === 'selected' && isExcluded) return false;
      if (visibilityFilter === 'excluded' && !isExcluded) return false;

      if (!query) return true;
      return (
        item.text.toLowerCase().includes(query) ||
        (item.url ?? '').toLowerCase().includes(query) ||
        (item.alt ?? '').toLowerCase().includes(query) ||
        item.kind.toLowerCase().includes(query) ||
        (item.selector ?? '').toLowerCase().includes(query)
      );
    });
    return sortItems(filtered, itemSort, pinnedItems);
  }, [tabBaseItems, effectiveKindFilter, excludedItems, visibilityFilter, query, itemSort, pinnedItems]);

  const groupedVisibleItems = useMemo(() => {
    if (!groupByKind) return [];
    return groupItemsByKind(visibleItems);
  }, [groupByKind, visibleItems]);

  const visibleColors = useMemo(() => {
    if (!run) return [];
    const filtered = run.colors.filter((c) => {
      const isExcluded = excludedColors.has(c.hex);
      if (visibilityFilter === 'selected' && isExcluded) return false;
      if (visibilityFilter === 'excluded' && !isExcluded) return false;
      if (!query) return true;
      return (
        c.hex.toLowerCase().includes(query) || c.roles.some((r) => r.toLowerCase().includes(query))
      );
    });
    return sortColors(filtered, colorSort);
  }, [run, excludedColors, visibilityFilter, query, colorSort]);

  const visibleFonts = useMemo(() => {
    if (!run) return [];
    const filtered = run.fonts.filter((f) => {
      const isExcluded = excludedFonts.has(f.family);
      if (visibilityFilter === 'selected' && isExcluded) return false;
      if (visibilityFilter === 'excluded' && !isExcluded) return false;
      if (!query) return true;
      return (
        f.family.toLowerCase().includes(query) ||
        f.source.toLowerCase().includes(query) ||
        f.weights.some((w) => w.includes(query))
      );
    });
    return sortFonts(filtered, fontSort);
  }, [run, excludedFonts, visibilityFilter, query, fontSort]);

  const isItemTab = tab === 'everything' || tab === 'text' || tab === 'images' || tab === 'links';
  const totalExcludedCount = excludedItems.size + excludedColors.size + excludedFonts.size;

  const bulkStats = useMemo(() => {
    if (tab === 'colors') {
      const selected = visibleColors.filter((c) => !excludedColors.has(c.hex)).length;
      return { selected, total: visibleColors.length };
    }
    if (tab === 'type') {
      const selected = visibleFonts.filter((f) => !excludedFonts.has(f.family)).length;
      return { selected, total: visibleFonts.length };
    }
    const selected = visibleItems.filter((it) => !excludedItems.has(it.key)).length;
    return { selected, total: visibleItems.length };
  }, [tab, visibleColors, visibleFonts, visibleItems, excludedColors, excludedFonts, excludedItems]);

  const handleBulkAction = (mode: 'all' | 'none' | 'invert' | 'reset') => {
    if (mode === 'reset') {
      updateSets((prev) => ({
        ...prev,
        items: new Set(),
        colors: new Set(),
        fonts: new Set(),
      }));
      flashNotice('Restored all excluded entries');
      return;
    }

    if (tab === 'colors') {
      updateSets((prev) => {
        const next = new Set(prev.colors);
        for (const c of visibleColors) {
          if (mode === 'all') next.delete(c.hex);
          else if (mode === 'none') next.add(c.hex);
          else if (next.has(c.hex)) next.delete(c.hex);
          else next.add(c.hex);
        }
        return { ...prev, colors: next };
      });
      return;
    }

    if (tab === 'type') {
      updateSets((prev) => {
        const next = new Set(prev.fonts);
        for (const f of visibleFonts) {
          if (mode === 'all') next.delete(f.family);
          else if (mode === 'none') next.add(f.family);
          else if (next.has(f.family)) next.delete(f.family);
          else next.add(f.family);
        }
        return { ...prev, fonts: next };
      });
      return;
    }

    updateSets((prev) => {
      const next = new Set(prev.items);
      for (const item of visibleItems) {
        if (mode === 'all') next.delete(item.key);
        else if (mode === 'none') next.add(item.key);
        else if (next.has(item.key)) next.delete(item.key);
        else next.add(item.key);
      }
      return { ...prev, items: next };
    });
  };

  const toggleItemExcluded = (key: string) => {
    updateSets((prev) => {
      const next = new Set(prev.items);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return { ...prev, items: next };
    });
  };

  const toggleItemPinned = (key: string) => {
    updateSets((prev) => {
      const next = new Set(prev.pinned);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return { ...prev, pinned: next };
    });
  };

  const toggleColorExcluded = (hex: string) => {
    updateSets((prev) => {
      const next = new Set(prev.colors);
      if (next.has(hex)) next.delete(hex);
      else next.add(hex);
      return { ...prev, colors: next };
    });
  };

  const toggleFontExcluded = (family: string) => {
    updateSets((prev) => {
      const next = new Set(prev.fonts);
      if (next.has(family)) next.delete(family);
      else next.add(family);
      return { ...prev, fonts: next };
    });
  };

  const copyString = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      flashNotice(`Copied ${label}`);
    } catch {
      flashNotice('Clipboard unavailable');
    }
  };

  const handleCopyText = async () => {
    if (!projectedRun) return;
    await copyString(buildPlainTextCopy(projectedRun), `${projectedRun.counts.items} items`);
  };

  const anyZipFileSelected = Object.values(exportSelection).some(Boolean);

  const handleSaveZip = () => {
    if (!projectedRun || !anyZipFileSelected) return;
    triggerZipDownload(projectedRun, exportSelection);
    flashNotice(`Saved ZIP (${projectedRun.counts.items} items)`);
  };

  const handleSaveJson = () => {
    if (!projectedRun) return;
    triggerJsonDownload(projectedRun);
    flashNotice(`Saved JSON (${projectedRun.counts.items} items)`);
  };

  const handleSaveMarkdown = () => {
    if (!projectedRun) return;
    triggerMarkdownDownload(projectedRun);
    flashNotice(`Saved Markdown (${projectedRun.counts.items} items)`);
  };

  const handleSaveCsv = () => {
    if (!projectedRun) return;
    triggerCsvDownload(projectedRun);
    flashNotice(`Saved CSV (${projectedRun.counts.items} items)`);
  };

  const handleScopeChange = (nextScope: CollectionScope) => {
    onSettingsChange({ ...settings, collectionScope: nextScope });
  };

  const activeScopeCount = Object.values(settings.collectionScope).filter(Boolean).length;

  const statusLine = run
    ? run.status === 'collecting'
      ? `Collecting · screen ${run.counts.screens}`
      : run.status === 'done'
      ? `Done · ${run.counts.screens} ${run.counts.screens === 1 ? 'screen' : 'screens'}`
      : run.status === 'stopped' || run.status === 'limit_reached'
      ? describeStopReason(run.stopReason)
      : run.status === 'error'
      ? run.errorMessage || 'Stopped after an error'
      : 'Ready'
    : 'Ready';

  const renderItemRow = (item: Item) => {
    const isExcluded = excludedItems.has(item.key);
    const isPinned = pinnedItems.has(item.key);
    const isExpanded = expandedKey === item.key;
    const hasSafeImg =
      (item.kind === 'image' || item.kind === 'background_image') &&
      Boolean(item.url) &&
      isSafeImageUrl(item.url!);

    const previewText =
      item.kind === 'svg'
        ? `${item.alt || 'Inline SVG'} (${item.text.length} chars)`
        : item.text.length > 160
        ? `${item.text.slice(0, item.text.lastIndexOf(' ', 160) > 80 ? item.text.lastIndexOf(' ', 160) : 160)}…`
        : item.text || item.alt || item.kind;

    return (
      <li
        key={item.key}
        className="dl-data-row"
        data-excluded={isExcluded ? 'true' : undefined}
        data-pinned={isPinned ? 'true' : undefined}
      >
        <div className="dl-data-row-main">
          <input
            type="checkbox"
            className="dl-check"
            checked={!isExcluded}
            aria-label={`Include ${item.kind}: ${previewText.slice(0, 48)}`}
            onChange={() => toggleItemExcluded(item.key)}
          />

          <span className="dl-row-kind">
            {item.kind === 'heading' ? (
              `H${item.level ?? 2}`
            ) : (
              <SpecimenBadgeGlyph kind={item.kind} />
            )}
          </span>

          <button
            type="button"
            className="dl-row-content-btn"
            aria-expanded={isExpanded}
            onClick={() => setExpandedKey(isExpanded ? null : item.key)}
          >
            {hasSafeImg ? (
              <span style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                <img
                  src={item.url}
                  alt={item.alt || ''}
                  className="dl-thumb"
                  referrerPolicy="no-referrer"
                  style={{ flexShrink: 0 }}
                />
                <span style={{ minWidth: 0 }}>
                  <span className="dl-row-body" style={{ display: 'block' }}>
                    {item.alt || item.text || 'Image'}
                  </span>
                  {item.size && (
                    <span className="dl-row-sub dl-row-mono" style={{ display: 'block' }}>
                      {item.size.width} × {item.size.height}
                      {item.seen > 1 ? ` · ×${item.seen}` : ''}
                    </span>
                  )}
                </span>
              </span>
            ) : (
              <>
                <span
                  className={
                    item.kind === 'code' || item.kind === 'svg'
                      ? 'dl-row-body dl-row-mono'
                      : 'dl-row-body'
                  }
                  style={{ display: 'block' }}
                >
                  {previewText}
                </span>
                <span className="dl-row-sub dl-row-mono" style={{ display: 'block' }}>
                  {item.url && isSafeLinkUrl(item.url) ? item.url : `#${item.order + 1}`}
                  {item.seen > 1 ? ` · ×${item.seen}` : ''}
                  {item.text.length > 0 && item.kind !== 'link' ? ` · ${item.text.length}ch` : ''}
                </span>
              </>
            )}
          </button>

          <div className="dl-row-tools">
            <button
              type="button"
              className="dl-mini-btn"
              data-active={isPinned ? 'true' : undefined}
              title={isPinned ? 'Unpin' : 'Pin'}
              aria-label={isPinned ? 'Unpin item' : 'Pin item'}
              onClick={() => toggleItemPinned(item.key)}
            >
              <PinIcon filled={isPinned} />
            </button>
            <button
              type="button"
              className="dl-mini-btn"
              title="Show on page"
              aria-label="Show on page"
              onClick={() => onShowOnPage(item)}
            >
              <LocateIcon />
            </button>
            <button
              type="button"
              className="dl-mini-btn"
              title="Copy text"
              aria-label="Copy item text"
              onClick={() => void copyString(item.url && item.kind === 'link' ? `${item.text} — ${item.url}` : item.text, item.kind)}
            >
              <CopyIcon />
            </button>
          </div>
        </div>

        {isExpanded && (
          <div className="dl-inspector" role="region" aria-label="Item inspector">
            {hasSafeImg && (
              <img
                src={item.url}
                alt={item.alt || ''}
                referrerPolicy="no-referrer"
                style={{
                  maxWidth: '100%',
                  maxHeight: 160,
                  objectFit: 'contain',
                  borderRadius: 4,
                  border: '1px solid var(--hairline)',
                  background: 'var(--tray)',
                }}
              />
            )}

            {item.kind === 'table' && item.rows && item.rows.length > 0 ? (
              <div style={{ overflowX: 'auto' }}>
                <table className="dl-inspector-table">
                  <thead>
                    <tr>
                      {item.rows[0]!.map((cell, ci) => (
                        <th key={ci}>{cell}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {item.rows.slice(1).map((row, ri) => (
                      <tr key={ri}>
                        {row.map((cell, ci) => (
                          <td key={ci}>{cell}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              item.text && (
                <div
                  className={
                    item.kind === 'code' || item.kind === 'svg'
                      ? 'dl-inspector-full dl-row-mono'
                      : 'dl-inspector-full'
                  }
                >
                  {item.text}
                </div>
              )
            )}

            <div className="dl-inspector-meta">
              <span>kind:{item.kind}</span>
              <span>order:#{item.order + 1}</span>
              <span>seen:×{item.seen}</span>
              {item.size && (
                <span>
                  size:{item.size.width}×{item.size.height}
                </span>
              )}
              {item.alt && <span>alt:{item.alt}</span>}
              {item.selector && <span>sel:{item.selector}</span>}
            </div>

            {item.url && isSafeLinkUrl(item.url) && (
              <div className="dl-row-sub dl-row-mono">{item.url}</div>
            )}

            <div className="dl-inspector-actions">
              <button
                type="button"
                className="dl-secondary-btn"
                onClick={() => onShowOnPage(item)}
              >
                <LocateIcon size={16} /><span className="dl-sr">Show on page</span>
                
              </button>
              <button
                type="button"
                className="dl-secondary-btn"
                onClick={() =>
                  void copyString(
                    item.url ? `${item.text || item.alt || ''}\n${item.url}`.trim() : item.text,
                    'value'
                  )
                }
              >
                <CopyIcon size={16} /><span className="dl-sr">Copy</span>
                
              </button>
              <button
                type="button"
                className="dl-secondary-btn"
                onClick={() => toggleItemExcluded(item.key)}
              >
                <Glyph name={isExcluded ? 'undo' : 'hide'} /><span className="dl-sr">{isExcluded ? 'Restore' : 'Exclude'}</span>
              </button>
            </div>
          </div>
        )}
      </li>
    );
  };

  const displayCounts = projectedRun?.counts ?? run?.counts;

  return (
    <aside className="dl-belly" aria-label="Dragline data control console">
      <div className="dl-belly-head">
        <div className="dl-belly-page-row">
          <div className="dl-belly-title-wrap">
            {run?.page.favicon && isSafeImageUrl(run.page.favicon) ? (
              <img
                src={run.page.favicon}
                alt=""
                className="dl-favicon"
                referrerPolicy="no-referrer"
              />
            ) : (
              <span className="dl-favicon-fallback">
                <SpiderMark size={15} />
              </span>
            )}
            <div style={{ minWidth: 0 }}>
              <h2 className="dl-belly-title">
                {drawerMode === 'history'
                  ? 'Past runs'
                  : drawerMode === 'settings'
                  ? 'Settings'
                  : run?.page.title || 'Belly Console'}
              </h2>
              {drawerMode === 'run' && run ? (
                <>
                  <p className="dl-belly-host">{run.page.host}</p>
                  <p className="dl-belly-status" data-status={run.status} aria-live="polite">
                    {statusLine}
                    {run.counts.redacted > 0
                      ? ` · ${run.counts.redacted} ${run.counts.redacted === 1 ? 'secret' : 'secrets'} removed`
                      : ''}
                    {totalExcludedCount > 0 ? ` · ${totalExcludedCount} excluded` : ''}
                  </p>
                </>
              ) : (
                <p className="dl-belly-host">
                  {activeScopeCount}/{SCOPE_FIELDS.length} types enabled · Local only
                </p>
              )}
            </div>
          </div>

          <div className="dl-icon-actions">
            <button
              type="button"
              className="dl-icon-btn"
              title={`Collection scope (${activeScopeCount}/${SCOPE_FIELDS.length})`}
              aria-label="Collection scope"
              aria-pressed={showScope && drawerMode === 'run'}
              onClick={() => {
                setDrawerMode('run');
                setShowScope((v) => !v);
              }}
            >
              <FilterIcon />
            </button>
            <button
              type="button"
              className="dl-icon-btn"
              title="Past runs"
              aria-label="Past runs"
              aria-pressed={drawerMode === 'history'}
              onClick={() => setDrawerMode((m) => (m === 'history' ? 'run' : 'history'))}
            >
              <HistoryIcon />
            </button>
            <button
              type="button"
              className="dl-icon-btn"
              title="Settings"
              aria-label="Settings"
              aria-pressed={drawerMode === 'settings'}
              onClick={() => setDrawerMode((m) => (m === 'settings' ? 'run' : 'settings'))}
            >
              <SettingsIcon />
            </button>
            {drawerMode !== 'run' && (
              <button
                type="button"
                className="dl-icon-btn"
                title="Back to current run"
                aria-label="Back to current run"
                onClick={() => setDrawerMode('run')}
              >
                <CloseIcon />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* COLLAPSIBLE COLLECTOR SCOPE PANEL */}
      {drawerMode === 'run' && showScope && (
        <div className="dl-scope-panel" role="region" aria-label="Collection scope">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span className="dl-settings-label">
              Collection scope ({activeScopeCount}/{SCOPE_FIELDS.length} on · next crawl)
            </span>
            <button
              type="button"
              className="dl-link-btn"
              onClick={() => setShowScope(false)}
            >
              Hide
            </button>
          </div>
          <ScopeControls scope={settings.collectionScope} onChange={handleScopeChange} />
        </div>
      )}

      {/* HISTORY VIEW */}
      {drawerMode === 'history' && (
        <div className="dl-belly-scroll">
          {history.length === 0 ? (
            <div className="dl-state-panel">
              <p className="dl-state-copy">No saved runs yet. Click the spider to collect a page.</p>
            </div>
          ) : (
            <>
              <div
                className="dl-section-head"
                style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
              >
                <span>
                  {history.length} saved {history.length === 1 ? 'run' : 'runs'}
                </span>
                <button type="button" className="dl-danger-btn" title="Delete all" aria-label="Delete all" onClick={onClearHistory}>
                  <Glyph name="trash" />
                </button>
              </div>
              <ul className="dl-list">
                {history.map((item) => (
                  <li
                    key={item.id}
                    className="dl-data-row"
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'minmax(0, 1fr) auto',
                      gap: 10,
                      alignItems: 'center',
                      padding: '10px 12px',
                    }}
                  >
                    <button
                      type="button"
                      className="dl-row-content-btn"
                      onClick={() => {
                        onSelectHistoryRun(item);
                        setExpandedKey(null);
                        setDrawerMode('run');
                      }}
                    >
                      <div className="dl-row-body" style={{ fontWeight: 600 }}>
                        {item.page.title}
                      </div>
                      <div className="dl-row-sub dl-row-mono">
                        {item.page.host} · {item.counts.items} items · {item.counts.words.toLocaleString()} words
                      </div>
                    </button>
                    <button
                      type="button"
                      className="dl-danger-btn"
                      aria-label={`Delete run for ${item.page.title}`}
                      title="Delete" onClick={() => onDeleteRun(item.id)}
                    ><Glyph name="trash" />
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}

      {/* SETTINGS VIEW */}
      {drawerMode === 'settings' && (
        <div className="dl-belly-scroll">
          <div className="dl-settings-group">
            <span className="dl-settings-label">Speed</span>
            <div className="dl-segmented dl-segmented-4" role="group" aria-label="Crawl speed">
              {(['calm', 'normal', 'fast', 'turbo'] as SpeedPreset[]).map((preset) => (
                <button
                  key={preset}
                  type="button"
                  aria-pressed={settings.speed === preset}
                  onClick={() => onSettingsChange({ ...settings, speed: preset })}
                >
                  {preset[0]!.toUpperCase() + preset.slice(1)}
                </button>
              ))}
            </div>
          </div>

          <div className="dl-settings-group">
            <span className="dl-settings-label">Appearance</span>
            <div className="dl-segmented" role="group" aria-label="Appearance theme">
              {(['dark', 'light', 'system'] as ThemePreference[]).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  aria-pressed={settings.theme === mode}
                  onClick={() => onSettingsChange({ ...settings, theme: mode })}
                >
                  {mode[0]!.toUpperCase() + mode.slice(1)}
                </button>
              ))}
            </div>
          </div>

          <div className="dl-settings-group">
            <label className="dl-settings-row" htmlFor="setting-max-screens">
              <span className="dl-settings-label">Screen limit</span>
              <input
                id="setting-max-screens"
                type="number"
                className="dl-num-input"
                min={5}
                max={200}
                value={settings.maxScreens}
                onChange={(e) => {
                  const v = Math.max(5, Math.min(200, Number(e.target.value) || 60));
                  onSettingsChange({ ...settings, maxScreens: v });
                }}
              />
            </label>
          </div>

          <div className="dl-settings-group">
            <label className="dl-settings-row" htmlFor="setting-max-minutes">
              <span className="dl-settings-label">Time limit (minutes)</span>
              <input
                id="setting-max-minutes"
                type="number"
                className="dl-num-input"
                min={1}
                max={15}
                value={settings.maxMinutes}
                onChange={(e) => {
                  const v = Math.max(1, Math.min(15, Number(e.target.value) || 3));
                  onSettingsChange({ ...settings, maxMinutes: v });
                }}
              />
            </label>
          </div>

          <div className="dl-settings-group">
            <span className="dl-settings-label">Intelligent crawling</span>
            <label className="dl-scope-item" style={{ whiteSpace: 'normal', alignItems: 'flex-start' }}>
              <input
                type="checkbox"
                checked={settings.followRouteChanges}
                onChange={(e) =>
                  onSettingsChange({ ...settings, followRouteChanges: e.target.checked })
                }
                style={{ marginTop: 2 }}
              />
              <span>
                Keep scrolling &amp; collecting when the page or route changes (SPAs, hash links,
                same-origin reloads)
              </span>
            </label>
            <label className="dl-scope-item" style={{ whiteSpace: 'normal', alignItems: 'flex-start' }}>
              <input
                type="checkbox"
                checked={settings.autoExpandScroll}
                onChange={(e) =>
                  onSettingsChange({ ...settings, autoExpandScroll: e.target.checked })
                }
                style={{ marginTop: 2 }}
              />
              <span>
                Smart retry on slow infinite scroll &amp; dynamically swapped scroll panes
              </span>
            </label>
          </div>

          <div className="dl-settings-group">
            <span className="dl-settings-label">
              Collection scope ({activeScopeCount}/{SCOPE_FIELDS.length} enabled)
            </span>
            <ScopeControls scope={settings.collectionScope} onChange={handleScopeChange} />
          </div>

          <div className="dl-settings-group">
            <span className="dl-settings-label">Keyboard shortcuts</span>
            <span className="dl-row-sub dl-row-mono">Alt+Shift+S starts or stops · Esc stops</span>
          </div>
        </div>
      )}

      {/* MAIN RUN VIEW */}
      {drawerMode === 'run' && (
        <>
          {askPrompt ? (
            <div className="dl-belly-scroll">
              <div className="dl-state-panel">
                <h3 className="dl-state-title">Ask first before crawling</h3>
                <p className="dl-state-copy">
                  “{askPrompt.pageTitle}” contains {askPrompt.reasons.join(', ')}. Dragline never
                  reads typed values, passwords, cookies, or site storage, and masks secret-like
                  text before saving.
                </p>
                <div className="dl-state-actions">
                  <button
                    type="button"
                    className="dl-primary-btn"
                    onClick={() => onAskDecision(true)}
                  >
                    Crawl anyway
                  </button>
                  <button
                    type="button"
                    className="dl-secondary-btn"
                    onClick={() => onAskDecision(false)}
                  >
                    Cancel
                  </button>
                </div>
              </div>
            </div>
          ) : restrictedMessage ? (
            <div className="dl-belly-scroll">
              <div className="dl-state-panel">
                <h3 className="dl-state-title">Cannot inspect this page</h3>
                <p className="dl-state-copy">{restrictedMessage}</p>
              </div>
            </div>
          ) : !run ? (
            <div className="dl-belly-scroll">
              <div className="dl-state-panel">
                <h3 className="dl-state-title">Ready to collect</h3>
                <p className="dl-state-copy">
                  Open a website and click the spider to fill the belly. Use the filter icon above
                  to choose exactly what data types to capture.
                </p>
                <div className="dl-state-actions">
                  <button type="button" className="dl-primary-btn" title="Start (Alt+Shift+S)" aria-label="Start (Alt+Shift+S)" onClick={onStart}>
                    <SpiderMark size={40} />
                  </button>
                  <button
                    type="button"
                    className="dl-secondary-btn"
                    title="What to collect" aria-label="What to collect" onClick={() => setShowScope((v) => !v)}
                  >
                    <FilterIcon size={16} />
                    <span>{activeScopeCount}</span>
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <>
              <div className="dl-counts" aria-label="Selected specimen counts">
                <div className="dl-count-cell" title="Words in selected items">
                  <span className="dl-count-label">Words</span>
                  <span className="dl-count-num">{(displayCounts?.words ?? 0).toLocaleString()}</span>
                </div>
                <div className="dl-count-cell" title="Selected images & SVGs">
                  <span className="dl-count-label">Images</span>
                  <span className="dl-count-num">{(displayCounts?.images ?? 0).toLocaleString()}</span>
                </div>
                <div className="dl-count-cell" title="Selected links">
                  <span className="dl-count-label">Links</span>
                  <span className="dl-count-num">{(displayCounts?.links ?? 0).toLocaleString()}</span>
                </div>
                <div className="dl-count-cell" title="Selected colors">
                  <span className="dl-count-label">Colors</span>
                  <span className="dl-count-num">{(displayCounts?.colors ?? 0).toLocaleString()}</span>
                </div>
                <div className="dl-count-cell" title="Selected fonts">
                  <span className="dl-count-label">Fonts</span>
                  <span className="dl-count-num">{(displayCounts?.fonts ?? 0).toLocaleString()}</span>
                </div>
                <div className="dl-count-cell" title="Screens scrolled">
                  <span className="dl-count-label">Screen</span>
                  <span className="dl-count-num">{run.counts.screens}</span>
                </div>
              </div>

              <div className="dl-tabs" role="tablist" aria-label="Specimen categories">
                {TABS.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    role="tab"
 title={t.label}
 aria-label={t.label}
                    className="dl-tab"
                    aria-selected={tab === t.id}
                    onClick={() =>
                      transitionTab(() => {
                        setTab(t.id);
                        setKindFilter('all');
                        setExpandedKey(null);
                      })
                    }
                  >
                    <Glyph name={t.id} />
                  </button>
                ))}
              </div>

              {(isItemTab || tab === 'colors' || tab === 'type') && (
                <div className="dl-control-bar">
                  <div className="dl-control-row">
                    <input
                      type="search"
                      className="dl-search-input"
                      placeholder="Filter by text, URL, tag, hex..."
                      aria-label="Search collected specimens"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                    />

                    {isItemTab && (
                      <select
                        className="dl-select-compact"
                        aria-label="Sort items"
                        value={itemSort}
                        onChange={(e) => setItemSort(e.target.value as ItemSortKey)}
                      >
                        <option value="order">Page order</option>
                        <option value="pinned_first">Pinned first</option>
                        <option value="alpha_asc">A → Z</option>
                        <option value="alpha_desc">Z → A</option>
                        <option value="kind">Type</option>
                        <option value="length_desc">Longest</option>
                        <option value="seen_desc">Most repeated</option>
                      </select>
                    )}

                    {tab === 'colors' && (
                      <select
                        className="dl-select-compact"
                        aria-label="Sort colors"
                        value={colorSort}
                        onChange={(e) => setColorSort(e.target.value as ColorSortKey)}
                      >
                        <option value="area_desc">Area share</option>
                        <option value="uses_desc">Most used</option>
                        <option value="light_asc">Dark → Light</option>
                        <option value="light_desc">Light → Dark</option>
                        <option value="hex_asc">Hex A–Z</option>
                      </select>
                    )}

                    {tab === 'type' && (
                      <select
                        className="dl-select-compact"
                        aria-label="Sort fonts"
                        value={fontSort}
                        onChange={(e) => setFontSort(e.target.value as FontSortKey)}
                      >
                        <option value="name_asc">Name A–Z</option>
                        <option value="sizes_desc">Most sizes</option>
                        <option value="source_web">Web first</option>
                      </select>
                    )}
                  </div>

                  <div className="dl-control-row" style={{ justifyContent: 'space-between' }}>
                    <div className="dl-control-row" style={{ flex: 1 }}>
                      <select
                        className="dl-select-compact"
                        aria-label="Selection visibility"
                        value={visibilityFilter}
                        onChange={(e) => setVisibilityFilter(e.target.value as VisibilityFilter)}
                      >
                        <option value="all">Show: All</option>
                        <option value="selected">Show: Selected</option>
                        <option value="excluded">Show: Excluded</option>
                      </select>

                      {isItemTab && (
                        <button
                          type="button"
                          className="dl-chip-btn"
                          aria-pressed={groupByKind}
                          onClick={() => setGroupByKind((g) => !g)}
                        >
                          {groupByKind ? 'Grouped' : 'Flat'}
                        </button>
                      )}
                    </div>

                    {query && (
                      <button
                        type="button"
                        className="dl-link-btn"
                        onClick={() => setSearch('')}
                      >
                        Clear search
                      </button>
                    )}
                  </div>

                  {isItemTab && availableKindCounts.length > 1 && (
                    <div className="dl-chip-strip" role="group" aria-label="Filter by type">
                      <button
                        type="button"
                        className="dl-chip-btn"
                        aria-pressed={effectiveKindFilter === 'all'}
                        onClick={() => setKindFilter('all')}
                      >
                        All ({tabBaseItems.length})
                      </button>
                      {availableKindCounts.map(([kind, count]) => (
                        <button
                          key={kind}
                          type="button"
                          className="dl-chip-btn"
                          aria-pressed={effectiveKindFilter === kind}
                          onClick={() =>
                            setKindFilter((prev) => (prev === kind ? 'all' : kind))
                          }
                        >
                          {ITEM_KIND_LABELS[kind]} ({count})
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {(isItemTab || tab === 'colors' || tab === 'type') && (
                <div className="dl-bulk-bar" aria-label="Bulk selection controls">
                  <span>
                    <strong>
                      {bulkStats.selected}/{bulkStats.total}
                    </strong>{' '}
                    selected
                  </span>
                  <div className="dl-bulk-actions">
                    <button
                      type="button"
                      className="dl-link-btn"
                      onClick={() => handleBulkAction('all')}
                    >
                      All
                    </button>
                    <button
                      type="button"
                      className="dl-link-btn"
                      onClick={() => handleBulkAction('none')}
                    >
                      None
                    </button>
                    <button
                      type="button"
                      className="dl-link-btn"
                      onClick={() => handleBulkAction('invert')}
                    >
                      Invert
                    </button>
                    {totalExcludedCount > 0 && (
                      <button
                        type="button"
                        className="dl-link-btn"
                        onClick={() => handleBulkAction('reset')}
                      >
                        Reset
                      </button>
                    )}
                  </div>
                </div>
              )}

              <div
                ref={scrollRef}
                className="dl-belly-scroll"
                role="tabpanel"
                onScroll={handleScroll}
              >
                {tab === 'colors' && (
                  <>
                    <ul className="dl-list">
                      {visibleColors.map((color) => {
                        const isExcluded = excludedColors.has(color.hex);
                        return (
                          <li
                            key={color.hex}
                            className="dl-color-row"
                            data-excluded={isExcluded ? 'true' : undefined}
                          >
                            <input
                              type="checkbox"
                              className="dl-check"
                              checked={!isExcluded}
                              aria-label={`Include color ${color.hex}`}
                              onChange={() => toggleColorExcluded(color.hex)}
                            />
                            <span
                              className="dl-swatch"
                              style={{ backgroundColor: color.hex }}
                              aria-hidden="true"
                            />
                            <span style={{ minWidth: 0 }}>
                              <span className="dl-color-hex">{color.hex}</span>
                              <span className="dl-color-roles">
                                {' '}
                                · {color.roles.join(', ')} · {color.uses}×
                              </span>
                            </span>
                            <span className="dl-row-mono" style={{ fontSize: 11, color: 'var(--label)' }}>
                              {Math.max(1, Math.round(color.areaShare * 100))}%
                            </span>
                            <button
                              type="button"
                              className="dl-mini-btn"
                              title={`Copy ${color.hex}`}
                              aria-label={`Copy ${color.hex}`}
                              onClick={() => void copyString(color.hex, color.hex)}
                            >
                              <CopyIcon />
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                    {visibleColors.length === 0 && (
                      <div className="dl-state-panel">
                        <p className="dl-state-copy">No colors match this filter.</p>
                      </div>
                    )}
                  </>
                )}

                {tab === 'type' && (
                  <>
                    <ul className="dl-list">
                      {visibleFonts.map((font) => {
                        const isExcluded = excludedFonts.has(font.family);
                        return (
                          <li
                            key={font.family}
                            className="dl-font-row"
                            data-excluded={isExcluded ? 'true' : undefined}
                          >
                            <input
                              type="checkbox"
                              className="dl-check"
                              checked={!isExcluded}
                              aria-label={`Include font ${font.family}`}
                              onChange={() => toggleFontExcluded(font.family)}
                            />
                            <div style={{ minWidth: 0 }}>
                              <p className="dl-font-sample" style={{ fontFamily: font.list }}>
                                {font.family} — 0123456789
                              </p>
                              <div className="dl-font-meta">
                                {font.source} · weights {font.weights.join(', ') || '400'} · sizes{' '}
                                {font.sizes.slice(0, 6).join(', ') || '14px'}
                              </div>
                              {font.files.length > 0 && (
                                <div className="dl-row-sub dl-row-mono">{font.files[0]}</div>
                              )}
                            </div>
                            <button
                              type="button"
                              className="dl-mini-btn"
                              title={`Copy ${font.family}`}
                              aria-label={`Copy ${font.family}`}
                              onClick={() => void copyString(font.family, font.family)}
                            >
                              <CopyIcon />
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                    {visibleFonts.length === 0 && (
                      <div className="dl-state-panel">
                        <p className="dl-state-copy">No fonts match this filter.</p>
                      </div>
                    )}
                  </>
                )}

                {tab === 'theme' && (
                  <div>
                    <div className="dl-section-head">Color scheme</div>
                    <div className="dl-kv-row">
                      <span className="dl-kv-key">Scheme</span>
                      <span className="dl-kv-val">{run.theme.colorScheme}</span>
                    </div>
                    {run.theme.themeColor && (
                      <div className="dl-kv-row">
                        <span className="dl-kv-key">Theme color</span>
                        <span className="dl-kv-val dl-row-mono">{run.theme.themeColor}</span>
                      </div>
                    )}

                    <div className="dl-section-head">CSS variables</div>
                    {run.theme.cssVariables.length === 0 ? (
                      <div className="dl-kv-row">
                        <span className="dl-kv-key">None</span>
                        <span className="dl-kv-val">No custom properties readable on :root</span>
                      </div>
                    ) : (
                      run.theme.cssVariables.slice(0, 60).map((v) => (
                        <div key={v.name} className="dl-kv-row">
                          <span className="dl-kv-key dl-row-mono">{v.name}</span>
                          <span className="dl-kv-val dl-row-mono">{v.value}</span>
                        </div>
                      ))
                    )}

                    <div className="dl-section-head">Corner radii</div>
                    {run.theme.radii.slice(0, 10).map((r) => (
                      <div key={r.value} className="dl-kv-row">
                        <span className="dl-kv-key dl-row-mono">{r.value}</span>
                        <span className="dl-kv-val">{r.count} uses</span>
                      </div>
                    ))}

                    <div className="dl-section-head">Spacing steps</div>
                    {run.theme.spacingSteps.slice(0, 12).map((s) => (
                      <div key={s.value} className="dl-kv-row">
                        <span className="dl-kv-key dl-row-mono">{s.value}</span>
                        <span className="dl-kv-val">{s.count} uses</span>
                      </div>
                    ))}

                    {run.theme.shadows.length > 0 && (
                      <>
                        <div className="dl-section-head">Shadows</div>
                        {run.theme.shadows.slice(0, 8).map((s) => (
                          <div key={s.value} className="dl-kv-row">
                            <span className="dl-kv-key">{s.count} uses</span>
                            <span className="dl-kv-val dl-row-mono">{s.value}</span>
                          </div>
                        ))}
                      </>
                    )}

                    {run.theme.breakpoints.length > 0 && (
                      <>
                        <div className="dl-section-head">Breakpoints</div>
                        {run.theme.breakpoints.slice(0, 12).map((bp) => (
                          <div key={bp} className="dl-kv-row">
                            <span className="dl-kv-key">Media</span>
                            <span className="dl-kv-val dl-row-mono">{bp}</span>
                          </div>
                        ))}
                      </>
                    )}

                    {run.theme.unreadableStylesheets.length > 0 && (
                      <>
                        <div className="dl-section-head">Unreadable cross-origin stylesheets</div>
                        {run.theme.unreadableStylesheets.map((url) => (
                          <div key={url} className="dl-kv-row">
                            <span className="dl-kv-key">Skipped</span>
                            <span className="dl-kv-val dl-row-mono">{url}</span>
                          </div>
                        ))}
                      </>
                    )}
                  </div>
                )}

                {tab === 'page' && (
                  <div>
                    <div className="dl-section-head">Page information</div>
                    <div className="dl-kv-row">
                      <span className="dl-kv-key">Title</span>
                      <span className="dl-kv-val">{run.page.title}</span>
                    </div>
                    <div className="dl-kv-row">
                      <span className="dl-kv-key">Address</span>
                      <span className="dl-kv-val dl-row-mono">{run.page.url}</span>
                    </div>
                    <div className="dl-kv-row">
                      <span className="dl-kv-key">Language</span>
                      <span className="dl-kv-val">{run.page.language}</span>
                    </div>
                    {run.page.description && (
                      <div className="dl-kv-row">
                        <span className="dl-kv-key">Description</span>
                        <span className="dl-kv-val">{run.page.description}</span>
                      </div>
                    )}
                    {run.page.canonical && (
                      <div className="dl-kv-row">
                        <span className="dl-kv-key">Canonical</span>
                        <span className="dl-kv-val dl-row-mono">{run.page.canonical}</span>
                      </div>
                    )}
                    {run.page.datetime && (
                      <div className="dl-kv-row">
                        <span className="dl-kv-key">Date</span>
                        <span className="dl-kv-val dl-row-mono">{run.page.datetime}</span>
                      </div>
                    )}

                    {run.page.openGraph.length > 0 && (
                      <>
                        <div className="dl-section-head">Open Graph</div>
                        {run.page.openGraph.map((og) => (
                          <div key={og.key} className="dl-kv-row">
                            <span className="dl-kv-key dl-row-mono">{og.key}</span>
                            <span className="dl-kv-val">{og.value}</span>
                          </div>
                        ))}
                      </>
                    )}

                    {run.page.twitter.length > 0 && (
                      <>
                        <div className="dl-section-head">Twitter tags</div>
                        {run.page.twitter.map((tw) => (
                          <div key={tw.key} className="dl-kv-row">
                            <span className="dl-kv-key dl-row-mono">{tw.key}</span>
                            <span className="dl-kv-val">{tw.value}</span>
                          </div>
                        ))}
                      </>
                    )}

                    {run.page.jsonLd.length > 0 && (
                      <>
                        <div className="dl-section-head">Structured data (JSON-LD)</div>
                        {run.page.jsonLd.map((raw, idx) => (
                          <div key={idx} className="dl-font-row" style={{ gridTemplateColumns: '1fr' }}>
                            <pre
                              className="dl-row-mono"
                              style={{
                                margin: 0,
                                whiteSpace: 'pre-wrap',
                                overflowWrap: 'anywhere',
                                fontSize: 11,
                              }}
                            >
                              {raw}
                            </pre>
                          </div>
                        ))}
                      </>
                    )}
                  </div>
                )}

                {isItemTab && (
                  <>
                    {groupByKind ? (
                      groupedVisibleItems.map((group) => (
                        <div key={group.kind}>
                          <div className="dl-group-head">
                            <span>{group.label}</span>
                            <span className="dl-group-count">{group.items.length}</span>
                          </div>
                          <ul className="dl-list">{group.items.map(renderItemRow)}</ul>
                        </div>
                      ))
                    ) : (
                      <ul className="dl-list">{visibleItems.map(renderItemRow)}</ul>
                    )}

                    {visibleItems.length === 0 && (
                      <div className="dl-state-panel">
                        <p className="dl-state-copy">No specimens match the current filters.</p>
                      </div>
                    )}
                  </>
                )}
              </div>

              {/* SELECTIVE EXPORT PICKER DRAWER */}
              {showExport && run.status !== 'collecting' && projectedRun && (
                <div className="dl-export-drawer" role="region" aria-label="Export options">
                  <div
                    style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
                  >
                    <span className="dl-settings-label">
                      Export selected ({projectedRun.counts.items} items ·{' '}
                      {projectedRun.counts.colors} colors · {projectedRun.counts.fonts} fonts)
                    </span>
                    <button
                      type="button"
                      className="dl-link-btn"
                      onClick={() => setShowExport(false)}
                    >
                      Close
                    </button>
                  </div>

                  <div className="dl-export-files">
                    {EXPORT_FILES.map(({ key, label }) => (
                      <label key={key} className="dl-scope-item">
                        <input
                          type="checkbox"
                          checked={exportSelection[key]}
                          onChange={(e) =>
                            setExportSelection((prev) => ({ ...prev, [key]: e.target.checked }))
                          }
                        />
                        <span className="dl-row-mono" style={{ fontSize: 11 }}>
                          {label}
                        </span>
                      </label>
                    ))}
                  </div>

                  <div className="dl-export-buttons">
                    <button
                      type="button"
                      className="dl-primary-btn"
                      style={{ height: 30, fontSize: 12, padding: '0 8px' }}
                      disabled={!anyZipFileSelected || (projectedRun.counts.items === 0 && projectedRun.counts.colors === 0)}
                      onClick={handleSaveZip}
                    >
                      ZIP
                    </button>
                    <button
                      type="button"
                      className="dl-secondary-btn"
                      disabled={projectedRun.counts.items === 0 && projectedRun.counts.colors === 0}
                      onClick={handleSaveJson}
                    >
                      JSON
                    </button>
                    <button
                      type="button"
                      className="dl-secondary-btn"
                      disabled={projectedRun.counts.items === 0}
                      onClick={handleSaveMarkdown}
                    >
                      Markdown
                    </button>
                    <button
                      type="button"
                      className="dl-secondary-btn"
                      disabled={projectedRun.counts.items === 0}
                      onClick={handleSaveCsv}
                    >
                      CSV
                    </button>
                  </div>
                </div>
              )}

              {notice && (
                <div className="dl-inline-feedback" role="status" aria-live="polite">
                  {notice}
                </div>
              )}

              <div className="dl-belly-foot">
                {run.status === 'collecting' ? (
                  <button
                    type="button"
                    className="dl-danger-btn"
                    style={{ width: '100%', justifyContent: 'center', height: 34 }}
                    title="Stop" aria-label="Stop" onClick={onStop}
                  >
                    <Glyph name="stop" size={20} />
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      className="dl-primary-btn"
                      aria-expanded={showExport}
                      title="Export" aria-label="Export" onClick={() => setShowExport((v) => !v)}
                      disabled={run.items.length === 0 && run.colors.length === 0}
                    >
                      <DownloadIcon size={14} />
                      <span>{projectedRun?.counts.items ?? 0}</span>
                    </button>
                    <button type="button" className="dl-secondary-btn" style={{ height: 34 }} title="Copy colors as CSS" aria-label="Copy colors as CSS"
 disabled={!run.colors.length}
 onClick={() => void copyString(`:root {\n${run.colors.map((c, n) => `  --color-${n + 1}: ${c.hex};`).join('\n')}\n}`, 'CSS')}>
 <Glyph name="css" />
</button>
<button
                      type="button"
                      className="dl-secondary-btn"
                      style={{ height: 34 }}
                      title="Copy all text" aria-label="Copy all text" onClick={() => void handleCopyText()}
                      disabled={(projectedRun?.counts.items ?? 0) === 0}
                    >
                      <CopyIcon />
                    </button>
                    <button
                      type="button"
                      className="dl-secondary-btn"
                      style={{ height: 34 }}
                      onClick={handleSaveZip}
                      disabled={
                        !anyZipFileSelected ||
                        ((projectedRun?.counts.items ?? 0) === 0 &&
                          (projectedRun?.counts.colors ?? 0) === 0)
                      }
                    >
                      <Glyph name="zip" />
                    </button>
                  </>
                )}
              </div>
            </>
          )}
        </>
      )}
    </aside>
  );
}
