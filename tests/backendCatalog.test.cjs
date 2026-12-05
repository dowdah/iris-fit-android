const assert = require('node:assert/strict');
const { createHash, scryptSync } = require('node:crypto');
const { once } = require('node:events');
const { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { test } = require('node:test');
const { crc32 } = require('node:zlib');

const { parseRemoteCatalog, LENS_ASSET_PREFIX, lensFileName } = require('../shared/catalog.ts');
const { createIrisFitServer } = require('../server/index.mjs');
const { loadCatalogSnapshot, validateCatalogSource } = require('../server/catalog/snapshot.mjs');
const source = join(__dirname, '../server/catalog/snapshot');
const original = JSON.parse(readFileSync(join(source, 'catalog.json'), 'utf8'));
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

async function withServer(options, verify) {
  const server = createIrisFitServer(options);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = `http://127.0.0.1:${server.address().port}`;
  try {
    return await verify((path, init) => fetch(origin + path, init));
  } finally {
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
}

test('serves the SQLite catalog, all pinned textures and conditional responses through the unified API', async () => {
  await withServer({ databasePath: ':memory:' }, async request => {
    assert.equal((await request('/healthz')).status, 200);
    assert.equal((await request('/v1/catalog.json')).status, 404);
    const reply = await request('/api/v1/catalog');
    assert.equal(reply.status, 200);
    const text = await reply.text();
    const catalog = parseRemoteCatalog(JSON.parse(text));
    assert.deepEqual(catalog, parseRemoteCatalog({
      ...original, lenses: original.lenses.map(lens => ({ ...lens, texturePath: LENS_ASSET_PREFIX + lensFileName(lens) })),
    }));
    assert.equal(catalog.revision, '2026-12-02.2');
    assert.equal(catalog.products.length, 14);
    assert.equal(catalog.lenses.length, 12);
    const etag = `"${sha256(text)}"`;
    assert.equal(reply.headers.get('etag'), etag);
    const cached = await request('/api/v1/catalog', { headers: { 'If-None-Match': `"outdated", W/${etag}` } });
    assert.equal(cached.status, 304);
    assert.equal(cached.headers.get('etag'), etag);
    assert.equal(await cached.text(), '');
    await Promise.all(catalog.lenses.map(async lens => {
      const texture = await request(lens.texturePath);
      assert.equal(texture.status, 200);
      assert.equal(texture.headers.get('content-type'), 'image/png');
      assert.match(texture.headers.get('cache-control'), /immutable/);
      assert.equal(sha256(Buffer.from(await texture.arrayBuffer())), lens.sha256);
    }));
    assert.equal((await request('/assets/lenses/unknown-abcdef01.png')).status, 404);
  });
});

test('catalog import and startup reject truncated or corrupt PNGs with matching snapshot hashes', t => {
  const scratch = mkdtempSync(join(tmpdir(), 'irisfit-invalid-png-'));
  t.after(() => rmSync(scratch, { recursive: true, force: true }));
  const texture = original.lenses[0];
  const png = readFileSync(join(source, 'lenses', lensFileName(texture)));

  const damaged = Buffer.from(png);
  const iendLength = 12;
  let finalIdat;
  for (let start = 8; start < png.length - iendLength; start += 12 + png.readUInt32BE(start)) {
    if (png.toString('ascii', start + 4, start + 8) === 'IDAT') finalIdat = start;
  }
  assert.ok(finalIdat, 'The fixture must contain an image data chunk');
  const crcOffset = finalIdat + 8 + damaged.readUInt32BE(finalIdat);
  // Corrupt the zlib checksum while keeping all PNG chunk checksums valid.
  damaged[crcOffset - 1] ^= 0xff;
  damaged.writeUInt32BE(crc32(damaged.subarray(finalIdat + 4, crcOffset)), crcOffset);

  for (const [name, bytes] of [
    ['header-only', png.subarray(0, 26)],
    ['missing-iend', png.subarray(0, -iendLength)],
    ['invalid-zlib', damaged],
  ]) {
    const snapshotDir = join(scratch, name);
    cpSync(source, snapshotDir, { recursive: true });
    const updated = structuredClone(original);
    updated.revision = name;
    const lens = updated.lenses[0];
    lens.sha256 = sha256(bytes);
    lens.textureUrl = new URL(lensFileName(lens), texture.textureUrl).href;
    writeFileSync(join(snapshotDir, 'lenses', lensFileName(lens)), bytes);
    const raw = JSON.stringify(updated);
    writeFileSync(join(snapshotDir, 'catalog.json'), raw);
    writeFileSync(join(snapshotDir, 'manifest.json'), JSON.stringify({
      revision: name, source: 'test fixture', catalogSha256: sha256(raw),
    }));
    const expected = new RegExp(`Invalid PNG for catalog lens ${lens.id}`);
    assert.throws(() => validateCatalogSource(snapshotDir), expected, name);
    assert.throws(() => loadCatalogSnapshot(snapshotDir), expected, name);
  }
});

function createLegacyAccount(databasePath) {
  const db = new DatabaseSync(databasePath);
  const salt = Buffer.alloc(16, 11);
  const password = 'Legacy account test only';
  const id = '9dacde09-c6ff-4c0a-b97b-dd5c30ee8ef8';
  const token = 'g'.repeat(43);
  try {
    db.exec(`CREATE TABLE account (id TEXT PRIMARY KEY, username TEXT NOT NULL UNIQUE, salt BLOB NOT NULL,
      password_hash BLOB NOT NULL) STRICT;
      CREATE TABLE session (token_hash TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES account(id) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL) STRICT;`);
    const digest = scryptSync(password, salt, 32, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 });
    db.prepare('INSERT INTO account VALUES (?, ?, ?, ?)').run(id, 'legacy-user', salt, digest);
    db.prepare('INSERT INTO session VALUES (?, ?, ?)').run(sha256(token), id, Date.now() + 600_000);
  } finally {
    db.close();
  }
  return { id, token, password };
}

function readRevision(databasePath) {
  const db = new DatabaseSync(databasePath, { readOnly: true });
  try {
    return db.prepare('SELECT revision FROM catalog_revision').get().revision;
  } finally {
    db.close();
  }
}

test('imports once, atomically replaces and rolls back catalog data independently of a legacy account database', async t => {
  const scratch = mkdtempSync(join(tmpdir(), 'irisfit-catalog-test-'));
  t.after(() => rmSync(scratch, { recursive: true, force: true }));
  const databasePath = join(scratch, 'legacy.sqlite');
  const previousAccount = createLegacyAccount(databasePath);
  const accountHeader = { Authorization: `Bearer ${previousAccount.token}` };
  const snapshotDir = join(scratch, 'next');
  const updated = structuredClone(original);
  updated.revision = 'test-next';
  const nextProduct = updated.products[0];
  nextProduct.priceCents += 100;
  nextProduct.variants = [
    { id: 'trial-pack', label: 'Trial', priceCents: 100, packSpec: '2 枚' },
    { id: 'large-pack', label: 'Large', priceCents: 200, available: false },
  ];
  cpSync(source, snapshotDir, { recursive: true });
  const nextRaw = JSON.stringify(updated);
  writeFileSync(join(snapshotDir, 'catalog.json'), nextRaw);
  writeFileSync(join(snapshotDir, 'manifest.json'), JSON.stringify({
    revision: updated.revision, source: 'test fixture', catalogSha256: sha256(nextRaw),
  }));

  await withServer({ databasePath }, async request => {
    const session = await request('/api/v1/sessions/current', { headers: accountHeader });
    assert.equal((await session.json()).user.id, previousAccount.id);
  });
  assert.equal(readRevision(databasePath), original.revision);

  const db = new DatabaseSync(databasePath);
  try {
    db.exec(`CREATE TRIGGER reject_test_catalog BEFORE INSERT ON catalog_lens
      BEGIN SELECT RAISE(ABORT, 'test catalog write rejected'); END;`);
  } finally {
    db.close();
  }
  await withServer({ databasePath }, async request => {
    assert.equal((await request('/api/v1/catalog')).status, 200);
  });
  assert.throws(() => createIrisFitServer({ databasePath, snapshotDir }), /test catalog write rejected/);
  assert.equal(readRevision(databasePath), original.revision);
  await withServer({ databasePath }, async request => {
    const catalog = await (await request('/api/v1/catalog')).json();
    assert.equal(catalog.products[0].priceCents, original.products[0].priceCents);
    assert.equal(catalog.lenses.length, original.lenses.length);
  });
  const repair = new DatabaseSync(databasePath);
  try {
    repair.exec('DROP TRIGGER reject_test_catalog');
  } finally {
    repair.close();
  }

  await withServer({ databasePath, snapshotDir }, async request => {
    const catalog = await (await request('/api/v1/catalog')).json();
    assert.equal(catalog.revision, updated.revision);
    assert.equal(catalog.products[0].priceCents, nextProduct.priceCents);
    assert.deepEqual(catalog.products[0].variants, nextProduct.variants);
    assert.equal((await request('/api/v1/sessions/current', { headers: accountHeader })).status, 200);
  });
  assert.equal(readRevision(databasePath), updated.revision);

  await withServer({ databasePath }, async request => {
    const catalog = await (await request('/api/v1/catalog')).json();
    assert.equal(catalog.revision, original.revision);
    assert.equal(catalog.products[0].variants, undefined);
    const login = await request('/api/v1/sessions', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'legacy-user', password: previousAccount.password }),
    });
    assert.equal(login.status, 200);
    assert.equal((await login.json()).user.id, previousAccount.id);
    assert.equal((await request('/api/v1/sessions/current', { method: 'DELETE', headers: accountHeader })).status, 204);
    assert.equal((await request('/api/v1/sessions/current', { headers: accountHeader })).status, 401);
  });
});
