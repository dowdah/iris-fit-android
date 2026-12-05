import { backendEndpoint } from '../backend';
import { CATALOG_FETCH_TIMEOUT_MS } from './catalogConfig';

export async function fetchCatalog(etag: string | null) {
  if (!backendEndpoint) throw new Error('Invalid Iris Fit backend URL');
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), CATALOG_FETCH_TIMEOUT_MS);
  try {
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (etag) headers['If-None-Match'] = etag;
    const response = await fetch(backendEndpoint + '/api/v1/catalog', { method: 'GET', headers, cache: 'no-cache', redirect: 'error', signal: controller.signal });
    if (response.status === 304) return { status: 304 } as const;
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return { status: 200, data: await response.json() as unknown, etag: response.headers.get('etag')?.trim() || null } as const;
  } finally {
    clearTimeout(timeout);
  }
}
