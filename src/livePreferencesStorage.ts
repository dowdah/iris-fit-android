import { File, Paths } from 'expo-file-system';

import IrisFit from '../modules/iris-fit/src/IrisFitModule';
import {
  DEFAULT_LIVE_PREFERENCES,
  type LivePreferences,
  parseLivePreferences,
  serializeLivePreferences,
} from './tryOnMode';

const LIVE_PREFS_FILE_NAME = 'irisfit-live-prefs.json';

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
  try {
    await IrisFit.persistLivePreferencesSnapshot(serializeLivePreferences(prefs));
  } catch {
    // Keep the current in-memory preference when storage is unavailable.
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
