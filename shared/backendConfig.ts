const DEFAULT_BACKEND_URL = 'http://127.0.0.1:8787';

export function getBackendEndpoint(raw: string | undefined): string | null {
  const candidate = raw?.trim().replace(/\/+$/u, '').toLowerCase() || DEFAULT_BACKEND_URL;
  const local = /^http:\/\/127\.0\.0\.1:(\d{1,5})$/u.exec(candidate);
  const secure = /^https:\/\/[a-z0-9.-]+(?::(\d{1,5}))?$/u.exec(candidate);
  const port = local?.[1] ?? secure?.[1];
  if (port !== undefined && (Number(port) < 1 || Number(port) > 65_535)) return null;
  return local || secure ? candidate : null;
}
