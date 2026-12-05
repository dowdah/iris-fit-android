import { File, Paths } from 'expo-file-system';

import IrisFit from '../../modules/iris-fit/src/IrisFitModule';
import { backendEndpoint } from '../backend';
import type { CachedCatalogEnvelope } from '../types/catalog';
import { parseCachedCatalogEnvelope } from './catalogParser';

const CATALOG_FILE_NAME = 'irisfit-catalog.json';

export async function loadCachedCatalog(): Promise<CachedCatalogEnvelope | null> {
  try {
    const file = new File(Paths.document, CATALOG_FILE_NAME);
    if (!backendEndpoint || !file.exists) return null;
    const raw = await file.text();
    return parseCachedCatalogEnvelope(raw, backendEndpoint);
  } catch {
    return null;
  }
}

export function loadCachedCatalogSync(): CachedCatalogEnvelope | null {
  try {
    const file = new File(Paths.document, CATALOG_FILE_NAME);
    if (!backendEndpoint || !file.exists) return null;
    const raw = file.textSync();
    return parseCachedCatalogEnvelope(raw, backendEndpoint);
  } catch {
    return null;
  }
}

export function persistCatalogSnapshot(envelope: Omit<CachedCatalogEnvelope, 'endpoint'>): Promise<void> {
  return IrisFit.persistCatalogSnapshot(JSON.stringify({ ...envelope, endpoint: backendEndpoint }));
}
