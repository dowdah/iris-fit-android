import { Directory, File, Paths } from 'expo-file-system';

import IrisFit from '../../modules/iris-fit/src/IrisFitModule';
import type { LensTexture } from '../types/catalog';
import { LENS_DOWNLOAD_TIMEOUT_MS, MAX_LENS_PNG_BYTES } from './catalogConfig';

const LENSES_DIR_NAME = 'irisfit-lenses';

export type LensTextureState = {
  status: 'idle' | 'downloading' | 'ready' | 'error';
  uri: string | null;
  cacheKey: string;
  errorCode?: string;
};

export function getLensFileName(lens: Pick<LensTexture, 'id' | 'sha256'>): string {
  return `${lens.id}-${lens.sha256.slice(0, 8)}.png`;
}

export function getLensCacheKey(lens: Pick<LensTexture, 'id' | 'sha256'>): string {
  return `${lens.id}_${lens.sha256.slice(0, 8)}`;
}

function ensureLensesDirectory(): Directory {
  const dir = new Directory(Paths.document, LENSES_DIR_NAME);
  if (!dir.exists) {
    dir.create({ intermediates: true, idempotent: true });
  }
  return dir;
}

function safeDeleteFile(file: File): void {
  try {
    if (file.exists) file.delete();
  } catch {
    // Ignore best-effort cleanup errors for temporary or invalid cache files.
  }
}

export async function scanExistingLensTextures(
  lenses: readonly LensTexture[],
): Promise<Record<string, LensTextureState>> {
  const dir = ensureLensesDirectory();
  const states: Record<string, LensTextureState> = {};

  for (const lens of lenses) {
    const cacheKey = getLensCacheKey(lens);
    const targetFile = new File(dir, getLensFileName(lens));
    if (!targetFile.exists) {
      states[lens.id] = { status: 'idle', uri: null, cacheKey };
      continue;
    }

    try {
      const verification = await IrisFit.verifyLensTexture(targetFile.uri, lens.sha256);
      if (verification.valid) {
        states[lens.id] = { status: 'ready', uri: targetFile.uri, cacheKey };
      } else {
        safeDeleteFile(targetFile);
        states[lens.id] = { status: 'idle', uri: null, cacheKey };
      }
    } catch {
      states[lens.id] = { status: 'idle', uri: null, cacheKey };
    }
  }

  return states;
}

export async function downloadAndVerifyLensTexture(
  lens: LensTexture,
): Promise<LensTextureState> {
  const dir = ensureLensesDirectory();
  const fileName = getLensFileName(lens);
  const cacheKey = getLensCacheKey(lens);
  const targetFile = new File(dir, fileName);

  if (targetFile.exists) {
    try {
      const existingCheck = await IrisFit.verifyLensTexture(targetFile.uri, lens.sha256);
      if (existingCheck.valid) {
        return { status: 'ready', uri: targetFile.uri, cacheKey };
      }
    } catch {
      // Fall through to clean re-download.
    }
    safeDeleteFile(targetFile);
  }

  const tmpFile = new File(dir, `${fileName}.${Date.now()}.tmp`);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), LENS_DOWNLOAD_TIMEOUT_MS);

  try {
    await File.downloadFileAsync(lens.textureUrl, tmpFile, {
      idempotent: true,
      signal: controller.signal,
    });

    if (!tmpFile.exists || (tmpFile.size ?? 0) <= 0 || (tmpFile.size ?? 0) > MAX_LENS_PNG_BYTES) {
      safeDeleteFile(tmpFile);
      return { status: 'error', uri: null, cacheKey, errorCode: 'invalid-size' };
    }

    const verification = await IrisFit.verifyLensTexture(tmpFile.uri, lens.sha256);
    if (!verification.valid) {
      safeDeleteFile(tmpFile);
      return { status: 'error', uri: null, cacheKey, errorCode: verification.code };
    }

    await tmpFile.move(targetFile, { overwrite: true });
    return { status: 'ready', uri: targetFile.uri, cacheKey };
  } catch {
    safeDeleteFile(tmpFile);
    return { status: 'error', uri: null, cacheKey, errorCode: 'download-failed' };
  } finally {
    clearTimeout(timeout);
  }
}

export function pruneOrphanLensTextures(lenses: readonly LensTexture[]): void {
  try {
    const dir = ensureLensesDirectory();
    const expected = new Set(lenses.map(getLensFileName));
    for (const entry of dir.list()) {
      if (entry instanceof File && !expected.has(entry.name)) {
        safeDeleteFile(entry);
      }
    }
  } catch {
    // Ignore best-effort cleanup of stale lens files.
  }
}
