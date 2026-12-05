import type { CachedCatalogEnvelope } from '../types/catalog';
import { LENS_ASSET_PREFIX, lensFileName, parseRemoteCatalog } from '../../shared/catalog.ts';

export { parseRemoteCatalog };

const LEGACY_LENS_URL_PREFIX = 'https://iris-fit.dowdah.com/v1/lenses/';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function migrateLegacyCatalog(raw: unknown) {
  if (!isRecord(raw) || !Array.isArray(raw.lenses)) return null;

  const lenses = [];
  for (const lens of raw.lenses) {
    if (!isRecord(lens)) return null;
    const { id, sha256, textureUrl, ...fields } = lens;
    if (typeof id !== 'string' || typeof sha256 !== 'string') return null;
    const fileName = lensFileName({ id, sha256 });
    if (textureUrl !== LEGACY_LENS_URL_PREFIX + fileName) return null;
    lenses.push({ ...fields, id, sha256, texturePath: LENS_ASSET_PREFIX + fileName });
  }

  return { ...raw, lenses };
}

export function parseCachedCatalogEnvelope(rawText: string, endpoint: string): CachedCatalogEnvelope | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return null;
  }
  if (!isRecord(parsed)) return null;

  // Before the unified backend, the cache had no endpoint and pinned each lens to GitHub Pages.
  const isLegacy = !('endpoint' in parsed);
  if (!isLegacy && parsed.endpoint !== endpoint) return null;

  const catalog = parseRemoteCatalog(isLegacy ? migrateLegacyCatalog(parsed.catalog) : parsed.catalog);
  if (!catalog) return null;

  const etag = !isLegacy && typeof parsed.etag === 'string' && parsed.etag.length > 0 ? parsed.etag : null;
  const fetchedAtMs =
    typeof parsed.fetchedAtMs === 'number' && Number.isFinite(parsed.fetchedAtMs) && parsed.fetchedAtMs >= 0
      ? parsed.fetchedAtMs
      : 0;

  return { endpoint, etag, fetchedAtMs, catalog };
}
