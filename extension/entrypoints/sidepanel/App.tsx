import React, { useEffect, useState } from 'react';
import { clearAllRuns, deleteRun, loadRuns, loadSettings, saveSettings } from '../../../src/storage/db';
import { DEFAULT_SETTINGS, type Item, type Run, type Settings } from '../../../src/types/models';
import { BellyPanel } from '../../../src/ui/BellyPanel';

export function SidePanelApp() {
  const [run, setRun] = useState<Run | null>(null);
  const [history, setHistory] = useState<Run[]>([]);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [restrictedMessage, setRestrictedMessage] = useState<string | null>(null);

  useEffect(() => {
    const root = document.documentElement;
    if (settings.theme === 'system') {
      root.removeAttribute('data-theme');
    } else {
      root.setAttribute('data-theme', settings.theme);
    }
  }, [settings.theme]);

  useEffect(() => {
    void (async () => {
      const [runs, prefs] = await Promise.all([loadRuns(), loadSettings()]);
      setHistory(runs);
      setSettings(prefs);
      if (runs[0]) setRun((prev) => prev ?? runs[0]);

      // Pull latest in-memory active run in case the crawl started before mount.
      try {
        const synced = (await chrome.runtime.sendMessage({ type: 'panel:sync' })) as
          | { run?: Run | null }
          | undefined;
        if (synced?.run) {
          setRestrictedMessage(null);
          setRun(synced.run);
        }
      } catch {
        // Ignore if background worker is spinning up.
      }
    })();

    const onMessage = (msg: {
      type?: string;
      run?: Run;
      message?: string;
      historyUpdated?: boolean;
    }) => {
      if (msg.type === 'panel:update' && msg.run) {
        const incoming = msg.run;
        setRestrictedMessage(null);
        setRun(incoming);
        setHistory((prev) => {
          const rest = prev.filter((r) => r.id !== incoming.id);
          return [incoming, ...rest].slice(0, 50);
        });
        if (
          msg.historyUpdated ||
          incoming.status === 'done' ||
          incoming.status === 'stopped' ||
          incoming.status === 'limit_reached' ||
          incoming.status === 'error'
        ) {
          void loadRuns().then((runs) => {
            if (runs.length > 0) setHistory(runs);
          });
        }
      } else if (msg.type === 'panel:restricted' && msg.message) {
        setRestrictedMessage(msg.message);
      }
    };
    chrome.runtime.onMessage.addListener(onMessage);
    return () => chrome.runtime.onMessage.removeListener(onMessage);
  }, []);

  const handleShowOnPage = async (item: Item) => {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const tabId = typeof run?.tabId === 'number' ? run.tabId : tab?.id;
    if (tabId !== undefined && item.selector) {
      void chrome.tabs.sendMessage(tabId, {
        type: 'control:highlight',
        selector: item.selector,
      });
    }
  };

  return (
    <div style={{ height: '100dvh', display: 'flex', flexDirection: 'column' }}>
      <BellyPanel
        run={run}
        history={history}
        settings={settings}
        restrictedMessage={restrictedMessage}
        askPrompt={null}
        onAskDecision={() => {}}
        onShowOnPage={(item) => void handleShowOnPage(item)}
        onSelectHistoryRun={(selected) => setRun(selected)}
        onDeleteRun={(id) => {
          void deleteRun(id)
            .then(loadRuns)
            .then((runs) => {
              setHistory(runs);
              setRun((prev) => (prev?.id === id ? runs[0] ?? null : prev));
            });
        }}
        onClearHistory={() => {
          void clearAllRuns().then(() => {
            setHistory([]);
            setRun(null);
          });
        }}
        onSettingsChange={(next) => {
          setSettings(next);
          void saveSettings(next);
        }}
        onStop={() => {
          void chrome.tabs.query({ active: true, currentWindow: true }).then(([tab]) => {
            const tabId = typeof run?.tabId === 'number' ? run.tabId : tab?.id;
            if (tabId !== undefined && run) {
              void chrome.tabs.sendMessage(tabId, { type: 'control:stop', runId: run.id });
            }
          });
        }}
        onStart={() => {
          void chrome.runtime.sendMessage({ type: 'panel:start' });
        }}
      />
    </div>
  );
}
