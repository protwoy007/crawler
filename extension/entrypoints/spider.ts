import { CrawlEngine } from '../../src/crawl/engine';
import { SpiderOverlay } from '../../src/spider/overlay';
import { loadSettings } from '../../src/storage/db';

declare global {
  interface Window {
    __draglineActive?: boolean;
  }
}

/**
 * Unlisted MV3 content script injected on demand when the user clicks the
 * toolbar icon. Guarded against double-injection and never alters host DOM.
 */
async function runSpiderOnPage(): Promise<void> {
  if (window.__draglineActive) {
    window.dispatchEvent(new CustomEvent('dragline:stop'));
    return;
  }
  window.__draglineActive = true;

  const port = chrome.runtime.connect({ name: 'dragline-crawl' });
  const engine = new CrawlEngine();
  const settings = await loadSettings();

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

  let sentStart = false;
  let lastRunId = '';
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
      { scope, overlay, settings },
      {
        onRunUpdate: (run) => {
          lastRunId = run.id;
          if (!sentStart) {
            sentStart = true;
            port.postMessage({
              type: 'run:start',
              runId: run.id,
              page: run.page,
            });
          }
          port.postMessage({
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
            // Simple non-blocking confirmation note inside the closed shadow root overlay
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
      port.postMessage({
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
    port.disconnect();
    window.__draglineActive = false;
  }
}

void runSpiderOnPage();
