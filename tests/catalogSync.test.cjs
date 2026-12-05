const assert = require('node:assert/strict');
const { setImmediate: tick } = require('node:timers/promises');
const { test } = require('node:test');
const { createCatalogSync } = require('../src/catalog/catalogSync.ts');
const { parseRemoteCatalog, parseCachedCatalogEnvelope } = require('../src/catalog/catalogParser.ts');
const { LENS_ASSET_PREFIX } = require('../shared/catalog.ts');
const { MAX_CART_TOTAL_CENTS, MAX_ITEM_QUANTITY } = require('../src/commerceRules.ts');
const { buildProductMap } = require('../src/data/catalog.ts');
const { parsePersistedCart, serializeCart, summarizeCart, tryAddCartItem } = require('../src/cart/cartLogic.ts');

const deferred = () => Promise.withResolvers();
function lens(id, digest) {
  const hash = digest.repeat(64);
  return { id, label: id, texturePath: `${LENS_ASSET_PREFIX}${id}-${hash.slice(0, 8)}.png`,
    sha256: hash, width: 128, height: 128 };
}
const baseLens = lens('gray', 'a');
const newLens = lens('gray', 'b');
const ready = lens => ({ status: 'ready', uri: `file:///${lens.sha256}.png`, cacheKey: lens.sha256 });
const textureError = lens => ({ status: 'error', uri: null, cacheKey: lens.sha256, errorCode: 'download-failed' });
const product = (id, texture = baseLens, priceCents = 9980) => ({
  id, name: id, subtitle: id, lensId: texture.id, categoryIds: ['basic'], priceCents, wearCycle: 'daily',
  packSpec: '1', diameterMm: '14', graphicDiameterMm: '13', waterContent: '50', baseCurveMm: '8.5',
  toneLabel: id, swatchHex: '#aaaaaa', ringHex: '#888888', description: id,
});
const catalog = (revision, lenses = [baseLens], products = [product('first', lenses[0])]) => ({
  schemaVersion: 1, revision, updatedAt: '2026-12-02', categories: [
    { id: 'all', label: 'All' }, { id: 'basic', label: 'Basic' },
  ], featuredProductIds: [products[0].id], lenses, products,
});
const response = data => ({ status: 200, data, etag: `"${data.revision}"` });
const old = catalog('previous');
const endpoint = 'https://irisfit.example.com';
const cached = { endpoint, catalog: old, etag: '"previous"', fetchedAtMs: 123 };

function setup(overrides = {}) {
  const persisted = [];
  const pruned = [];
  const sync = createCatalogSync({
    load: async () => null,
    fetch: async () => response(old),
    persist: async envelope => { persisted.push(envelope); },
    scan: async () => ({}),
    download: async lens => ready(lens),
    prune: (lenses, activeDigests) => { pruned.push({ lenses, active: [...activeDigests] }); },
    ...overrides,
  });
  return { sync, persisted, pruned, snapshot: sync.getSnapshot };
}

test('first online load installs the saved catalog before its downloads, with one startup refresh', async () => {
  const download = deferred();
  const h = setup({ download: () => download.promise });
  const seen = [];
  const unsubscribe = h.sync.subscribe(() => seen.push(h.snapshot()));
  const running = h.sync.start();
  assert.equal(h.sync.start(), running);
  assert.equal(h.sync.refresh(), running);
  await tick();
  assert.equal(h.persisted[0].catalog.revision, old.revision);
  assert.equal(h.snapshot().productsById.first.priceCents, 9980);
  assert.equal(h.snapshot().lensStates.gray.status, 'downloading');
  assert.equal(h.snapshot().refreshing, true);
  download.resolve(ready(baseLens));
  assert.deepEqual(await running, { ok: true, updated: true, notModified: false, errorMessage: null });
  assert.equal(h.snapshot().lensStates.gray.status, 'ready');
  assert.equal(h.snapshot().refreshing, false);
  assert.ok(seen.some(snapshot => snapshot.hydrated));
  unsubscribe();
});

test('offline cold start publishes the saved cache and forwards its ETag before the network fails', async () => {
  const remote = deferred();
  const requests = [];
  const h = setup({
    load: async () => parseCachedCatalogEnvelope(JSON.stringify(cached), endpoint),
    scan: async () => ({ gray: ready(baseLens) }),
    fetch: etag => { requests.push(etag); return remote.promise; },
  });
  const running = h.sync.start();
  await tick();
  assert.equal(h.snapshot().hydrated, true);
  assert.equal(h.snapshot().catalog.revision, old.revision);
  assert.equal(h.snapshot().lensStates.gray.status, 'ready');
  assert.deepEqual(requests, ['"previous"']);
  remote.reject(new Error('offline'));
  assert.equal((await running).ok, false);
  assert.equal(h.snapshot().syncStatus, 'offline-cached');
  assert.equal(h.snapshot().catalog.revision, old.revision);
  assert.deepEqual(h.persisted, []);
});

