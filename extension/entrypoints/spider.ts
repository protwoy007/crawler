import { CrawlEngine, type ResumeSeed } from '../../src/crawl/engine';
import {
  chunkItemsForPort,
  sanitizeColorsForPort,
  sanitizeFontsForPort,
  sanitizeItemForPort,
  sanitizePageInfoForPort,
  sanitizeThemeForPort,
} from '../../src/messaging/schemas';
import { SpiderOverlay } from '../../src/spider/overlay';
import { DEFAULT_SETTINGS, type Run, type Settings } from '../../src/types/models';

declare global {
  interface Window {
    __draglineActive?: boolean;
  }
}

interface ConfigPayload {
  settings: Settings;
  resumeFrom?: ResumeSeed;
}

/**
 * Waits for the extension background worker to send the user's saved settings
 * (and optional resume state after a same-origin navigation) over the port so
 * we never touch IndexedDB on target websites.
 */
function requestConfigFromBackground(port: chrome.runtime.Port): Promise<ConfigPayload> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (config: ConfigPayload) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      port.onMessage.removeListener(onConfig);
      resolve(config);
    };

    const onConfig = (msg: unknown) => {
      if (
        msg &&
        typeof msg === 'object' &&
        (msg as { type?: string }).type === 'run:config' &&
        (msg as { settings?: Settings }).settings
      ) {
        const incoming = msg as { settings: Settings; resumeFrom?: ResumeSeed };
        finish({
          settings: {
            ...DEFAULT_SETTINGS,
            ...incoming.settings,
            collectionScope: {
              ...DEFAULT_SETTINGS.collectionScope,
              ...(incoming.settings.collectionScope ?? {}),
            },
          },
          resumeFrom: incoming.resumeFrom,
        });
      }
    };

    const timer = setTimeout(() => {
      finish({
        settings: {
          ...DEFAULT_SETTINGS,
          collectionScope: { ...DEFAULT_SETTINGS.collectionScope },
        },
      });
    }, 1500);

    port.onMessage.addListener(onConfig);
  });
}

/**
 * Unlisted MV3 content script injected on demand when the user clicks the
 * toolbar icon (or auto-resumed after a same-origin page change mid-crawl).
 * Guarded against double-injection and never alters host DOM or storage.
 */
