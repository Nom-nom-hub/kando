import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { KandoState } from '../types';
import { migrateState } from './migration';

const DB_NAME = 'kando-local';
const DB_VERSION = 1;
const STORE_NAME = 'workspace';
const STORAGE_KEY = 'state';

interface KandoDB extends DBSchema {
  workspace: {
    key: string;
    value: unknown;
  };
}

let dbPromise: Promise<IDBPDatabase<KandoDB>> | null = null;
let writeQueue: Promise<void> = Promise.resolve();

function getDb(): Promise<IDBPDatabase<KandoDB>> {
  if (!dbPromise) {
    dbPromise = openDB<KandoDB>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      },
    }).catch((error: unknown) => {
      dbPromise = null;
      throw error;
    });
  }
  return dbPromise;
}

export { isValidState } from './migration';

/**
 * Loads the saved workspace, or null on first run or when nothing valid is
 * stored. Version 1 workspaces are migrated to the current shape in memory.
 */
export async function loadWorkspace(): Promise<KandoState | null> {
  await writeQueue.catch(() => undefined);
  const db = await getDb();
  const stored: unknown = await db.get(STORE_NAME, STORAGE_KEY);
  return migrateState(stored);
}

/**
 * Saves the workspace to IndexedDB. Writes are serialized so a slower earlier
 * write can never overwrite a newer snapshot. Each call stores its own clone.
 */
export function saveWorkspace(state: KandoState): Promise<void> {
  const snapshot = structuredClone(state);
  const write = async () => {
    const db = await getDb();
    await db.put(STORE_NAME, snapshot, STORAGE_KEY);
  };
  writeQueue = writeQueue.then(write, write);
  return writeQueue;
}

/** Removes the saved workspace. Used by tests and "Reset sample data". */
export async function clearWorkspace(): Promise<void> {
  await writeQueue.catch(() => undefined);
  const db = await getDb();
  await db.delete(STORE_NAME, STORAGE_KEY);
}
