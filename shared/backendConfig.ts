export function getBackendEndpoint(raw: string | undefined): string | null {
  const candidate = raw?.trim().replace(/\/+$/u, '').toLowerCase() || '';
  const local = /^http:\/\/127\.0\.0\.1:(\d{1,5})$/u.exec(candidate);
  const secure = /^https:\/\/[a-z0-9.-]+(?::(\d{1,5}))?$/u.exec(candidate);
  const port = local?.[1] ?? secure?.[1];
  if (port !== undefined && (Number(port) < 1 || Number(port) > 65_535)) return null;
  return local || secure ? candidate : null;
}

export function requireReleaseBackendEndpoint(raw: string | undefined): string {
  const endpoint = getBackendEndpoint(raw);
  const url = endpoint ? URL.parse(endpoint) : null;
  if (!endpoint || !url || url.protocol !== 'https:' || /^127\./u.test(url.hostname) || /(^|\.)localhost\.?$/u.test(url.hostname)
    || !/^[a-z0-9]+(?:-+[a-z0-9]+)*(?:\.[a-z0-9]+(?:-+[a-z0-9]+)*)*\.?$/u.test(url.hostname)) {
    throw new Error('Android Release requires EXPO_PUBLIC_IRIS_FIT_BACKEND_URL set to a non-loopback HTTPS origin.');
  }
  return endpoint;
}