test('cached catalog validators stay bound to the configured backend', () => {
  assert.equal(parseCachedCatalogEnvelope(JSON.stringify(cached), 'https://other.example.com'), null);
  const raw = catalog('foreign-asset', [{ ...baseLens, texturePath: 'https://other.example.com/gray.png' }]);
  assert.equal(parseRemoteCatalog(raw), null);
});


test('an offline upgrade restores an old catalog and its verified lens without sending the old ETag', async () => {
  const { texturePath, ...legacyLens } = baseLens;
  const legacy = { fetchedAtMs: 123, etag: '"legacy"', catalog: {
    ...old,
    lenses: [{ ...legacyLens, textureUrl: 'https://iris-fit.dowdah.com/v1/lenses/gray-aaaaaaaa.png' }],
  } };
  const raw = JSON.stringify(legacy);
  const migrated = parseCachedCatalogEnvelope(raw, endpoint);
  assert.deepEqual(migrated, { endpoint, catalog: old, etag: null, fetchedAtMs: 123 });
  assert.equal(migrated.catalog.lenses[0].texturePath, texturePath);

  let online = false;
  const h = setup({
    load: async () => parseCachedCatalogEnvelope(raw, endpoint),
    scan: async lenses => {
      assert.deepEqual(lenses, [baseLens]);
      return { gray: ready(baseLens) };
    },
    fetch: async etag => {
      assert.equal(etag, null);
      if (!online) throw new Error('offline');
      return response(old);
    },
    download: () => assert.fail('The verified texture should be reused'),
  });

  assert.equal((await h.sync.start()).ok, false);
  assert.equal(h.snapshot().syncStatus, 'offline-cached');
  assert.equal(h.snapshot().productsById.first.priceCents, 9980);
  assert.deepEqual(h.snapshot().lensStates.gray, ready(baseLens));
  assert.deepEqual(h.persisted, []);

  online = true;
  assert.equal((await h.sync.refresh()).updated, true);
  assert.deepEqual(h.persisted[0].catalog, old);
  assert.equal(h.persisted[0].etag, response(old).etag);
});

test('only a legacy cache with matching pinned lens URLs can migrate', () => {
  const { texturePath, ...legacyLens } = baseLens;
  const validUrl = 'https://iris-fit.dowdah.com/v1/lenses/gray-aaaaaaaa.png';
  for (const textureUrl of [undefined, validUrl.replace('iris-fit.dowdah.com', 'other.example.com'),
    validUrl.replace('aaaaaaaa', 'bbbbbbbb'), validUrl + '?other']) {
    const raw = { catalog: { ...old, lenses: [{ ...legacyLens, textureUrl }] } };
    assert.equal(parseCachedCatalogEnvelope(JSON.stringify(raw), endpoint), null);
  }
  assert.equal(parseCachedCatalogEnvelope(JSON.stringify({ catalog: old }), endpoint), null);
  const legacy = { ...old, lenses: [{ ...legacyLens, textureUrl: validUrl }] };
  assert.equal(parseCachedCatalogEnvelope(JSON.stringify({ endpoint, catalog: legacy }), endpoint), null);
  assert.equal(parseRemoteCatalog(legacy), null);
});

test('HTTP 304 repairs a missing texture and shares the same download with rapid retry taps', async () => {
  const download = deferred();
  let downloads = 0;
  const h = setup({
    load: async () => cached,
    fetch: async etag => { assert.equal(etag, cached.etag); return { status: 304 }; },
    download: () => { downloads++; return download.promise; },
  });
  const running = h.sync.start();
  await tick();
  const retry = h.sync.retryLensTexture('gray');
  const repeated = h.sync.retryLensTexture('gray');
  await tick();
  assert.equal(downloads, 1);
  download.resolve(ready(baseLens));
  const [result] = await Promise.all([running, retry, repeated]);
  assert.equal(result.notModified, true);
  assert.equal(h.snapshot().lensStates.gray.status, 'ready');
  assert.deepEqual(h.persisted, []);
  assert.deepEqual(h.pruned, [{ lenses: old.lenses, active: [] }]);
});

