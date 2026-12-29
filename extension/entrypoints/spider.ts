import { CrawlEngine, type ResumeSeed } from '../../src/crawl/engine';
import { SpiderOverlay } from '../../src/spider/overlay';
import { DEFAULT_SETTINGS, type Settings } from '../../src/types/models';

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
        const incoming = (msg as { settings: Settings; resumeFrom?: ResumeSeed });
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

  const safePost = (payload: unknown) => {
    try {
      port.postMessage(payload);
    } catch {
      // Port may already be closed if user closed side panel or navigated away.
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
      const el = document.querySelector(msg.selector);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        setTimeout(() => overlay.highlightRect(el.getBoundingClientRect()), 260);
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
          lastRunId = run.id;
          if (!sentStart) {
            sentStart = true;
            safePost({
              type: 'run:start',
              runId: run.id,
              page: run.page,
            });
          }
          safePost({
            type: 'crawl:batch',
            runId: run.id,
            screen: run.counts.screens,
            items: run.items.slice(-200).map(({ rect: _r, ...rest }) => rest),
            colors: run.colors.slice(0, 200).map(({ oklab: _o, ...rest }) => rest),
            fonts: run.fonts.slice(0, 100),
            theme: run.theme,
            counts: run.counts,
          });
        },
        onAskFirst: async (reasons, pageTitle) => {
          return new Promise<boolean>((resolve) => {
            overlay.showNote(
              `Skipped “${pageTitle.slice(0, 32)}” — contains ${reasons.join(', ')}.`
            );
            resolve(false);
          });
        },
        onRestricted: (msg) => {
          overlay.showNote(msg);
        },
      }
    );

    if (finished) {
      safePost({
        type: 'run:finish',
        runId: finished.id || lastRunId,
        status:
          finished.status === 'done'
            ? 'done'
            : finished.status === 'stopped'
            ? 'stopped'
            : 'limit_reached',
        stopReason: finished.stopReason ?? 'bottom',
        counts: finished.counts,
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

void runSpiderOnPage();
