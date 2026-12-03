import { File, Paths } from 'expo-file-system';
import { useEffect, useSyncExternalStore } from 'react';

import { createActivityHistoryStore, getActivityStorageFiles } from './activityHistory';

const stores = new Map<string | undefined, ReturnType<typeof createActivityHistoryStore>>();

function getStore(accountId?: string) {
  const existing = stores.get(accountId);
  if (existing) return existing;
  const names = getActivityStorageFiles(accountId);
  const store = createActivityHistoryStore({
    async readSlot(slot) {
      const file = new File(Paths.document, names[slot]);
      return file.exists ? file.text() : null;
    },
    async writeSlot(slot, contents) {
      const target = new File(Paths.document, names[slot]);
      const temporaryName = `${names[slot]}.tmp`;
      const temporary = new File(Paths.document, temporaryName);
      try {
        await temporary.write(contents);
        await temporary.move(target, { overwrite: true });
      } catch (error) {
        // The move can report source cleanup failure after copying the complete bytes.
        if (!target.exists || await target.text().catch(() => null) !== contents) throw error;
      } finally {
        try {
          const leftover = new File(Paths.document, temporaryName);
          if (leftover.exists) leftover.delete();
        } catch {
          // Temporary files are ignored during reads and scrubbed during a clear.
        }
      }
    },
    async removeSlot(slot) {
      // Purge both the committed copy and any residue left by a previous File move.
      for (const name of [`${names[slot]}.tmp`, names[slot]]) {
        const file = new File(Paths.document, name);
        if (file.exists) await file.delete();
      }
    },
  });
  stores.set(accountId, store);
  return store;
}

export function useActivityHistory(accountId?: string) {
  const store = getStore(accountId);
  const state = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
  useEffect(() => { void store.load(); }, [store]);

  return {
    ...state,
    clear: store.clear,
    recordBrowse: store.recordBrowse,
    recordTryOn: store.recordTryOn,
    retry: store.load,
  };
}
