import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { LENS_ASSET_PREFIX, MAX_LENS_PNG_BYTES, lensFileName, parseRemoteCatalog } from '../../shared/catalog.ts';
import { validateLensPng } from './lensPng.mjs';

const SOURCE_TEXTURE_PREFIX = 'https://iris-fit.dowdah.com/v1/lenses/';

export function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

export function validateCatalogSource(directory) {
  const bytes = readFileSync(join(directory, 'catalog.json'));
  const raw = JSON.parse(bytes.toString('utf8'));
  if (!Array.isArray(raw?.lenses)) throw new Error('Catalog source is missing lenses');

  const lenses = raw.lenses.map(lens => ({
    ...lens,
    texturePath: typeof lens?.textureUrl === 'string' && lens.textureUrl.startsWith(SOURCE_TEXTURE_PREFIX)
      ? LENS_ASSET_PREFIX + lens.textureUrl.slice(SOURCE_TEXTURE_PREFIX.length)
      : undefined,
  }));
  const catalog = parseRemoteCatalog({ ...raw, lenses });
  if (!catalog) throw new Error('Invalid catalog source');

  const assets = new Map();
  for (const lens of catalog.lenses) {
    const png = readFileSync(join(directory, 'lenses', lensFileName(lens)));
    if (png.length > MAX_LENS_PNG_BYTES || sha256(png) !== lens.sha256) {
      throw new Error(`Invalid PNG for catalog lens ${lens.id}`);
    }
    try {
      validateLensPng(png, lens);
    } catch (cause) {
      throw new Error(`Invalid PNG for catalog lens ${lens.id}`, { cause });
    }
    assets.set(lens.texturePath, png);
  }
  return { catalog, assets, bytes, digest: sha256(bytes) };
}

export function loadCatalogSnapshot(directory) {
  const manifest = JSON.parse(readFileSync(join(directory, 'manifest.json'), 'utf8'));
  const snapshot = validateCatalogSource(directory);
  if (typeof manifest?.source !== 'string' || !manifest.source.trim()
    || manifest.revision !== snapshot.catalog.revision || manifest.catalogSha256 !== snapshot.digest) {
    throw new Error('Catalog snapshot manifest does not match the supplied files');
  }
  return snapshot;
}
