import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { LENS_ASSET_PREFIX, MAX_LENS_PNG_BYTES, lensFileName, parseRemoteCatalog } from '../../shared/catalog.ts';

const SOURCE_TEXTURE_PREFIX = 'https://iris-fit.dowdah.com/v1/lenses/';
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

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
    if (png.length < 26 || png.length > MAX_LENS_PNG_BYTES || !png.subarray(0, 8).equals(PNG_SIGNATURE)
      || png.readUInt32BE(8) !== 13 || png.toString('ascii', 12, 16) !== 'IHDR'
      || png.readUInt32BE(16) !== lens.width || png.readUInt32BE(20) !== lens.height
      || png[24] !== 8 || png[25] !== 6 || sha256(png) !== lens.sha256) {
      throw new Error(`Invalid PNG for catalog lens ${lens.id}`);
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
