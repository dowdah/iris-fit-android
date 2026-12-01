import { Directory, File, Paths } from 'expo-file-system';
import { fetch } from 'expo/fetch';

import IrisFit from '../../modules/iris-fit/src/IrisFitModule';
import type { LensTexture } from '../types/catalog';
import { LENS_DOWNLOAD_TIMEOUT_MS, MAX_LENS_PNG_BYTES } from './catalogConfig';

const LENSES_DIR_NAME = 'irisfit-lenses';
const activeDownloads = new Map<string, Promise<LensTextureState>>();

export type LensTextureState = {
  status: 'idle' | 'downloading' | 'ready' | 'error';
  uri: string | null;
  cacheKey: string;
  errorCode?: string;
};

function getLensFileName(lens: LensTexture): string {
  return `${lens.sha256}.png`;
}

function getPreviousLensFileName(lens: LensTexture): string {
  return `${lens.id}-${lens.sha256.slice(0, 8)}.png`;
}

export function pendingLensTexture(
  lens: LensTexture,
  status: 'idle' | 'downloading' | 'error',
  errorCode?: string,
): LensTextureState {
  return { status, uri: null, cacheKey: lens.sha256, errorCode };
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
  const states: Record<string, LensTextureState> = {};
  for (const lens of lenses) {
    try {
      states[lens.id] = (await readVerifiedTexture(ensureLensesDirectory(), lens))
        ?? pendingLensTexture(lens, 'idle');
    } catch {
      states[lens.id] = pendingLensTexture(lens, 'error', 'cache-unavailable');
    }
  }
  return states;
}

async function readVerifiedTexture(dir: Directory, lens: LensTexture): Promise<LensTextureState | null> {
  // Reuse downloads saved by the earlier development build.
  for (const name of [getLensFileName(lens), getPreviousLensFileName(lens)]) {
    const file = new File(dir, name);
    if (file.exists && (await IrisFit.verifyLensTexture(file.uri, lens.sha256)).valid) {
      return { status: 'ready', uri: file.uri, cacheKey: lens.sha256 };
    }
  }
  return null;
}

export function downloadAndVerifyLensTexture(lens: LensTexture): Promise<LensTextureState> {
  const fileName = getLensFileName(lens);
  const active = activeDownloads.get(fileName);
  if (active) return active;
  const task = downloadTexture(lens, fileName).finally(() => activeDownloads.delete(fileName));
  activeDownloads.set(fileName, task);
  return task;
}

async function downloadTexture(lens: LensTexture, fileName: string): Promise<LensTextureState> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), LENS_DOWNLOAD_TIMEOUT_MS);
  let cleanupFile: File | undefined;

  try {
    const dir = ensureLensesDirectory();
    const targetFile = new File(dir, fileName);
    if (targetFile.exists && (await IrisFit.verifyLensTexture(targetFile.uri, lens.sha256)).valid) {
      return { status: 'ready', uri: targetFile.uri, cacheKey: lens.sha256 };
    }

    const response = await fetch(lens.textureUrl, { signal: controller.signal });
    if (!response.ok || !response.body) return pendingLensTexture(lens, 'error', 'download-failed');

    const bytes = new Uint8Array(MAX_LENS_PNG_BYTES);
    let size = 0;
    const reader = response.body.getReader();
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (size + value.byteLength > MAX_LENS_PNG_BYTES) {
          return pendingLensTexture(lens, 'error', 'invalid-size');
        }
        bytes.set(value, size);
        size += value.byteLength;
      }
    } finally {
      reader.releaseLock();
    }
    if (size === 0) return pendingLensTexture(lens, 'error', 'invalid-size');

    const tmpFile = new File(dir, `${fileName}.tmp`);
    cleanupFile = new File(tmpFile.uri);
    await tmpFile.write(bytes.subarray(0, size));
    const verification = await IrisFit.verifyLensTexture(tmpFile.uri, lens.sha256);
    if (!verification.valid) {
      return pendingLensTexture(lens, 'error', verification.code);
    }

    await tmpFile.move(targetFile, { overwrite: true });
    return { status: 'ready', uri: targetFile.uri, cacheKey: lens.sha256 };
  } catch {
    return pendingLensTexture(lens, 'error', 'download-failed');
  } finally {
    clearTimeout(timeout);
    controller.abort();
    if (cleanupFile) safeDeleteFile(cleanupFile);
  }
}

export function pruneOrphanLensTextures(lenses: readonly LensTexture[]): void {
  try {
    const dir = ensureLensesDirectory();
    const expected = new Set(lenses.flatMap((lens) => [
      getLensFileName(lens),
      getPreviousLensFileName(lens),
    ]));
    for (const fileName of activeDownloads.keys()) {
      expected.add(fileName);
      expected.add(`${fileName}.tmp`);
    }
    for (const entry of dir.list()) {
      if (entry instanceof File && !expected.has(entry.name)) {
        safeDeleteFile(entry);
      }
    }
  } catch {
    // Ignore best-effort cleanup of stale lens files.
  }
}
