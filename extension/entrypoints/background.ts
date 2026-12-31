import { validatePortMessage } from '../../src/messaging/schemas';
import {
  detectSensitiveUrl,
  isRestrictedUrl,
  RESTRICTED_PAGE_MESSAGE,
} from '../../src/security/sensitive';
import { loadSettings, saveRun } from '../../src/storage/db';
import type { Run, Settings } from '../../src/types/models';

interface ActiveTabSession {
  runId: string;
  origin: string;
  userStopped: boolean;
  resuming: boolean;
  settings: Settings;
}

const activeSessionByTab = new Map<number, ActiveTabSession>();
const runsInMemory = new Map<string, Run>();
const saveTimers = new Map<string, ReturnType<typeof setTimeout>>();
const saveQueue = new Map<string, Promise<void>>();
const livePorts = new Set<number>();
let latestRunSnapshot: Run | null = null;

function safeOrigin(url: string): string {
  try {
    return new URL(url).origin;
  } catch {
    return '';
  }
}

function broadcastToPanel(payload: unknown): void {
  void chrome.runtime.sendMessage(payload).catch(() => {
    // Side panel may not be open yet; persisted runs remain in IndexedDB.
  });
}

function enqueueSave(run: Run, immediate = false): Promise<void> {
  const runId = run.id;
  const snapshot: Run = {
    ...run,
    items: [...run.items],
    colors: [...run.colors],
    fonts: [...run.fonts],
  };

  const runWrite = () => {
    const prev = saveQueue.get(runId) ?? Promise.resolve();
    const next = prev
      .then(() => saveRun(snapshot))
      .catch(() => {
        // Ignore storage errors safely.
      });
    saveQueue.set(runId, next);
    return next;
  };

  if (immediate) {
    const pendingTimer = saveTimers.get(runId);
    if (pendingTimer) {
      clearTimeout(pendingTimer);
      saveTimers.delete(runId);
    }
    return runWrite();
  }

  if (!saveTimers.has(runId)) {
    const timer = setTimeout(() => {
      saveTimers.delete(runId);
      const latest = runsInMemory.get(runId);
      if (latest) void enqueueSave(latest, true);
    }, 350);
    saveTimers.set(runId, timer);
  }
  return Promise.resolve();
}

async function injectSpider(tabId: number): Promise<void> {
  await chrome.scripting.executeScript({
    target: { tabId },
    files: ['spider.js'],
  });
}

async function toggleOnTab(tab: chrome.tabs.Tab): Promise<void> {
  const tabId = tab.id;
  if (tabId === undefined) return;

  // CRITICAL: Call sidePanel.open() FIRST, synchronously before any await!
  void chrome.sidePanel.open({ tabId }).catch(() => {
    // Ignore if browser rejects outside gesture.
  });

  const url = tab.url ?? '';
  if (isRestrictedUrl(url)) {
    broadcastToPanel({
      type: 'panel:restricted',
      message: url ? RESTRICTED_PAGE_MESSAGE : 'Click the spider in the toolbar, or press Alt+Shift+S.',
    });
    return;
  }

  // Second click on toolbar icon stops an active run cleanly (and disables auto-resume).
  const existing = activeSessionByTab.get(tabId);
  if (existing) {
    existing.userStopped = true;
    activeSessionByTab.delete(tabId);
    void chrome.tabs.sendMessage(tabId, { type: 'control:stop', runId: existing.runId }).catch(() => {});
    return;
  }

  const settings = await loadSettings();
  const runId = `run-${Date.now()}-${tabId}`;
  activeSessionByTab.set(tabId, {
    runId,
    origin: safeOrigin(url),
    userStopped: false,
    resuming: false,
    settings,
  });

  try {
    await injectSpider(tabId);
  } catch {
    activeSessionByTab.delete(tabId);
    broadcastToPanel({
      type: 'panel:restricted',
      message: RESTRICTED_PAGE_MESSAGE,
    });
  }
}

