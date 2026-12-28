import React, { useCallback, useEffect, useRef, useState } from 'react';
import { CrawlEngine } from './crawl/engine';
import { FIXTURES, FixtureStage } from './fixtures/FixtureStage';
import { SpiderOverlay } from './spider/overlay';
import {
  clearAllRuns,
  deleteRun,
  loadRuns,
  loadSettings,
  saveRun,
  saveSettings,
} from './storage/db';
import {
  DEFAULT_SETTINGS,
  type FixtureId,
  type Item,
  type Run,
  type Settings,
} from './types/models';
import { BellyPanel } from './ui/BellyPanel';
import { SpiderMark } from './ui/Icons';

export default function App() {
  const [fixtureId, setFixtureId] = useState<FixtureId>('light-article');
  const [run, setRun] = useState<Run | null>(null);
  const [history, setHistory] = useState<Run[]>([]);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [restrictedMessage, setRestrictedMessage] = useState<string | null>(null);
  const [askPrompt, setAskPrompt] = useState<{ reasons: string[]; pageTitle: string } | null>(null);
  const [mobilePane, setMobilePane] = useState<'stage' | 'belly'>('stage');
  const [isCollecting, setIsCollecting] = useState(false);

  const stageScrollRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<CrawlEngine | null>(null);
  const overlayRef = useRef<SpiderOverlay | null>(null);
  const askResolverRef = useRef<((approved: boolean) => void) | null>(null);
  const currentFixtureRef = useRef(FIXTURES[0]!);

  const activeFixture = FIXTURES.find((f) => f.id === fixtureId) ?? FIXTURES[0]!;
  currentFixtureRef.current = activeFixture;

  // Apply explicit light / dark / system theme token attribute on :root
  useEffect(() => {
    const root = document.documentElement;
    if (settings.theme === 'system') {
      root.removeAttribute('data-theme');
    } else {
      root.setAttribute('data-theme', settings.theme);
    }
  }, [settings.theme]);

  // Load saved runs and settings from IndexedDB
  useEffect(() => {
    let mounted = true;
    void (async () => {
      const [savedRuns, savedSettings] = await Promise.all([loadRuns(), loadSettings()]);
      if (!mounted) return;
      setHistory(savedRuns);
      setSettings(savedSettings);
    })();
    return () => {
      mounted = false;
    };
  }, []);

  // Initialize CrawlEngine and SpiderOverlay once
  useEffect(() => {
    const engine = new CrawlEngine();
    engineRef.current = engine;

    const overlay = new SpiderOverlay({
      onStopClick: () => {
        engine.stop();
      },
      getAnchorBounds: () => {
        const el = stageScrollRef.current;
        if (!el) {
          return { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight };
        }
        const r = el.getBoundingClientRect();
        return { left: r.left, top: r.top, width: r.width, height: r.height };
      },
      isDarkSurface: () => currentFixtureRef.current.isDark,
    });
    overlayRef.current = overlay;

    return () => {
      engine.stop();
      overlay.destroy();
    };
  }, []);

  const handleStop = useCallback(() => {
    engineRef.current?.stop();
  }, []);

  const handleStartOrStop = useCallback(async () => {
    const engine = engineRef.current;
    const overlay = overlayRef.current;
    const scope = stageScrollRef.current;
    if (!engine || !overlay || !scope) return;

    if (engine.isRunning()) {
      engine.stop();
      return;
    }

    setRestrictedMessage(null);
    setAskPrompt(null);
    setIsCollecting(true);

    const finished = await engine.run(
      {
        scope,
        overlay,
        settings,
        fixtureId: activeFixture.id,
        pageOverride: activeFixture.pageOverride,
      },
      {
        onRunUpdate: (nextRun) => {
          setRun(nextRun);
        },
        onAskFirst: (reasons, pageTitle) =>
          new Promise<boolean>((resolve) => {
            askResolverRef.current = resolve;
            setAskPrompt({ reasons, pageTitle });
            setMobilePane('belly');
          }),
        onRestricted: (message) => {
          setRestrictedMessage(message);
          setRun(null);
          setMobilePane('belly');
        },
      }
    );

    setIsCollecting(false);
    if (finished) {
      setRun(finished);
      await saveRun(finished);
      const refreshed = await loadRuns();
      setHistory(refreshed);
    }
  }, [activeFixture, settings]);

  // Keyboard shortcuts: Esc stops, Alt+Shift+S starts or stops
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && engineRef.current?.isRunning()) {
        e.preventDefault();
        engineRef.current.stop();
      } else if (e.altKey && e.shiftKey && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void handleStartOrStop();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleStartOrStop]);

  const handleAskDecision = (approved: boolean) => {
    setAskPrompt(null);
    const resolve = askResolverRef.current;
    askResolverRef.current = null;
    resolve?.(approved);
  };

  const handleShowOnPage = (item: Item) => {
    const engine = engineRef.current;
    const overlay = overlayRef.current;
    if (!engine || !overlay) return;
    setMobilePane('stage');
    const el = engine.getElementForItem(item.key);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setTimeout(() => {
        const rect = el.getBoundingClientRect();
        overlay.highlightRect(rect, item.kind === 'heading' ? `H${item.level ?? 2}` : item.kind);
      }, 280);
    } else if (stageScrollRef.current) {
      overlay.showNote('Element is not currently mounted on screen.');
    }
  };

  const handleSettingsChange = async (next: Settings) => {
    setSettings(next);
    overlayRef.current?.setSpeed(next.speed);
    await saveSettings(next);
  };

  const handleDeleteRun = async (id: string) => {
    await deleteRun(id);
    const refreshed = await loadRuns();
    setHistory(refreshed);
    if (run?.id === id) setRun(null);
  };

  const handleClearHistory = async () => {
    await clearAllRuns();
    setHistory([]);
    setRun(null);
  };

  const handleFixtureChange = (nextId: FixtureId) => {
    if (engineRef.current?.isRunning()) {
      engineRef.current.stop();
    }
    setFixtureId(nextId);
    setRestrictedMessage(null);
    setAskPrompt(null);
  };

  return (
    <div className="dl-shell" data-mobile-pane={mobilePane} data-state={isCollecting ? 'collecting' : 'idle'}>
      <div className="dl-stage-column">
        <header className="dl-topbar">
          <div className="dl-brand">
            <SpiderMark size={20} />
            <span>Dragline</span>
          </div>

          <div className="dl-topbar-controls">
            <label className="dl-fixture-select-wrap" htmlFor="fixture-select">
              <span>Page</span>
              <select
                id="fixture-select"
                className="dl-select"
                value={fixtureId}
                onChange={(e) => handleFixtureChange(e.target.value as FixtureId)}
              >
                {FIXTURES.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.label}
                  </option>
                ))}
              </select>
            </label>

            <button
              type="button"
              className="dl-primary-btn"
              data-variant={isCollecting ? 'stop' : 'start'}
              onClick={() => void handleStartOrStop()}
            >
              <SpiderMark size={16} />
              <span>{isCollecting ? 'Stop' : 'Start spider'}</span>
            </button>
          </div>
        </header>

        <FixtureStage fixtureId={fixtureId} scrollContainerRef={stageScrollRef} />

        <footer className="dl-stage-footer">
          <span>Created by Khaled, 2026 · Local only, no data leaves your computer</span>
          <span className="dl-shortcut">Alt+Shift+S · Esc</span>
        </footer>
      </div>

      <div className="dl-mobile-switch" role="group" aria-label="Switch view">
        <button
          type="button"
          aria-pressed={mobilePane === 'stage'}
          onClick={() => setMobilePane('stage')}
        >
          Page
        </button>
        <button
          type="button"
          aria-pressed={mobilePane === 'belly'}
          onClick={() => setMobilePane('belly')}
        >
          Belly{run ? ` (${run.counts.items})` : ''}
        </button>
      </div>

      <BellyPanel
        run={run}
        history={history}
        settings={settings}
        restrictedMessage={restrictedMessage}
        askPrompt={askPrompt}
        onAskDecision={handleAskDecision}
        onShowOnPage={handleShowOnPage}
        onSelectHistoryRun={(selected) => {
          setRun(selected);
          setRestrictedMessage(null);
          setAskPrompt(null);
        }}
        onDeleteRun={(id) => void handleDeleteRun(id)}
        onClearHistory={() => void handleClearHistory()}
        onSettingsChange={(next) => void handleSettingsChange(next)}
        onStop={handleStop}
        onStart={() => void handleStartOrStop()}
      />
    </div>
  );
}
