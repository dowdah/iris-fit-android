import { LENS_ASSET_PREFIX, lensFileName } from '../../shared/catalog.ts';

const schema = `
  CREATE TABLE IF NOT EXISTS catalog_revision (
    singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
    revision TEXT NOT NULL, updated_at TEXT NOT NULL, snapshot_hash TEXT NOT NULL
  ) STRICT;
  CREATE TABLE IF NOT EXISTS catalog_category (
    id TEXT PRIMARY KEY, label TEXT NOT NULL, position INTEGER NOT NULL UNIQUE
  ) STRICT;
  CREATE TABLE IF NOT EXISTS catalog_lens (
    id TEXT PRIMARY KEY, label TEXT NOT NULL, sha256 TEXT NOT NULL,
    width INTEGER NOT NULL, height INTEGER NOT NULL, position INTEGER NOT NULL UNIQUE
  ) STRICT;
  CREATE TABLE IF NOT EXISTS catalog_product (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, subtitle TEXT NOT NULL,
    lens_id TEXT NOT NULL REFERENCES catalog_lens(id), price_cents INTEGER NOT NULL CHECK (price_cents >= 0),
    wear_cycle TEXT NOT NULL, pack_spec TEXT NOT NULL, diameter_mm TEXT NOT NULL,
    graphic_diameter_mm TEXT NOT NULL, water_content TEXT NOT NULL, base_curve_mm TEXT NOT NULL,
    tone_label TEXT NOT NULL, swatch_hex TEXT NOT NULL, ring_hex TEXT NOT NULL, description TEXT NOT NULL,
    position INTEGER NOT NULL UNIQUE
  ) STRICT;
  CREATE TABLE IF NOT EXISTS catalog_variant (
    product_id TEXT NOT NULL REFERENCES catalog_product(id) ON DELETE CASCADE, id TEXT NOT NULL,
    label TEXT NOT NULL, price_cents INTEGER NOT NULL CHECK (price_cents >= 0),
    pack_spec TEXT, available INTEGER CHECK (available IN (0, 1)), position INTEGER NOT NULL,
    PRIMARY KEY (product_id, id), UNIQUE (product_id, position)
  ) STRICT;
  CREATE TABLE IF NOT EXISTS catalog_product_category (
    product_id TEXT NOT NULL REFERENCES catalog_product(id) ON DELETE CASCADE,
    category_id TEXT NOT NULL REFERENCES catalog_category(id), position INTEGER NOT NULL,
    PRIMARY KEY (product_id, category_id), UNIQUE (product_id, position)
  ) STRICT;
  CREATE TABLE IF NOT EXISTS catalog_featured (
    product_id TEXT PRIMARY KEY REFERENCES catalog_product(id) ON DELETE CASCADE,
    position INTEGER NOT NULL UNIQUE
  ) STRICT;
`;

