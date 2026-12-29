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
      message: RESTRICTED_PAGE_MESSAGE,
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

  chrome.runtime.onMessage.addListener((msg: unknown, sender) => {
    if (sender.id !== chrome.runtime.id) return;
    if (msg && typeof msg === 'object' && (msg as { type?: string }).type === 'panel:start') {
      void chrome.tabs.query({ active: true, currentWindow: true }).then(([tab]) => {
        if (tab) void toggleOnTab(tab);
      });
    }
  });

  // Automatically continue crawling when the user navigates or a same-origin page reloads mid-run.
  chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
    if (changeInfo.status !== 'complete') return;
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

    port.onMessage.addListener(async (raw: unknown) => {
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
        port.disconnect();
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
        await saveRun(next);
        broadcastToPanel({ type: 'panel:update', run: next });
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
              title: port.sender?.tab?.title || 'Page',
              url: port.sender?.tab?.url || '',
              host: (() => {
                try {
                  return new URL(port.sender?.tab?.url || '').hostname;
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
        current.colors = msg.colors;
        current.fonts = msg.fonts;
        if (msg.theme) current.theme = msg.theme;
        current.counts = msg.counts;
        await saveRun(current);
        broadcastToPanel({ type: 'panel:update', run: { ...current } });
      } else if (msg.type === 'run:finish') {
        receivedFinish = true;
        const current = runsInMemory.get(msg.runId);
        if (current) {
          current.status = msg.status;
          current.stopReason = msg.stopReason;
          current.counts = msg.counts;
          current.endedAt = Date.now();
          await saveRun(current);
          broadcastToPanel({ type: 'panel:update', run: { ...current } });
          runsInMemory.delete(msg.runId);
        }
        if (senderTabId !== undefined) activeSessionByTab.delete(senderTabId);
      }
    });

    port.onDisconnect.addListener(() => {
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
