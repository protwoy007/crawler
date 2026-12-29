import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import { DEFAULT_SETTINGS, type Run, type Settings } from '../types/models';

interface DraglineDB extends DBSchema {
  runs: {
    key: string;
    value: Run;
    indexes: { 'by-started': number };
  };
  settings: {
    key: string;
    value: Settings;
  };
}

let dbPromise: Promise<IDBPDatabase<DraglineDB>> | null = null;

function getDb(): Promise<IDBPDatabase<DraglineDB>> {
  if (!dbPromise) {
    dbPromise = openDB<DraglineDB>('dragline-specimen-db', 1, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('runs')) {
          const store = db.createObjectStore('runs', { keyPath: 'id' });
          store.createIndex('by-started', 'startedAt');
        }
        if (!db.objectStoreNames.contains('settings')) {
          db.createObjectStore('settings');
        }
      },
    });
  }
  return dbPromise;
}

/** Strips ephemeral DOM bounding boxes before persisting runs locally. */
function serializeRunForStorage(run: Run): Run {
  return {
    ...run,
    items: run.items.map(({ rect: _rect, ...rest }) => rest),
  };
}

export async function saveRun(run: Run): Promise<void> {
  try {
    const db = await getDb();
    await db.put('runs', serializeRunForStorage(run));
  } catch {
    // Graceful fallback if private browsing blocks IndexedDB.
  }
}

export async function loadRuns(): Promise<Run[]> {
  try {
    const db = await getDb();
    const all = await db.getAllFromIndex('runs', 'by-started');
    return all.reverse();
  } catch {
    return [];
  }
}

export async function deleteRun(id: string): Promise<void> {
  try {
    const db = await getDb();
    await db.delete('runs', id);
  } catch {
    // Ignore storage errors safely.
  }
}

export async function clearAllRuns(): Promise<void> {
  try {
    const db = await getDb();
    await db.clear('runs');
  } catch {
    // Ignore storage errors safely.
  }
}

export async function loadSettings(): Promise<Settings> {
  try {
    const db = await getDb();
    const saved = await db.get('settings', 'prefs');
    if (!saved) return { ...DEFAULT_SETTINGS, collectionScope: { ...DEFAULT_SETTINGS.collectionScope } };
    return {
      ...DEFAULT_SETTINGS,
      ...saved,
      collectionScope: {
        ...DEFAULT_SETTINGS.collectionScope,
        ...(saved.collectionScope ?? {}),
      },
    };
  } catch {
    return { ...DEFAULT_SETTINGS, collectionScope: { ...DEFAULT_SETTINGS.collectionScope } };
  }
}

export async function saveSettings(settings: Settings): Promise<void> {
  try {
    const db = await getDb();
    await db.put('settings', settings, 'prefs');
  } catch {
    // Ignore storage errors safely.
  }
}
