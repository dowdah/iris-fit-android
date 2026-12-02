const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createPhotoRecovery, parsePendingTryOnContext } = require('../src/tryOn/photoRecovery.ts');
const { activeScreen, goBack, getReturnPath, startNavigation, pushScreen, openCart,
  removeUnavailableScreens } = require('../src/navigation.ts');
const { resolveInitialTryOnMode, parseLivePreferences } = require('../src/tryOnMode.ts');

const hasProduct = id => ['first', 'second'].includes(id);
const validPath = { tab: 'shop', screens: [{ screen: 'detail', productId: 'first' }, { screen: 'cart' }] };
const selected = { status: 'selected', input: { uri: 'content://photo/1', ownership: 'external' } };

function setup(context, readPhoto = async () => selected) {
  const arrivals = [];
  const discarded = [];
  let consumed = 0;
  let cleared = 0;
  let errors = 0;
  const recovery = createPhotoRecovery({
    readPhoto,
    consumeContext() { consumed++; return context; },
    clearContext() { cleared++; },
    discardPhoto: input => discarded.push(input),
    restore: navigation => arrivals.push(navigation),
    onUnrecoverable() { errors++; },
  });
  return { recovery, arrivals, discarded, counts: () => ({ consumed, cleared, errors }) };
}

test('a recreated activity can receive the photo after startup and restore the full return path once', async () => {
  const context = parsePendingTryOnContext({ productId: 'second', source: 'cart', returnPath: validPath }, hasProduct);
  const responses = [null, selected, null];
  const h = setup(context, async () => responses.shift());
  await h.recovery.check();
  await Promise.all([h.recovery.check(), h.recovery.check()]);
  assert.equal(h.counts().consumed, 1);
  assert.equal(h.arrivals.length, 1);
  let current = h.arrivals[0];
  assert.deepEqual(getReturnPath(current), validPath);
  assert.equal(current.stack.at(-1).productId, 'second');
  assert.deepEqual(current.stack.at(-1).recoveredPhoto, selected.input);
  for (const screen of ['cart', 'detail', 'shop']) {
    current = goBack(current);
    assert.equal(activeScreen(current), screen);
  }
});

test('old markers restore by product while invalid paths fall back to their valid source', async () => {
  const legacy = parsePendingTryOnContext({ productId: 'second', lensId: 'gray' }, hasProduct);
  assert.deepEqual(legacy, { productId: 'second', source: 'detail' });
  const lostPath = { tab: 'shop', screens: [{ screen: 'detail', productId: 'removed' }, { screen: 'cart' }] };
  const fallback = parsePendingTryOnContext({ productId: 'second', source: 'cart', returnPath: lostPath }, hasProduct);
  const h = setup(fallback, async () => ({ status: 'canceled' }));
  await h.recovery.check();
  assert.equal(activeScreen(goBack(h.arrivals[0])), 'cart');
  assert.equal(h.arrivals[0].stack.at(-1).recoveredPhoto, undefined);
  const h2 = setup(legacy, async () => { throw Error('missing URI'); });
  await h2.recovery.check();
  assert.equal(activeScreen(goBack(h2.arrivals[0])), 'detail');
  assert.match(h2.arrivals[0].stack.at(-1).recoveryNotice, /重新选图/);
});

test('missing context and delisted products cannot restore a route and discard the selected file', async () => {
  const context = parsePendingTryOnContext({ productId: 'removed', source: 'detail' }, hasProduct);
  assert.equal(context, null);
  assert.equal(parsePendingTryOnContext('corrupt', hasProduct), null);
  const h = setup(context);
  await h.recovery.check();
  assert.deepEqual(h.arrivals, []);
  assert.deepEqual(h.discarded, [selected.input]);
  assert.equal(h.counts().errors, 1);
});

test('a pending result racing user navigation is discarded without consuming a new picker marker', async () => {
  let resolve;
  let reads = 0;
  const h = setup({ productId: 'first', source: 'detail' }, () => {
    if (reads++) return Promise.resolve(null);
    return new Promise(done => { resolve = done; });
  });
  const first = h.recovery.check();
  await Promise.resolve();
  h.recovery.abandon();
  resolve(selected);
  await first;
  await h.recovery.check();
  assert.deepEqual(h.arrivals, []);
  assert.deepEqual(h.discarded, [selected.input]);
  assert.deepEqual(h.counts(), { consumed: 0, cleared: 1, errors: 0 });
});

test('navigation preserves existing stack entries and keeps legacy live preference defaults', () => {
  const detail = pushScreen(startNavigation(), { screen: 'detail', productId: 'first' });
  const cart = openCart(detail);
  assert.equal(goBack(cart).stack[0], detail.stack[0]);
  assert.equal(removeUnavailableScreens(cart, () => false).stack[0], cart.stack[1]);
  assert.equal(resolveInitialTryOnMode('live', true), 'photo');
  assert.equal(resolveInitialTryOnMode('live', false), 'live');
  assert.deepEqual(parseLivePreferences('{"renderMode":"smooth","delegatePreference":"cpu"}'),
    { renderMode: 'smooth', delegatePreference: 'cpu' });
  assert.deepEqual(parseLivePreferences('invalid'), { renderMode: 'synced', delegatePreference: 'gpu' });
});
