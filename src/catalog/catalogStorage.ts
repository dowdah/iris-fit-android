import { File, Paths } from 'expo-file-system';

import IrisFit from '../../modules/iris-fit/src/IrisFitModule';
import type { CachedCatalogEnvelope } from '../types/catalog';
import { parseCachedCatalogEnvelope } from './catalogParser';

const CATALOG_FILE_NAME = 'irisfit-catalog.json';

export async function loadCachedCatalog(): Promise<CachedCatalogEnvelope | null> {
  try {
    const file = new File(Paths.document, CATALOG_FILE_NAME);
    if (!file.exists) return null;
    const raw = await file.text();
    return parseCachedCatalogEnvelope(raw);
  } catch {
    return null;
  }
}

export function loadCachedCatalogSync(): CachedCatalogEnvelope | null {
  try {
    const file = new File(Paths.document, CATALOG_FILE_NAME);
    if (!file.exists) return null;
    const raw = file.textSync();
    return parseCachedCatalogEnvelope(raw);
  } catch {
    return null;
  }
}

export function persistCatalogSnapshot(envelope: CachedCatalogEnvelope): Promise<void> {
  return IrisFit.persistCatalogSnapshot(JSON.stringify(envelope));
}