async function runSpiderOnPage(): Promise<void> {
  if (window.__draglineActive) {
    window.dispatchEvent(new CustomEvent('dragline:stop'));
    return;
  }
  window.__draglineActive = true;

  const port = chrome.runtime.connect({ name: 'dragline-crawl' });
  const engine = new CrawlEngine();
  const { settings, resumeFrom } = await requestConfigFromBackground(port);

  const safePost = (payload: unknown): boolean => {
    try {
      port.postMessage(payload);
      return true;
    } catch {
      // Port may already be closed if user navigated away.
      return false;
    }
  };

  const overlay = new SpiderOverlay({
    onStopClick: () => engine.stop(),
    getAnchorBounds: () => ({
      left: 0,
      top: 0,
      width: window.innerWidth,
      height: window.innerHeight,
    }),
    isDarkSurface: () => {
      const bg = window.getComputedStyle(document.body).backgroundColor;
      const m = bg.match(/\d+/g);
      if (!m || m.length < 3) return false;
      const luma = (0.299 * Number(m[0]) + 0.587 * Number(m[1]) + 0.114 * Number(m[2])) / 255;
      return luma < 0.45;
    },
  });

  let sentStart = Boolean(resumeFrom);
  let lastRunId = resumeFrom?.runId ?? '';
  let lastThemeHash = '';
  const sentItemSeen = new Map<string, number>();
  if (resumeFrom?.items) {
    for (const it of resumeFrom.items) {
      sentItemSeen.set(it.key, it.seen);
    }
  }

  const sendRunSnapshot = (run: Run, forceTheme: boolean) => {
    lastRunId = run.id;
    const safePage = sanitizePageInfoForPort(run.page);
    if (!sentStart) {
      sentStart = true;
      safePost({
        type: 'run:start',
        runId: run.id,
        page: safePage,
      });
    }

    // Collect only new or updated items (delta) so huge feeds like Facebook never
    // exceed MAX_MESSAGE_BYTES or lose items beyond the last 200.
    const deltaItems = [];
    for (const rawItem of run.items) {
      const prevSeen = sentItemSeen.get(rawItem.key);
      if (prevSeen === undefined || rawItem.seen > prevSeen) {
        deltaItems.push(sanitizeItemForPort(rawItem));
      }
    }

    const safeColors = sanitizeColorsForPort(run.colors);
    const safeFonts = sanitizeFontsForPort(run.fonts);
    const safeTheme = sanitizeThemeForPort(run.theme);
    const themeSig = `${safeTheme.cssVariables.length}:${safeTheme.radii.length}:${safeTheme.shadows.length}:${safeTheme.colorScheme}:${safeTheme.themeColor ?? ''}`;
    const shouldIncludeTheme = forceTheme || themeSig !== lastThemeHash;

    const chunks = chunkItemsForPort(deltaItems);
    if (chunks.length === 0) {
      safePost({
        type: 'crawl:batch',
        runId: run.id,
        screen: run.counts.screens,
        items: [],
        colors: safeColors,
        fonts: safeFonts,
        ...(shouldIncludeTheme ? { theme: safeTheme } : {}),
        counts: run.counts,
      });
      if (shouldIncludeTheme) lastThemeHash = themeSig;
      return;
    }

    for (let i = 0; i < chunks.length; i += 1) {
      const chunk = chunks[i]!;
      const isFirst = i === 0;
      const posted = safePost({
        type: 'crawl:batch',
        runId: run.id,
        screen: run.counts.screens,
        items: chunk,
        colors: isFirst ? safeColors : [],
        fonts: isFirst ? safeFonts : [],
        ...(isFirst && shouldIncludeTheme ? { theme: safeTheme } : {}),
        counts: run.counts,
      });
      if (posted) {
        for (const it of chunk) sentItemSeen.set(it.key, it.seen);
        if (isFirst && shouldIncludeTheme) lastThemeHash = themeSig;
      }
    }
  };

  const onStop = () => engine.stop();
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') engine.stop();
  };
  window.addEventListener('dragline:stop', onStop);
  window.addEventListener('keydown', onKeyDown);

  const onMessage = (msg: { type?: string; selector?: string; tokenId?: string }) => {
    if (msg.type === 'control:stop') {
      engine.stop();
    } else if (msg.type === 'control:highlight' && msg.selector) {
      try {
        const el = document.querySelector(msg.selector);
        if (el) {
          el.scrollIntoView({ behavior: 'smooth', block: 'center' });
          setTimeout(() => overlay.highlightRect(el.getBoundingClientRect()), 260);
        }
      } catch {
        // Ignore invalid CSS selectors safely.
      }
    }
  };
  chrome.runtime.onMessage.addListener(onMessage);

  try {
    const scope = (document.body ?? document.documentElement) as HTMLElement;
    const finished = await engine.run(
      { scope, overlay, settings, resumeFrom },
      {
        onRunUpdate: (run) => {
          sendRunSnapshot(run, false);
        },
        onAskFirst: async (reasons, pageTitle) => {
          const msg = `Skipped “${pageTitle.slice(0, 48)}” — contains ${reasons.join(', ')}.`;
          overlay.showNote(msg);
          void chrome.runtime.sendMessage({ type: 'panel:restricted', message: msg }).catch(() => {});
          return false;
        },
        onRestricted: (msg) => {
          overlay.showNote(msg);
          void chrome.runtime.sendMessage({ type: 'panel:restricted', message: msg }).catch(() => {});
        },
      }
    );

    if (finished) {
      // Flush any final items/theme/colors/fonts before marking run complete.
      sendRunSnapshot(finished, true);
      safePost({
        type: 'run:finish',
        runId: finished.id || lastRunId,
        status:
          finished.status === 'done'
            ? 'done'
            : finished.status === 'stopped'
            ? 'stopped'
            : finished.status === 'error'
            ? 'error'
            : 'limit_reached',
        stopReason: finished.stopReason ?? 'bottom',
        counts: finished.counts,
        ...(finished.errorMessage ? { errorMessage: finished.errorMessage.slice(0, 500) } : {}),
      });
    }
  } finally {
    chrome.runtime.onMessage.removeListener(onMessage);
    window.removeEventListener('dragline:stop', onStop);
    window.removeEventListener('keydown', onKeyDown);
    overlay.destroy();
    try {
      port.disconnect();
    } catch {
      // Ignore already disconnected port.
    }
    window.__draglineActive = false;
  }
}

// "Show on page" must keep working after the crawl has finished.
const flags = window as Window & { __draglineLocate?: boolean };
if (!flags.__draglineLocate) {
  flags.__draglineLocate = true;
  chrome.runtime.onMessage.addListener((msg: { type?: string; selector?: string }) => {
    if (msg.type !== 'control:highlight' || !msg.selector || window.__draglineActive) return;
    let el: Element | null = null;
    try {
      el = document.querySelector(msg.selector);
    } catch {
      return;
    }
    if (!el) return;
    el.scrollIntoView({ block: 'center' });
    const r = el.getBoundingClientRect();
    const host = document.createElement('div');
    const box = document.createElement('div');
    box.style.cssText = `position:fixed;pointer-events:none;z-index:2147483647;border:3px solid #E8B84B;border-radius:4px;left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px`;
    host.attachShadow({ mode: 'closed' }).append(box);
    document.documentElement.append(host);
    setTimeout(() => host.remove(), 1600);
  });
}

void runSpiderOnPage();