export function registerBackground(): void {
  chrome.action.onClicked.addListener((tab) => {
    void toggleOnTab(tab);
  });

  chrome.commands.onCommand.addListener(async (command) => {
    if (command !== 'toggle-dragline') return;
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab) void toggleOnTab(tab);
  });

  chrome.runtime.onMessage.addListener((msg: unknown, sender, sendResponse) => {
    if (sender.id !== chrome.runtime.id) return;
    if (!msg || typeof msg !== 'object') return;
    const type = (msg as { type?: string }).type;

    if (type === 'panel:start') {
      void chrome.tabs.query({ active: true, currentWindow: true }).then(([tab]) => {
        if (tab) void toggleOnTab(tab);
      });
    } else if (type === 'panel:sync') {
      sendResponse({ run: latestRunSnapshot });
    }
  });

  // Automatically continue crawling when the user navigates or a same-origin page reloads mid-run.
  chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
    if (changeInfo.status !== 'complete' || livePorts.has(tabId)) return;
    const session = activeSessionByTab.get(tabId);
    if (!session || session.userStopped || !session.settings.followRouteChanges) return;

    const url = tab.url ?? '';
    if (!url || isRestrictedUrl(url)) {
      activeSessionByTab.delete(tabId);
      return;
    }
    // Safety guard: never auto-resume onto sensitive banking/email/chat pages or cross-origin redirects.
    if (session.origin && safeOrigin(url) !== session.origin) {
      activeSessionByTab.delete(tabId);
      return;
    }
    if (detectSensitiveUrl(url, tab.title ?? '').reasons.length > 0) {
      activeSessionByTab.delete(tabId);
      return;
    }

    const existingRun = runsInMemory.get(session.runId);
    if (!existingRun) return;
    if (
      existingRun.counts.screens >= session.settings.maxScreens ||
      Date.now() - existingRun.startedAt >= session.settings.maxMinutes * 60 * 1000 ||
      existingRun.counts.items >= session.settings.maxItems
    ) {
      activeSessionByTab.delete(tabId);
      return;
    }

    session.resuming = true;
    void injectSpider(tabId).catch(() => {
      activeSessionByTab.delete(tabId);
    });
  });

  chrome.runtime.onConnect.addListener((port) => {
    if (port.name !== 'dragline-crawl') return;
    const senderTabId = port.sender?.tab?.id;
    const session = senderTabId !== undefined ? activeSessionByTab.get(senderTabId) : undefined;
    let activeRunId = session?.runId;
    let receivedFinish = false;
    if (senderTabId !== undefined) livePorts.add(senderTabId);

    if (port.sender?.id === chrome.runtime.id) {
      void loadSettings().then((settings) => {
        if (session) session.settings = settings;
        const resumeRun =
          session?.resuming && session.runId ? runsInMemory.get(session.runId) : undefined;
        if (session) session.resuming = false;

        try {
          port.postMessage({
            type: 'run:config',
            settings,
            resumeFrom: resumeRun
              ? {
                  runId: resumeRun.id,
                  startedAt: resumeRun.startedAt,
                  screens: resumeRun.counts.screens,
                  redacted: resumeRun.counts.redacted,
                  items: resumeRun.items.slice(-200),
                  colors: resumeRun.colors.slice(0, 120),
                  fonts: resumeRun.fonts.slice(0, 80),
                  theme: resumeRun.theme,
                }
              : undefined,
          });
        } catch {
          // Ignore if port closed before config arrived.
        }
      });
    }

    port.onMessage.addListener((raw: unknown) => {
      const incomingRunId =
        raw && typeof raw === 'object' && 'runId' in raw
          ? String((raw as { runId?: unknown }).runId ?? '')
          : '';
      const check = validatePortMessage(raw, {
        expectedSenderId: chrome.runtime.id,
        senderId: port.sender?.id,
        expectedTabId: senderTabId,
        senderTabId,
      });

      if (!check.ok) {
        // Hard-disconnect ONLY on sender/tab identity violations; never kill a whole
        // crawl just because one data batch on a massive site had a schema edge case.
        if (check.error === 'Sender ID mismatch' || check.error === 'Tab does not match active run') {
          port.disconnect();
        }
        return;
      }

      const msg = check.data;
      if (msg.type === 'run:start') {
        activeRunId = msg.runId;
        if (senderTabId !== undefined) {
          const cur = activeSessionByTab.get(senderTabId);
          if (cur) {
            cur.runId = msg.runId;
            cur.origin = safeOrigin(msg.page.url) || cur.origin;
          }
        }
        const next: Run = {
          id: msg.runId,
          tabId: senderTabId ?? 'tab',
          page: msg.page,
          startedAt: Date.now(),
          status: 'collecting',
          counts: {
            words: 0,
            images: 0,
            links: 0,
            colors: 0,
            fonts: 0,
            items: 0,
            screens: 0,
            redacted: 0,
          },
          theme: {
            cssVariables: [],
            radii: [],
            shadows: [],
            spacingSteps: [],
            breakpoints: [],
            colorScheme: 'unknown',
            unreadableStylesheets: [],
          },
          items: [],
          colors: [],
          fonts: [],
        };
        runsInMemory.set(msg.runId, next);
        latestRunSnapshot = next;
        void enqueueSave(next, true);
        broadcastToPanel({ type: 'panel:update', run: next, historyUpdated: true });
      } else if (msg.type === 'crawl:batch') {
        if (activeRunId && incomingRunId && msg.runId !== activeRunId) {
          port.disconnect();
          return;
        }
        let current = runsInMemory.get(msg.runId);
        if (!current) {
          current = {
            id: msg.runId,
            tabId: senderTabId ?? 'tab',
            page: {
              title: (port.sender?.tab?.title || 'Page').slice(0, 500),
              url: (port.sender?.tab?.url || '').slice(0, 2048),
              host: (() => {
                try {
                  return new URL(port.sender?.tab?.url || '').hostname.slice(0, 255);
                } catch {
                  return 'page';
                }
              })(),
              description: '',
              language: 'en',
              openGraph: [],
              twitter: [],
              jsonLd: [],
            },
            startedAt: Date.now(),
            status: 'collecting',
            counts: msg.counts,
            theme: msg.theme ?? {
              cssVariables: [],
              radii: [],
              shadows: [],
              spacingSteps: [],
              breakpoints: [],
              colorScheme: 'unknown',
              unreadableStylesheets: [],
            },
            items: [],
            colors: [],
            fonts: [],
          };
          runsInMemory.set(msg.runId, current);
        }

        const byKey = new Map(current.items.map((it) => [it.key, it]));
        for (const it of msg.items) {
          byKey.set(it.key, it);
        }
        current.items = Array.from(byKey.values());
        // Preserve colors/fonts when secondary delta chunks send empty arrays.
        if (msg.colors.length > 0 || msg.counts.colors === 0) current.colors = msg.colors;
        if (msg.fonts.length > 0 || msg.counts.fonts === 0) current.fonts = msg.fonts;
        if (msg.theme) current.theme = msg.theme;
        current.counts = {
          ...msg.counts,
          items: Math.max(msg.counts.items, current.items.length),
        };
        latestRunSnapshot = { ...current };
        void enqueueSave(current, false);
        broadcastToPanel({ type: 'panel:update', run: latestRunSnapshot });
      } else if (msg.type === 'run:finish') {
        receivedFinish = true;
        const current = runsInMemory.get(msg.runId);
        if (current) {
          current.status = msg.status;
          current.stopReason = msg.stopReason;
          current.counts = {
            ...msg.counts,
            items: Math.max(msg.counts.items, current.items.length),
          };
          current.endedAt = Date.now();
          if (msg.errorMessage) current.errorMessage = msg.errorMessage;
          const finalSnapshot: Run = { ...current, items: [...current.items] };
          latestRunSnapshot = finalSnapshot;
          void enqueueSave(finalSnapshot, true).then(() => {
            saveQueue.delete(msg.runId);
          });
          broadcastToPanel({ type: 'panel:update', run: finalSnapshot, historyUpdated: true });
          runsInMemory.delete(msg.runId);
        }
        if (senderTabId !== undefined) activeSessionByTab.delete(senderTabId);
      }
    });

    port.onDisconnect.addListener(() => {
      if (senderTabId !== undefined) livePorts.delete(senderTabId);
      // Flush any unsaved run data immediately before deciding whether to keep session alive.
      if (activeRunId) {
        const pending = runsInMemory.get(activeRunId);
        if (pending) void enqueueSave(pending, true);
      }
      // If the page navigated away before sending run:finish, keep session alive so
      // tabs.onUpdated can seamlessly resume the crawl on the next same-origin page.
      if (receivedFinish || session?.userStopped || !session?.settings.followRouteChanges) {
        if (senderTabId !== undefined) activeSessionByTab.delete(senderTabId);
      }
    });
  });
}

registerBackground();
export default registerBackground;
