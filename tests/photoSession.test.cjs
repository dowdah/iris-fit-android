const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createPhotoWorkspace } = require('../src/tryOn/photoSession.ts');
const { normalizePhotoPickerResult } = require('../src/tryOn/photoPickerResult.ts');

const texture = cacheKey => ({ uri: 'texture-' + cacheKey, cacheKey });
const input = (uri, ownership = 'temporary') => ({ uri, ownership });
const photo = resultId => ({ status: 'ok', resultId, originalUri: resultId + '-original',
  previewUri: resultId + '-preview', width: 40, height: 40 });

async function drain(workspace) {
  let work;
  do {
    work = workspace.whenIdle();
    await work;
  } while (work !== workspace.whenIdle());
}

function setup() {
  const calls = [];
  const deleted = [];
  const released = [];
  const workspace = createPhotoWorkspace({
    render(uri, _, cacheKey) {
      return new Promise(resolve => calls.push({ uri, cacheKey, resolve }));
    },
    release: async id => { released.push(id); },
    discard: uri => { deleted.push(uri); },
  });

  function session() {
    let state;
    const commits = [];
    const api = workspace.createSession({
      onChange: next => { state = next; },
      onCommit: next => { commits.push(next.request.resetView); },
      describeFailure: result => result.code ?? result.status,
    }, null);
    api.setLens(texture('a'));
    return { ...api, state: () => state, commits };
  }

  return { workspace, calls, deleted, released, session };
}

test('cancelled and malformed picker results use the same contract as recovered selections', () => {
  assert.deepEqual(normalizePhotoPickerResult({ canceled: true, assets: null }, input), { status: 'canceled' });
  assert.deepEqual(normalizePhotoPickerResult({ code: 'picker-error' }, input), { status: 'error' });
  assert.deepEqual(normalizePhotoPickerResult({ canceled: false, assets: [] }, input), { status: 'error' });
  assert.deepEqual(normalizePhotoPickerResult({ canceled: false, assets: [{ uri: 'picked' }] }, input),
    { status: 'selected', input: input('picked') });
});

test('a result is staged until both layers are loaded; layer failure and no face preserve a valid preview', async () => {
  const h = setup();
  const s = h.session();
  s.choose(input('old', 'external'));
  await Promise.resolve();
  h.calls[0].resolve(photo('old'));
  await drain(h.workspace);
  assert.equal(s.state().preview, null);
  assert.equal(s.state().candidate.photo.resultId, 'old');
  s.settleImages('old', true);
  s.choose(input('bad'));
  await Promise.resolve();
  h.calls[1].resolve(photo('bad'));
  await drain(h.workspace);
  s.settleImages('bad', false);
  await drain(h.workspace);
  s.choose(input('no-face'));
  await Promise.resolve();
  h.calls[2].resolve({ status: 'no-face' });
  await drain(h.workspace);
  assert.equal(s.state().preview.photo.resultId, 'old');
  assert.equal(s.state().notice, 'no-face');
  assert.deepEqual(h.released, ['bad']);
  assert.deepEqual(h.deleted, ['bad', 'no-face']);
  assert.deepEqual(s.commits, [true]);
});

test('latest photo owns the candidate and superseded native results and temporary inputs are released', async () => {
  const h = setup();
  const s = h.session();
  s.choose(input('first'));
  await Promise.resolve();
  s.choose(input('skipped'));
  s.choose(input('latest'));
  h.calls[0].resolve(photo('first'));
  while (h.calls.length < 2) await Promise.resolve();
  assert.deepEqual(h.calls.map(call => call.uri), ['first', 'latest']);
  h.calls[1].resolve(photo('latest'));
  await drain(h.workspace);
  s.settleImages('first', true);
  assert.equal(s.state().preview, null);
  s.settleImages('latest', true);
  assert.equal(s.state().preview.photo.resultId, 'latest');
  assert.deepEqual(h.released, ['first']);
  assert.deepEqual(h.deleted, ['first', 'skipped']);
});

test('texture change during a failed replacement restores the previous input with the new lens', async () => {
  const h = setup();
  const s = h.session();
  s.choose(input('old'));
  await Promise.resolve();
  h.calls[0].resolve(photo('old-a'));
  await drain(h.workspace);
  s.settleImages('old-a', true);
  s.choose(input('replacement'));
  await Promise.resolve();
  s.setLens(texture('b'));
  h.calls[1].resolve(photo('replacement-a'));
  while (h.calls.length < 3) await Promise.resolve();
  h.calls[2].resolve({ status: 'no-face' });
  while (h.calls.length < 4) await Promise.resolve();
  assert.equal(h.calls[3].uri, 'old');
  assert.equal(h.calls[3].cacheKey, 'b');
  h.calls[3].resolve(photo('old-b'));
  await drain(h.workspace);
  s.settleImages('old-b', true);
  await drain(h.workspace);
  assert.equal(s.state().preview.photo.resultId, 'old-b');
  assert.equal(s.state().notice, 'no-face');
  assert.deepEqual(s.commits, [true, false]);
  assert.deepEqual(h.released, ['replacement-a', 'old-a']);
  assert.deepEqual(h.deleted, ['replacement']);
});

