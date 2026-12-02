import { useCallback, useRef, useState } from 'react';

import { createLivePreferencesPersistenceQueue, loadLivePreferencesSync } from '../livePreferencesStorage';
import type { LiveDelegatePreference, LivePreferences, LiveRenderMode, TryOnMode } from '../tryOnMode';

export function useTryOnSettings() {
  const [lastMode, setLastMode] = useState<TryOnMode>('photo');
  const [livePreferences, setLivePreferences] = useState(loadLivePreferencesSync);
  const [persistence] = useState(createLivePreferencesPersistenceQueue);
  const latestPreferences = useRef(livePreferences);

  const savePreferences = useCallback((change: Partial<LivePreferences>) => {
    const current = latestPreferences.current;
    const next = { ...current, ...change };
    if (current.renderMode === next.renderMode && current.delegatePreference === next.delegatePreference) return;
    latestPreferences.current = next;
    setLivePreferences(next);
    persistence.enqueue(next);
  }, [persistence]);

  const updateRenderMode = useCallback(
    (renderMode: LiveRenderMode) => savePreferences({ renderMode }), [savePreferences],
  );
  const updateDelegate = useCallback(
    (delegatePreference: LiveDelegatePreference) => savePreferences({ delegatePreference }), [savePreferences],
  );

  return { lastMode, setLastMode, livePreferences, updateRenderMode, updateDelegate };
}
