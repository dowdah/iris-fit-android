export type TryOnMode = 'photo' | 'live';
export type LiveRenderMode = 'smooth' | 'synced';
export type LiveDelegatePreference = 'gpu' | 'cpu';

export type LivePreferences = {
  renderMode: LiveRenderMode;
  delegatePreference: LiveDelegatePreference;
};

export const DEFAULT_LIVE_PREFERENCES: LivePreferences = {
  renderMode: 'synced',
  delegatePreference: 'gpu',
};

export function resolveInitialTryOnMode(savedMode: TryOnMode, isRecoveringPhoto: boolean): TryOnMode {
  if (isRecoveringPhoto) return 'photo';
  return savedMode;
}

export function parseLivePreferences(raw: string): LivePreferences {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return DEFAULT_LIVE_PREFERENCES;
    const record = parsed as Record<string, unknown>;
    const renderMode: LiveRenderMode =
      record.renderMode === 'smooth' || record.renderMode === 'synced'
        ? record.renderMode
        : DEFAULT_LIVE_PREFERENCES.renderMode;
    const delegatePreference: LiveDelegatePreference =
      record.delegatePreference === 'gpu' || record.delegatePreference === 'cpu'
        ? record.delegatePreference
        : DEFAULT_LIVE_PREFERENCES.delegatePreference;
    return { renderMode, delegatePreference };
  } catch {
    return DEFAULT_LIVE_PREFERENCES;
  }
}

export function serializeLivePreferences(prefs: LivePreferences): string {
  return JSON.stringify({
    renderMode: prefs.renderMode,
    delegatePreference: prefs.delegatePreference,
  });
}
