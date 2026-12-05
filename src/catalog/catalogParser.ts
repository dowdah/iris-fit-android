import type { CachedCatalogEnvelope } from '../types/catalog';
import { parseRemoteCatalog } from '../../shared/catalog.ts';

export { parseRemoteCatalog };

export function parseCachedCatalogEnvelope(rawText: string, endpoint: string): CachedCatalogEnvelope | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return null;
  }
  if (typeof parsed !== 'object' || parsed === null || !('endpoint' in parsed) || parsed.endpoint !== endpoint
    || !('catalog' in parsed)) return null;

  const etag = 'etag' in parsed && typeof parsed.etag === 'string' && parsed.etag.length > 0 ? parsed.etag : null;
  const fetchedAtMs =
    'fetchedAtMs' in parsed && typeof parsed.fetchedAtMs === 'number' && Number.isFinite(parsed.fetchedAtMs) && parsed.fetchedAtMs >= 0
      ? parsed.fetchedAtMs
      : 0;
  const catalog = parseRemoteCatalog(parsed.catalog);
  if (!catalog) return null;

  return {
    endpoint,
    etag,
    fetchedAtMs,
    catalog,
  };
}
