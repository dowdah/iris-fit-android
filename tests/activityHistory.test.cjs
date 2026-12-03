const assert = require('node:assert/strict');
const { test } = require('node:test');

const {
  createActivityHistoryStore,
  getActivityStorageFiles,
  parseActivitySnapshot,
} = require('../src/activity/activityHistory.ts');

const entry = (productId, atMs) => ({ productId, atMs });
const serialize = (revision, browsed = [], tried = [], purgePrevious = false) =>
  JSON.stringify({ version: 1, revision, purgePrevious, browsed, tried });

function mockStorage(records = [null, null]) {
  const slots = [...records];
  const options = {
    slots,
    async readSlot(slot) { return slots[slot]; },
    async writeSlot(slot, data) { slots[slot] = data; },
    async removeSlot(slot) { slots[slot] = null; },
  };
  return options;
}

function observe(store, condition) {
  return new Promise(resolve => {
    const check = () => {
      if (!condition(store.getSnapshot())) return;
      unsubscribe();
      resolve(store.getSnapshot());
    };
    const unsubscribe = store.subscribe(check);
    check();
  });
}

test('activity snapshots keep bounded, deduplicated metadata and reject invalid envelopes', () => {
  const full = Array.from({ length: 40 }, (_, i) => entry(`product-${i}`, 100 - i));
  const snapshot = parseActivitySnapshot(serialize(1, [
    { ...entry('current', 101), path: 'content://test' },
    entry('../other', 100),
    entry('negative', -1),
    entry('date-overflow', 8_640_000_000_000_001),
    entry('current', 98),
    ...full,
  ], [
    { ...entry('live', 42), mode: 'live', uri: 'content://photo' },
    { ...entry('invalid-mode', 44), mode: 'file' },
    { ...entry('photo', 41), mode: 'photo' },
  ]));
  assert.equal(snapshot.browsed.length, 30);
  assert.deepEqual(snapshot.browsed.slice(0, 2), [entry('current', 101), entry('product-0', 100)]);
  assert.deepEqual(snapshot.tried, [{ ...entry('live', 42), mode: 'live' }, { ...entry('photo', 41), mode: 'photo' }]);
  assert.equal(parseActivitySnapshot('invalid'), null);
  assert.equal(parseActivitySnapshot(serialize(1, [], [], 'invalid')), null);
});

test('guest and account namespaces produce distinct files, including escaped ids', () => {
  const names = [undefined, 'guest', 'owner', 'owner/a', 'owner_002fa'].flatMap(getActivityStorageFiles);
  assert.equal(new Set(names).size, names.length);
  assert.ok(names.every(name => !name.includes('/')));
});

test('records received during startup merge into the saved history in event order', async () => {
  let releaseRead;
  const readGate = new Promise(resolve => { releaseRead = resolve; });
  const storage = mockStorage([null, serialize(1, [entry('saved', 11), entry('other', 8)])]);
  const firstRead = storage.readSlot;
  storage.readSlot = async slot => {
    await readGate;
    return firstRead(slot);
  };
  let time = 20;
  const store = createActivityHistoryStore(storage, () => time++);
  const loading = store.load();
  await Promise.resolve();
  store.recordBrowse('saved');
  store.recordTryOn('lens', 'photo');
  store.recordBrowse('new');
  store.recordTryOn('lens', 'live');
  releaseRead();
  await loading;
  assert.deepEqual(store.getSnapshot(), {
    status: 'ready', clearing: false,
    browsed: [entry('new', 22), entry('saved', 20), entry('other', 8)],
    tried: [{ ...entry('lens', 23), mode: 'live' }],
  });
  const reopened = createActivityHistoryStore(storage);
  await reopened.load();
  assert.deepEqual(reopened.getSnapshot(), store.getSnapshot());
});

test('clearing persists the retained kind, scrubs backup, and keeps records queued after clear', async () => {
  const retained = { ...entry('retained', 3), mode: 'photo' };
  const oldEntry = entry('private-old', 1);
  const storage = mockStorage([null, serialize(1, [oldEntry], [retained])]);
  const store = createActivityHistoryStore(storage, () => 20);
  await store.load();
  store.recordBrowse('before-clear');
  const clearing = store.clear('browsed');
  assert.equal(store.getSnapshot().clearing, true);
  assert.deepEqual(store.getSnapshot().browsed, [oldEntry]);
  store.recordBrowse('after-clear');
  assert.equal(await clearing, true);
  await observe(store, state => state.browsed[0]?.productId === 'after-clear');
  assert.deepEqual(store.getSnapshot().tried, [retained]);
  assert.ok(storage.slots.every(slot => !slot?.includes('private-old') && !slot?.includes('before-clear')));
  const reopened = createActivityHistoryStore(storage);
  await reopened.load();
  assert.deepEqual(reopened.getSnapshot().browsed, [entry('after-clear', 20)]);
  assert.deepEqual(reopened.getSnapshot().tried, [retained]);
});

test('a failed clear restores the prior on-disk snapshot and keeps the displayed history', async () => {
  const before = entry('private-old', 1);
  const storage = mockStorage([null, serialize(1, [before])]);
  const remove = storage.removeSlot;
  storage.removeSlot = async slot => {
    if (slot === 1) throw new Error('delete failed');
    await remove(slot);
  };
  const store = createActivityHistoryStore(storage);
  await store.load();
  assert.equal(await store.clear('all'), false);
  assert.deepEqual(store.getSnapshot(), { status: 'ready', clearing: false, tried: [], browsed: [before] });
  assert.equal(storage.slots[0], null);
  assert.deepEqual(parseActivitySnapshot(storage.slots[1]).browsed, [before]);
});

test('the next launch finishes interrupted scrubbing before it exposes the redacted history', async () => {
  const storage = mockStorage([serialize(2, [], [], true), serialize(1, [entry('private-old', 1)])]);
  const store = createActivityHistoryStore(storage);
  await store.load();
  assert.deepEqual(store.getSnapshot(), { status: 'ready', clearing: false, tried: [], browsed: [] });
  assert.equal(storage.slots[1], null);
});

test('records accepted during a write failure survive the next successful retry', async () => {
  const storage = mockStorage([null, serialize(1)]);
  const write = storage.writeSlot;
  storage.writeSlot = async () => { throw new Error('storage failed'); };
  let time = 10;
  const store = createActivityHistoryStore(storage, () => time++);
  await store.load();
  store.recordBrowse('lens');
  store.recordTryOn('lens', 'photo');
  await observe(store, state => state.status === 'error');
  store.recordBrowse('lens');
  storage.writeSlot = write;
  await store.load();
  assert.deepEqual(store.getSnapshot().browsed, [entry('lens', 12)]);
  assert.deepEqual(store.getSnapshot().tried, [{ ...entry('lens', 11), mode: 'photo' }]);
});