test('comparison reuses the input and preserves the view even when products share a texture', async () => {
  const h = setup();
  const s = h.session();
  s.setLens({ ...texture('a'), productId: 'base' });
  s.choose(input('comparison-source'));
  await new Promise(setImmediate);
  h.calls[0].resolve(photo('base-preview'));
  await drain(h.workspace);
  s.settleImages('base-preview', true);

  s.setLens({ ...texture('a'), productId: 'other' });
  await new Promise(setImmediate);
  assert.equal(s.state().preview.request.lens.productId, 'base');
  assert.equal(h.calls[1].uri, 'comparison-source');
  assert.equal(h.calls[1].cacheKey, 'a');
  h.calls[1].resolve(photo('other-preview'));
  await drain(h.workspace);
  assert.equal(s.state().candidate.request.lens.productId, 'other');
  assert.equal(s.state().preview.request.lens.productId, 'base');
  s.settleImages('other-preview', true);
  await drain(h.workspace);
  assert.equal(s.state().preview.request.lens.productId, 'other');
  assert.deepEqual(s.commits, [true, false]);
  assert.deepEqual(h.released, ['base-preview']);
  assert.deepEqual(h.deleted, []);

  s.clear();
  await drain(h.workspace);
  assert.deepEqual(h.released, ['base-preview', 'other-preview']);
  assert.deepEqual(h.deleted, ['comparison-source']);
});

test('a failed comparison can be retried or canceled without misattributing the committed image', async () => {
  const h = setup();
  const s = h.session();
  const base = { ...texture('a'), productId: 'base' };
  const other = { ...texture('b'), productId: 'other' };
  s.setLens(base);
  s.choose(input('comparison-source'));
  await new Promise(setImmediate);
  h.calls[0].resolve(photo('base-preview'));
  await drain(h.workspace);
  s.settleImages('base-preview', true);

  s.setLens(other);
  await new Promise(setImmediate);
  h.calls[1].resolve(photo('failed-preview'));
  await drain(h.workspace);
  s.settleImages('failed-preview', false);
  assert.equal(s.state().loading, false);
  assert.equal(s.state().preview.request.lens.productId, 'base');
  assert.equal(s.state().notice, '无法载入这款镜片的试戴效果。');

  s.retryLens();
  await new Promise(setImmediate);
  assert.equal(h.calls[2].uri, 'comparison-source');
  assert.equal(h.calls[2].cacheKey, 'b');
  s.setLens(base);
  assert.equal(s.state().loading, false);
  assert.equal(s.state().notice, null);
  h.calls[2].resolve(photo('stale-preview'));
  await drain(h.workspace);
  s.settleImages('stale-preview', true);
  assert.equal(s.state().preview.photo.resultId, 'base-preview');
  assert.deepEqual(s.commits, [true]);
  assert.deepEqual(h.released, ['failed-preview', 'stale-preview']);
  assert.deepEqual(h.deleted, []);
});

test('leaving or ending a session cannot release the next session’s temporary input or result', async () => {
  const h = setup();
  const first = h.session();
  first.choose(input('shared'));
  await Promise.resolve();
  first.clear(false);
  const next = h.session();
  next.choose(input('shared'));
  h.calls[0].resolve(photo('retired'));
  while (h.calls.length < 2) await Promise.resolve();
  h.calls[1].resolve(photo('current'));
  await drain(h.workspace);
  next.settleImages('current', true);
  assert.deepEqual(h.released, ['retired']);
  assert.deepEqual(h.deleted, []);
  next.clear();
  await drain(h.workspace);
  assert.deepEqual(h.released, ['retired', 'current']);
  assert.deepEqual(h.deleted, ['shared']);
});

test('photo image loading reports success only after both layers and failure for either layer', () => {
  const { createPhotoImageLoading } = require('../src/tryOn/photoImageLoading.ts');
  for (const [first, second] of [['original', 'preview'], ['preview', 'original']]) {
    const good = createPhotoImageLoading();
    assert.equal(good(first, true), undefined);
    assert.equal(good(first, false), undefined);
    assert.equal(good(second, true), true);
    assert.equal(good(second, false), undefined);
    const broken = createPhotoImageLoading();
    assert.equal(broken(first, true), undefined);
    assert.equal(broken(second, false), false);
    assert.equal(broken(second, true), undefined);
  }
});
