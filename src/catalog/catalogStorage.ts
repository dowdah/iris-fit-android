import { File, Paths } from 'expo-file-system';

import type { CachedCatalogEnvelope } from '../types/catalog';
import { parseCachedCatalogEnvelope } from './catalogParser';

const CATALOG_FILE_NAME = 'irisfit-catalog.json';
const CATALOG_TEMP_FILE_NAME = 'irisfit-catalog.json.tmp';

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

async function writeCatalogSnapshot(envelope: CachedCatalogEnvelope): Promise<void> {
  const tmpFile = new File(Paths.document, CATALOG_TEMP_FILE_NAME);
  const targetFile = new File(Paths.document, CATALOG_FILE_NAME);
  try {
    await tmpFile.write(JSON.stringify(envelope));
    await tmpFile.move(targetFile, { overwrite: true });
  } catch {
    try {
      const staleTmp = new File(Paths.document, CATALOG_TEMP_FILE_NAME);
      if (staleTmp.exists) staleTmp.delete();
    } catch {
      // Best-effort cleanup of incomplete temporary catalog file.
    }
  }
}

export type CatalogPersistenceQueue = {
  enqueue: (envelope: CachedCatalogEnvelope) => void;
};

export function createCatalogPersistenceQueue(): CatalogPersistenceQueue {
  let latestEnvelope: CachedCatalogEnvelope | null = null;
  let flushing = false;

  async function flush() {
    if (flushing) return;
    flushing = true;
    try {
      while (latestEnvelope !== null) {
        const snapshot = latestEnvelope;
        latestEnvelope = null;
        await writeCatalogSnapshot(snapshot);
      }
    } finally {
      flushing = false;
      if (latestEnvelope !== null) {
        void flush();
      }
    }
  }

  return {
    enqueue(envelope: CachedCatalogEnvelope) {
      latestEnvelope = envelope;
      if (!flushing) {
        void flush();
      }
    },
  };
}