test('an invalid candidate never replaces the active catalog, ETag or texture', async () => {
  const requests = [];
  const h = setup({
    load: async () => cached,
    scan: async lenses => lenses[0] === baseLens ? ({ gray: ready(baseLens) }) : ({}),
    fetch: async etag => { requests.push(etag); return response(catalog('candidate', [newLens])); },
    download: async lens => textureError(lens),
  });
  assert.equal((await h.sync.start()).ok, false);
  assert.equal(h.snapshot().catalog, old);
  assert.deepEqual(h.snapshot().lensStates.gray, ready(baseLens));
  assert.equal(h.snapshot().syncStatus, 'offline-cached');
  assert.deepEqual(h.persisted, []);
  assert.deepEqual(h.pruned, [{ lenses: old.lenses, active: [] }]);
  await h.sync.refresh();
  assert.deepEqual(requests, [cached.etag, cached.etag]);
});

test('candidate publication waits for disk and ignores a stale retry for a replaced digest', async () => {
  const oldDownload = deferred();
  const commit = deferred();
  const remote = deferred();
  const next = catalog('candidate', [newLens]);
  const h = setup({
    load: async () => cached,
    fetch: () => remote.promise,
    download: lens => lens.sha256 === baseLens.sha256 ? oldDownload.promise : Promise.resolve(ready(lens)),
    persist: async snapshot => { assert.equal(snapshot.catalog.revision, next.revision); await commit.promise; },
  });
  const running = h.sync.start();
  await tick();
  const retry = h.sync.retryLensTexture('gray');
  remote.resolve(response(next));
  await tick();
  assert.equal(h.snapshot().catalog, old);
  commit.resolve();
  assert.equal((await running).updated, true);
  assert.deepEqual(h.pruned[0].active, [baseLens.sha256]);
  assert.deepEqual(h.snapshot().lensStates.gray, ready(newLens));
  oldDownload.resolve(ready(baseLens));
  await retry;
  assert.deepEqual(h.snapshot().lensStates.gray, ready(newLens));
  assert.deepEqual(h.pruned[1], { lenses: next.lenses, active: [] });
});

test('cart storage and catalog share the quantity and cents constraints; delisted SKUs remain removable', () => {
  const active = buildProductMap(old.products);
  const fromDisk = parsePersistedCart('{"version":1,"items":[{"productId":"first","quantity":98},{"productId":"retired","quantity":2}]}');
  const added = tryAddCartItem(fromDisk, 'first', active);
  assert.equal(added.status, 'added');
  assert.equal(tryAddCartItem(added.items, 'first', active).status, 'limit');
  assert.equal(tryAddCartItem(fromDisk, 'retired', active).status, 'unavailable');
  const summary = summarizeCart(added.items, active);
  assert.equal(summary.totalCents, 9980 * MAX_ITEM_QUANTITY);
  assert.equal(summary.totalQuantity, 99);
  assert.deepEqual(summary.unavailableItems, [{ productId: 'retired', quantity: 2 }]);
  assert.deepEqual(parsePersistedCart(serializeCart(added.items)), added.items);
  const boundary = Math.floor(MAX_CART_TOTAL_CENTS / MAX_ITEM_QUANTITY);
  assert.ok(parseRemoteCatalog(catalog('bound', [baseLens], [product('first', baseLens, boundary)])));
  assert.equal(parseRemoteCatalog(catalog('overflow', [baseLens], [product('first', baseLens, boundary + 1)])), null);
});

test('the remote and cached catalog validate variant identity, availability, and maximum cart price', () => {
  const variants = [
    { id: 'sample-pack', label: '两片装', packSpec: '2 片/盒', priceCents: 1200 },
    { id: 'sample-large-pack', label: '大盒', priceCents: MAX_CART_TOTAL_CENTS, available: false },
  ];
  const raw = catalog('variants', [baseLens], [{ ...product('first'), variants }]);
  assert.deepEqual(parseRemoteCatalog(raw)?.products[0].variants, variants);
  assert.deepEqual(parseCachedCatalogEnvelope(JSON.stringify({ ...cached, catalog: raw }), endpoint)?.catalog.products[0].variants, variants);
  assert.equal(Object.hasOwn(parseRemoteCatalog(old).products[0], 'variants'), false);

  const malformed = [
    [{ ...variants[0], id: 'bad id' }],
    [{ ...variants[0], label: ' ' }],
    [{ ...variants[0], packSpec: null }],
    [{ ...variants[0], priceCents: -1 }],
    [{ ...variants[0], priceCents: 1.5 }],
    [{ ...variants[0], available: 'false' }],
    [variants[0], { ...variants[0], priceCents: 1300 }],
    [variants[0], { ...variants[1], available: true }],
    [{ ...variants[0], priceCents: Math.floor(MAX_CART_TOTAL_CENTS / MAX_ITEM_QUANTITY) }],
  ];
  for (const invalidVariants of malformed) {
    assert.equal(parseRemoteCatalog({ ...raw, products: [{ ...raw.products[0], variants: invalidVariants }] }), null);
  }
});
