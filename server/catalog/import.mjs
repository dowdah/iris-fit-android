import { existsSync, mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { validateCatalogSource } from './snapshot.mjs';

const [sourceDirectory, source, destination] = process.argv.slice(2);
if (!sourceDirectory || !source?.trim() || !destination) {
  throw new Error('Usage: npm run catalog:import -- <source public/v1 directory> <source reference> <new output directory>');
}
const target = resolve(destination);
if (existsSync(target)) throw new Error('Catalog import output directory already exists');
const snapshot = validateCatalogSource(resolve(sourceDirectory));
const temporary = mkdtempSync(join(dirname(target), '.catalog-import-'));
try {
  mkdirSync(join(temporary, 'lenses'));
  for (const [path, bytes] of snapshot.assets) writeFileSync(join(temporary, 'lenses', basename(path)), bytes);
  writeFileSync(join(temporary, 'catalog.json'), snapshot.bytes);
  const manifest = { source, revision: snapshot.catalog.revision, catalogSha256: snapshot.digest };
  writeFileSync(join(temporary, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
  renameSync(temporary, target);
  console.log(`Imported catalog ${manifest.revision} with ${snapshot.catalog.products.length} products and ${snapshot.assets.size} lenses`);
} finally {
  rmSync(temporary, { recursive: true, force: true });
}
