import React, { useMemo, useRef, useState } from 'react';
import { describeStopReason } from '../crawl/dedup';
import { buildPlainTextCopy, triggerZipDownload } from '../export/exporters';
import { isSafeImageUrl, isSafeLinkUrl } from '../security/urls';
import type { Item, Run, Settings, SpeedPreset, ThemePreference } from '../types/models';
import { CloseIcon, HistoryIcon, SettingsIcon, SpecimenBadgeGlyph, SpiderMark } from './Icons';

export type BellyTab =
  | 'everything'
  | 'text'
  | 'images'
  | 'links'
  | 'colors'
  | 'type'
  | 'theme'
  | 'page';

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
  const [notice, setNotice] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const userScrolledUpRef = useRef(false);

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

  const filteredItems = useMemo(() => {
    if (!run) return [];
    return run.items.filter((item) => {
      if (tab === 'text') {
        if (
          item.kind !== 'heading' &&
          item.kind !== 'paragraph' &&
          item.kind !== 'list' &&
          item.kind !== 'quote' &&
          item.kind !== 'code' &&
          item.kind !== 'caption' &&
          item.kind !== 'table' &&
          item.kind !== 'control'
        ) {
          return false;
        }
      } else if (tab === 'images') {
        if (
          item.kind !== 'image' &&
          item.kind !== 'background_image' &&
          item.kind !== 'svg' &&
          item.kind !== 'media'
        ) {
          return false;
        }
      } else if (tab === 'links') {
        if (item.kind !== 'link') return false;
      }

      if (!query) return true;
      return (
        item.text.toLowerCase().includes(query) ||
        (item.url ?? '').toLowerCase().includes(query) ||
        (item.alt ?? '').toLowerCase().includes(query) ||
        item.kind.toLowerCase().includes(query)
      );
    });
  }, [run, tab, query]);

  const filteredColors = useMemo(() => {
    if (!run) return [];
    if (!query) return run.colors;
    return run.colors.filter(
      (c) =>
        c.hex.toLowerCase().includes(query) ||
        c.roles.some((r) => r.toLowerCase().includes(query))
    );
  }, [run, query]);

  const filteredFonts = useMemo(() => {
    if (!run) return [];
    if (!query) return run.fonts;
    return run.fonts.filter(
      (f) => f.family.toLowerCase().includes(query) || f.source.toLowerCase().includes(query)
    );
  }, [run, query]);

  const handleCopyHex = async (hex: string) => {
    try {
      await navigator.clipboard.writeText(hex);
      flashNotice(`Copied ${hex}`);
    } catch {
      flashNotice(`${hex}`);
    }
  };

  const handleCopyText = async () => {
    if (!run) return;
    try {
      await navigator.clipboard.writeText(buildPlainTextCopy(run));
      flashNotice('Copied text');
    } catch {
      flashNotice('Clipboard unavailable');
    }
  };

  const handleSaveZip = () => {
    if (!run) return;
    triggerZipDownload(run);
    flashNotice('Saved ZIP archive');
  };

  const statusLine = run
    ? run.status === 'collecting'
      ? `Collecting, screen ${run.counts.screens}`
      : run.status === 'done'
      ? `Done · ${run.counts.screens} ${run.counts.screens === 1 ? 'screen' : 'screens'}`
      : run.status === 'stopped' || run.status === 'limit_reached'
      ? describeStopReason(run.stopReason)
      : run.status === 'error'
      ? run.errorMessage || 'Stopped after an error'
      : 'Ready'
    : 'Empty belly';

  return (
    <aside className="dl-belly" aria-label="Dragline belly drawer">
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
                <SpiderMark size={16} />
              </span>
            )}
            <div style={{ minWidth: 0 }}>
              <h2 className="dl-belly-title">
                {drawerMode === 'history'
                  ? 'Past runs'
                  : drawerMode === 'settings'
                  ? 'Settings'
                  : run?.page.title || 'Belly'}
              </h2>
              {drawerMode === 'run' && run ? (
                <>
                  <p className="dl-belly-host">{run.page.host}</p>
                  <p className="dl-belly-status" data-status={run.status} aria-live="polite">
                    {statusLine}
                    {run.counts.redacted > 0
                      ? ` · ${run.counts.redacted} ${run.counts.redacted === 1 ? 'secret' : 'secrets'} removed`
                      : ''}
                  </p>
                </>
              ) : (
                <p className="dl-belly-host">Stored locally on this computer</p>
              )}
            </div>
          </div>

          <div className="dl-icon-actions">
            <button
              type="button"
              className="dl-icon-btn"
              aria-label="Past runs"
              aria-pressed={drawerMode === 'history'}
              onClick={() => setDrawerMode((m) => (m === 'history' ? 'run' : 'history'))}
            >
              <HistoryIcon />
            </button>
            <button
              type="button"
              className="dl-icon-btn"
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
                aria-label="Back to current run"
                onClick={() => setDrawerMode('run')}
              >
                <CloseIcon />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* HISTORY VIEW */}
      {drawerMode === 'history' && (
        <div className="dl-belly-scroll">
          {history.length === 0 ? (
            <div className="dl-state-panel">
              <p className="dl-state-copy">No saved runs yet. Click the spider to collect a page.</p>
            </div>
          ) : (
            <>
              <div className="dl-section-head" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span>{history.length} saved {history.length === 1 ? 'run' : 'runs'}</span>
                <button type="button" className="dl-danger-btn" onClick={onClearHistory}>
                  Delete all
                </button>
              </div>
              <ul className="dl-list">
                {history.map((item) => (
                  <li key={item.id} className="dl-row" style={{ gridTemplateColumns: 'minmax(0, 1fr) auto' }}>
                    <button
                      type="button"
                      className="dl-row-button"
                      style={{ padding: 0 }}
                      onClick={() => {
                        onSelectHistoryRun(item);
                        setDrawerMode('run');
                      }}
                    >
                      <div className="dl-row-body" style={{ fontWeight: 600 }}>
                        {item.page.title}
                      </div>
                      <div className="dl-row-sub">
                        {item.page.host} · {item.counts.words.toLocaleString()} words · {item.counts.images} images
                      </div>
                    </button>
                    <button
                      type="button"
                      className="dl-danger-btn"
                      aria-label={`Delete run for ${item.page.title}`}
                      onClick={() => onDeleteRun(item.id)}
                    >
                      Delete this run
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
            <div className="dl-segmented" role="group" aria-label="Crawl speed">
              {(['calm', 'normal', 'fast'] as SpeedPreset[]).map((preset) => (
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
              {(['system', 'light', 'dark'] as ThemePreference[]).map((mode) => (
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
            <span className="dl-settings-label">Keyboard shortcut</span>
            <span className="dl-row-sub dl-row-mono">Alt+Shift+S starts or stops. Esc stops.</span>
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
                <p className="dl-state-copy">
                  Open a website and click the spider to fill the belly.
                </p>
                <button type="button" className="dl-primary-btn" onClick={onStart}>
                  <SpiderMark size={15} />
                  <span>Start spider</span>
                </button>
              </div>
            </div>
          ) : (
            <>
              <div className="dl-counts" aria-label="Specimen counts">
                <div className="dl-count-pair">
                  <span className="dl-count-label">Words</span>
                  <span className="dl-count-num">{run.counts.words.toLocaleString()}</span>
                </div>
                <div className="dl-count-pair">
                  <span className="dl-count-label">Images</span>
                  <span className="dl-count-num">{run.counts.images.toLocaleString()}</span>
                </div>
                <div className="dl-count-pair">
                  <span className="dl-count-label">Links</span>
                  <span className="dl-count-num">{run.counts.links.toLocaleString()}</span>
                </div>
                <div className="dl-count-pair">
                  <span className="dl-count-label">Colors</span>
                  <span className="dl-count-num">{run.counts.colors.toLocaleString()}</span>
                </div>
                <div className="dl-count-pair">
                  <span className="dl-count-label">Fonts</span>
                  <span className="dl-count-num">{run.counts.fonts.toLocaleString()}</span>
                </div>
                <div className="dl-count-pair">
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
                    className="dl-tab"
                    aria-selected={tab === t.id}
                    onClick={() => transitionTab(() => setTab(t.id))}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              <div className="dl-search-wrap">
                <input
                  type="search"
                  className="dl-search-input"
                  placeholder="Search"
                  aria-label="Search collected specimens"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>

              <div
                ref={scrollRef}
                className="dl-belly-scroll"
                role="tabpanel"
                onScroll={handleScroll}
              >
                {tab === 'colors' && (
                  <ul className="dl-list">
                    {filteredColors.map((color) => (
                      <li key={color.hex}>
                        <button
                          type="button"
                          className="dl-color-row"
                          onClick={() => handleCopyHex(color.hex)}
                        >
                          <span
                            className="dl-swatch"
                            style={{ backgroundColor: color.hex }}
                            aria-hidden="true"
                          />
                          <span>
                            <span className="dl-color-hex">{color.hex}</span>
                            <span className="dl-color-roles"> · {color.roles.join(', ')}</span>
                          </span>
                          <span className="dl-row-meta">
                            {Math.max(1, Math.round(color.areaShare * 100))}%
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}

                {tab === 'type' && (
                  <ul className="dl-list">
                    {filteredFonts.map((font) => (
                      <li key={font.family} className="dl-font-row">
                        <p className="dl-font-sample" style={{ fontFamily: font.list }}>
                          {font.family} — The orb-weaver measures light.
                        </p>
                        <div className="dl-font-meta">
                          {font.source} · weights {font.weights.join(', ') || '400'} · sizes{' '}
                          {font.sizes.slice(0, 6).join(', ') || '14px'}
                        </div>
                        {font.files.length > 0 && (
                          <div className="dl-row-sub dl-row-mono">{font.files[0]}</div>
                        )}
                      </li>
                    ))}
                  </ul>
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
                      run.theme.cssVariables.slice(0, 40).map((v) => (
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
                          <div key={idx} className="dl-font-row">
                            <pre
                              className="dl-row-mono"
                              style={{ margin: 0, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}
                            >
                              {raw}
                            </pre>
                          </div>
                        ))}
                      </>
                    )}
                  </div>
                )}

                {(tab === 'everything' || tab === 'text' || tab === 'images' || tab === 'links') && (
                  <ul className="dl-list">
                    {filteredItems.map((item) => {
                      if (
                        (item.kind === 'image' || item.kind === 'background_image') &&
                        item.url &&
                        isSafeImageUrl(item.url)
                      ) {
                        return (
                          <li key={item.key}>
                            <button
                              type="button"
                              className="dl-img-row"
                              onClick={() => onShowOnPage(item)}
                            >
                              <img
                                src={item.url}
                                alt={item.alt || ''}
                                className="dl-thumb"
                                referrerPolicy="no-referrer"
                              />
                              <span style={{ minWidth: 0 }}>
                                <span className="dl-row-body" style={{ display: 'block' }}>
                                  {item.alt || item.text || 'Image'}
                                </span>
                                {item.size && (
                                  <span className="dl-row-sub dl-row-mono">
                                    {item.size.width} × {item.size.height}
                                  </span>
                                )}
                              </span>
                              <span className="dl-row-meta">{item.seen > 1 ? `×${item.seen}` : ''}</span>
                            </button>
                          </li>
                        );
                      }

                      return (
                        <li key={item.key}>
                          <button
                            type="button"
                            className="dl-row dl-row-button"
                            onClick={() => onShowOnPage(item)}
                          >
                            <span className="dl-row-tag">
                              {item.kind === 'heading' ? (
                                `H${item.level ?? 2}`
                              ) : (
                                <SpecimenBadgeGlyph kind={item.kind} />
                              )}
                            </span>
                            <span className="dl-row-body">
                              <span
                                className={item.kind === 'code' || item.kind === 'svg' ? 'dl-row-mono' : undefined}
                              >
                                {item.kind === 'svg'
                                  ? `${item.alt || 'Inline SVG'} (${item.text.length} chars)`
                                  : item.text.length > 180
                                  ? `${item.text.slice(0, item.text.lastIndexOf(' ', 180) > 100 ? item.text.lastIndexOf(' ', 180) : 180)}…`
                                  : item.text}
                              </span>
                              {item.url && isSafeLinkUrl(item.url) && (
                                <span className="dl-row-sub dl-row-mono" style={{ display: 'block' }}>
                                  {item.url}
                                </span>
                              )}
                            </span>
                            <span className="dl-row-meta">
                              {item.seen > 1 ? `×${item.seen}` : ''}
                            </span>
                          </button>
                        </li>
                      );
                    })}
                    {tab === 'everything' &&
                      !query &&
                      run.colors.slice(0, 6).map((c) => (
                        <li key={`ev-c-${c.hex}`}>
                          <button
                            type="button"
                            className="dl-color-row"
                            onClick={() => handleCopyHex(c.hex)}
                          >
                            <span
                              className="dl-swatch"
                              style={{ backgroundColor: c.hex }}
                              aria-hidden="true"
                            />
                            <span>
                              <span className="dl-color-hex">{c.hex}</span>
                              <span className="dl-color-roles"> · {c.roles.join(', ')}</span>
                            </span>
                            <span className="dl-row-meta">
                              {Math.max(1, Math.round(c.areaShare * 100))}%
                            </span>
                          </button>
                        </li>
                      ))}
                  </ul>
                )}

                {filteredItems.length === 0 &&
                  (tab === 'everything' || tab === 'text' || tab === 'images' || tab === 'links') && (
                    <div className="dl-state-panel">
                      <p className="dl-state-copy">No matching specimens in this view.</p>
                    </div>
                  )}
              </div>

              {notice && (
                <div className="dl-inline-feedback" role="status" aria-live="polite">
                  {notice}
                </div>
              )}

              <div className="dl-belly-foot">
                {run.status === 'collecting' ? (
                  <button type="button" className="dl-danger-btn" style={{ width: '100%', justifyContent: 'center' }} onClick={onStop}>
                    Stop
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      className="dl-secondary-btn"
                      onClick={handleSaveZip}
                      disabled={run.items.length === 0 && run.colors.length === 0}
                    >
                      Save as ZIP
                    </button>
                    <button
                      type="button"
                      className="dl-secondary-btn"
                      onClick={handleCopyText}
                      disabled={run.items.length === 0}
                    >
                      Copy text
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
