import { validatePortMessage } from '../../src/messaging/schemas';
import { isRestrictedUrl, RESTRICTED_PAGE_MESSAGE } from '../../src/security/sensitive';
import { loadSettings, saveRun } from '../../src/storage/db';
import type { Run } from '../../src/types/models';

const activeRunByTab = new Map<number, string>();
const runsInMemory = new Map<string, Run>();

function broadcastToPanel(payload: unknown): void {
  void chrome.runtime.sendMessage(payload).catch(() => {
    // Side panel may not be open yet; persisted runs remain in IndexedDB.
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

  // Second click on toolbar icon stops an active run.
  if (activeRunByTab.has(tabId)) {
    const runId = activeRunByTab.get(tabId)!;
    void chrome.tabs.sendMessage(tabId, { type: 'control:stop', runId }).catch(() => {});
    return;
  }

  const runId = `run-${Date.now()}-${tabId}`;
  activeRunByTab.set(tabId, runId);

  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ['spider.js'],
    });
  } catch {
    activeRunByTab.delete(tabId);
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

  chrome.runtime.onConnect.addListener((port) => {
    if (port.name !== 'dragline-crawl') return;
    const senderTabId = port.sender?.tab?.id;
    let activeRunId = senderTabId !== undefined ? activeRunByTab.get(senderTabId) : undefined;

    if (port.sender?.id === chrome.runtime.id) {
      void loadSettings().then((settings) => {
        try {
          port.postMessage({ type: 'run:config', settings });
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
        if (senderTabId !== undefined) activeRunByTab.set(senderTabId, msg.runId);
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
        if (senderTabId !== undefined) activeRunByTab.delete(senderTabId);
      }
    });

    port.onDisconnect.addListener(() => {
      if (senderTabId !== undefined) activeRunByTab.delete(senderTabId);
    });
  });
}

registerBackground();
export default registerBackground;
