import { File, Paths } from 'expo-file-system';

import {
  DEFAULT_LIVE_PREFERENCES,
  type LivePreferences,
  parseLivePreferences,
  serializeLivePreferences,
} from './tryOnMode';

const LIVE_PREFS_FILE_NAME = 'irisfit-live-prefs.json';
const LIVE_PREFS_TEMP_FILE_NAME = 'irisfit-live-prefs.json.tmp';

export function loadLivePreferencesSync(): LivePreferences {
  try {
    const file = new File(Paths.document, LIVE_PREFS_FILE_NAME);
    if (!file.exists) return DEFAULT_LIVE_PREFERENCES;
    return parseLivePreferences(file.textSync());
  } catch {
    return DEFAULT_LIVE_PREFERENCES;
  }
}

async function writeLivePreferencesSnapshot(prefs: LivePreferences): Promise<void> {
  const tmpFile = new File(Paths.document, LIVE_PREFS_TEMP_FILE_NAME);
  const targetFile = new File(Paths.document, LIVE_PREFS_FILE_NAME);
  try {
    await tmpFile.write(serializeLivePreferences(prefs));
    await tmpFile.move(targetFile, { overwrite: true });
  } catch {
    try {
      const staleTmp = new File(Paths.document, LIVE_PREFS_TEMP_FILE_NAME);
      if (staleTmp.exists) staleTmp.delete();
    } catch {
      // Best-effort cleanup of incomplete temporary file.
    }
  }
}

export type LivePreferencesPersistenceQueue = {
  enqueue: (prefs: LivePreferences) => void;
};

export function createLivePreferencesPersistenceQueue(): LivePreferencesPersistenceQueue {
  let latestSnapshot: LivePreferences | null = null;
  let flushing = false;

  async function flush() {
    if (flushing) return;
    flushing = true;
    try {
      while (latestSnapshot !== null) {
        const snapshot = latestSnapshot;
        latestSnapshot = null;
        await writeLivePreferencesSnapshot(snapshot);
      }
    } finally {
      flushing = false;
      if (latestSnapshot !== null) {
        void flush();
      }
    }
  }

  return {
    enqueue(prefs: LivePreferences) {
      latestSnapshot = {
        renderMode: prefs.renderMode,
        delegatePreference: prefs.delegatePreference,
      };
      if (!flushing) {
        void flush();
      }
    },
  };
}
