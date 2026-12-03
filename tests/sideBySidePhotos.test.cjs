const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createPhotoWorkspace } = require('../src/tryOn/photoSession.ts');
const { createSideBySidePhotoSessions, getSideBySidePhotoStates } = require('../src/tryOn/sideBySidePhotos.ts');

function lens(productId, cacheKey = productId) {
  return { productId, cacheKey, uri: 'texture-' + cacheKey };
}

function input(uri) {
  return { uri, ownership: 'temporary' };
}

function photo(resultId) {
  return {
    status: 'ok', resultId, previewUri: 'preview-' + resultId, originalUri: 'original-' + resultId, width: 40, height: 40,
  };
}

async function drain(workspace) {
  let tail;
  do {
    tail = workspace.whenIdle();
    await tail;
  } while (tail !== workspace.whenIdle());
}

function setup(doRender = async (uri, cacheKey) => photo(`${uri}/${cacheKey}`)) {
  const calls = [];
  const released = [];
  const discarded = [];
  const workspace = createPhotoWorkspace({
    async render(uri, _, cacheKey) {
      calls.push([uri, cacheKey]);
      return doRender(uri, cacheKey);
    },
    release: async id => { released.push(id); },
    discard: uri => { discarded.push(uri); },
  });
  let snapshots = new Map();
  const sessions = createSideBySidePhotoSessions(workspace, next => { snapshots = next; });
  return {
    workspace, sessions, calls, released, discarded,
    states: (source, targets) => getSideBySidePhotoStates(snapshots, source, targets),
  };
}

test('simultaneous previews commit independently and share the retained input', async () => {
  const h = setup();
  const source = input('same');
  const targets = [lens('gray'), lens('brown')];
  h.sessions.setTargets(source, targets);
  h.sessions.setTargets(source, targets.map(item => ({ ...item })));
  await drain(h.workspace);

  assert.deepEqual(h.calls, [['same', 'gray'], ['same', 'brown']]);
  assert.equal(h.states(source, targets).gray.photo.resultId, 'same/gray');
  assert.equal(h.states(source, targets).brown.photo.resultId, 'same/brown');
  assert.equal(h.states(source, targets).brown.pending, true);
  h.sessions.settleImage('gray', 'same/gray', true);
  h.sessions.settleImage('brown', 'same/brown', true);
  assert.equal(h.states(source, targets).gray.loaded, true);
  assert.equal(h.states(source, targets).brown.loaded, true);

  h.sessions.setTargets(source, targets.slice(1));
  await drain(h.workspace);
  assert.deepEqual(h.released, ['same/gray']);
  assert.deepEqual(h.discarded, []);
  h.sessions.dispose();
  await drain(h.workspace);
  assert.deepEqual(h.released, ['same/gray', 'same/brown']);
  assert.deepEqual(h.discarded, ['same']);
});

test('changing the comparison photo hides stale output and releases the late native result', async () => {
  let finishFirst;
  const h = setup((uri, cacheKey) => uri === 'first'
    ? new Promise(resolve => { finishFirst = resolve; })
    : Promise.resolve(photo(`${uri}/${cacheKey}`)));
  const first = input('first');
  const second = input('second');
  const targets = [lens('gray')];
  h.sessions.setTargets(first, targets);
  await Promise.resolve();
  h.sessions.setTargets(second, targets);
  assert.equal(h.states(second, targets).gray.pending, true);
  assert.equal(h.states(second, targets).gray.photo, undefined);

  finishFirst(photo('late-result'));
  await drain(h.workspace);
  assert.deepEqual(h.released, ['late-result']);
  assert.deepEqual(h.discarded, ['first']);
  assert.equal(h.states(second, targets).gray.photo.resultId, 'second/gray');
  h.sessions.settleImage('gray', 'late-result', true);
  assert.equal(h.states(second, targets).gray.loaded, false);
  h.sessions.settleImage('gray', 'second/gray', true);
  assert.equal(h.states(second, targets).gray.loaded, true);
});

test('a comparison image load failure can be retried without affecting another tile', async () => {
  let next = 0;
  const h = setup(async (_, cacheKey) => photo(`${cacheKey}/${++next}`));
  const source = input('same');
  const targets = [lens('gray'), lens('brown')];
  h.sessions.setTargets(source, targets);
  await drain(h.workspace);

  h.sessions.settleImage('gray', 'gray/1', false);
  h.sessions.settleImage('brown', 'brown/2', true);
  assert.match(h.states(source, targets).gray.error, /无法显示/);
  assert.equal(h.states(source, targets).brown.loaded, true);
  h.sessions.retry('gray');
  await drain(h.workspace);
  assert.equal(h.states(source, targets).gray.photo.resultId, 'gray/3');
  assert.deepEqual(h.released, ['gray/1']);
  assert.deepEqual(h.discarded, []);
});