function replaceCatalog(db, { catalog, digest }) {
  db.exec('DELETE FROM catalog_product; DELETE FROM catalog_lens; DELETE FROM catalog_category;');
  const categoryInsert = db.prepare('INSERT INTO catalog_category (id, label, position) VALUES (?, ?, ?)');
  const lensInsert = db.prepare('INSERT INTO catalog_lens (id, label, sha256, width, height, position) VALUES (?, ?, ?, ?, ?, ?)');
  const productInsert = db.prepare(`INSERT INTO catalog_product (
    id, name, subtitle, lens_id, price_cents, wear_cycle, pack_spec, diameter_mm, graphic_diameter_mm,
    water_content, base_curve_mm, tone_label, swatch_hex, ring_hex, description, position
  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const membershipInsert = db.prepare('INSERT INTO catalog_product_category (product_id, category_id, position) VALUES (?, ?, ?)');
  const variantInsert = db.prepare(`INSERT INTO catalog_variant
    (product_id, id, label, price_cents, pack_spec, available, position) VALUES (?, ?, ?, ?, ?, ?, ?)`);
  const featuredInsert = db.prepare('INSERT INTO catalog_featured (product_id, position) VALUES (?, ?)');

  catalog.categories.forEach((category, position) => categoryInsert.run(category.id, category.label, position));
  catalog.lenses.forEach((lens, position) => lensInsert.run(lens.id, lens.label, lens.sha256, lens.width, lens.height, position));
  catalog.products.forEach((product, position) => {
    productInsert.run(
      product.id, product.name, product.subtitle, product.lensId, product.priceCents, product.wearCycle,
      product.packSpec, product.diameterMm, product.graphicDiameterMm, product.waterContent, product.baseCurveMm,
      product.toneLabel, product.swatchHex, product.ringHex, product.description, position,
    );
    product.categoryIds.forEach((categoryId, rank) => membershipInsert.run(product.id, categoryId, rank));
    product.variants?.forEach((variant, rank) => {
      variantInsert.run(product.id, variant.id, variant.label, variant.priceCents, variant.packSpec ?? null,
        variant.available === undefined ? null : Number(variant.available), rank);
    });
  });
  catalog.featuredProductIds.forEach((productId, position) => featuredInsert.run(productId, position));
  db.prepare(`INSERT INTO catalog_revision (singleton, revision, updated_at, snapshot_hash) VALUES (1, ?, ?, ?)
    ON CONFLICT (singleton) DO UPDATE SET revision = excluded.revision,
    updated_at = excluded.updated_at, snapshot_hash = excluded.snapshot_hash`).run(catalog.revision, catalog.updatedAt, digest);
}

function readCatalog(db) {
  const { revision, updatedAt } = db.prepare('SELECT revision, updated_at AS updatedAt FROM catalog_revision WHERE singleton = 1').get();
  const categories = db.prepare('SELECT id, label FROM catalog_category ORDER BY position').all();
  const lenses = db.prepare('SELECT id, label, sha256, width, height FROM catalog_lens ORDER BY position').all()
    .map(lens => ({ ...lens, texturePath: LENS_ASSET_PREFIX + lensFileName(lens) }));
  const products = db.prepare(`SELECT id, name, subtitle, lens_id AS lensId, price_cents AS priceCents,
    wear_cycle AS wearCycle, pack_spec AS packSpec, diameter_mm AS diameterMm, graphic_diameter_mm AS graphicDiameterMm,
    water_content AS waterContent, base_curve_mm AS baseCurveMm, tone_label AS toneLabel, swatch_hex AS swatchHex,
    ring_hex AS ringHex, description FROM catalog_product ORDER BY position`).all();
  const productsById = new Map(products.map(product => [product.id, product]));
  for (const product of products) product.categoryIds = [];
  for (const { product_id, category_id } of db.prepare('SELECT product_id, category_id FROM catalog_product_category ORDER BY position').iterate()) {
    productsById.get(product_id).categoryIds.push(category_id);
  }
  for (const row of db.prepare(`SELECT product_id, id, label, price_cents AS priceCents,
    pack_spec AS packSpec, available FROM catalog_variant ORDER BY position`).iterate()) {
    const { product_id, packSpec, available, ...variant } = row;
    if (packSpec !== null) variant.packSpec = packSpec;
    if (available !== null) variant.available = Boolean(available);
    (productsById.get(product_id).variants ??= []).push(variant);
  }
  const featuredProductIds = db.prepare('SELECT product_id FROM catalog_featured ORDER BY position').all()
    .map(row => row.product_id);
  return { schemaVersion: 1, revision, updatedAt, categories, featuredProductIds, lenses, products };
}

export function initializeCatalog(db, snapshot) {
  db.exec('BEGIN IMMEDIATE');
  try {
    db.exec(schema);
    const version = db.prepare('SELECT snapshot_hash FROM catalog_revision WHERE singleton = 1').get();
    if (version?.snapshot_hash !== snapshot.digest) replaceCatalog(db, snapshot);
    const catalog = readCatalog(db);
    db.exec('COMMIT');
    return catalog;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}
