const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createPhotoRecovery, parsePendingTryOnContext } = require('../src/tryOn/photoRecovery.ts');
const { activeScreen, goBack, getReturnPath, startNavigation, pushScreen, openCart,
  removeUnavailableScreens } = require('../src/navigation.ts');
const { resolveInitialTryOnMode, parseLivePreferences } = require('../src/tryOnMode.ts');

const hasProduct = id => ['first', 'second'].includes(id);
const validPath = { tab: 'shop', screens: [{ screen: 'detail', productId: 'first' }, { screen: 'cart' }] };
const selected = { status: 'selected', input: { uri: 'content://photo/1', ownership: 'external' } };

function setup(context, readPhoto = async () => selected, accountId = null) {
  const arrivals = [];
  const discarded = [];
  let consumed = 0;
  let cleared = 0;
  let errors = 0;
  const makeTarget = id => ({ accountId: id, restore: navigation => arrivals.push(navigation) });
  let target = makeTarget(accountId);
  const recovery = createPhotoRecovery({
    getTarget: () => target,
    readPhoto,
    consumeContext() { consumed++; return context; },
    clearContext() { cleared++; },
    discardPhoto: input => discarded.push(input),
    onUnrecoverable() { errors++; },
  });
  return {
    recovery, arrivals, discarded,
    updateIdentity(id) { target = id === undefined ? null : makeTarget(id); },
    counts: () => ({ consumed, cleared, errors }),
  };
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

test('photo recovery restores the active lens and comparison from favorites', async () => {
  const path = { tab: 'account', screens: [{ screen: 'favorites' }] };
  const context = parsePendingTryOnContext({
    productId: 'first', source: 'favorites', returnPath: path,
    comparisonProductIds: ['first', 'second', 'second'], activeProductId: 'second',
  }, hasProduct);
  const h = setup(context);
  await h.recovery.check();
  const current = h.arrivals[0];
  const entry = current.stack.at(-1);
  assert.deepEqual(entry.comparisonProductIds, ['first', 'second']);
  assert.equal(entry.activeProductId, 'second');
  assert.deepEqual(entry.recoveredPhoto, selected.input);
  assert.equal(activeScreen(goBack(current)), 'favorites');

  const unavailable = parsePendingTryOnContext({
    productId: 'first', source: 'favorites', returnPath: path,
    comparisonProductIds: ['first', 'removed'], activeProductId: 'removed',
  }, hasProduct);
  assert.deepEqual(unavailable.comparisonProductIds, ['first']);
  assert.equal(unavailable.activeProductId, undefined);
});

test('photos opened from activity return to the right list after Android recreates the activity', async () => {
  const history = pushScreen(startNavigation('account'), { screen: 'history', kind: 'browsed' });
  const tryOn = { screen: 'tryon', productId: 'second', source: 'history' };
  const direct = pushScreen(history, tryOn);
  const fromDetail = pushScreen(pushScreen(history, { screen: 'detail', productId: 'second' }), {
    ...tryOn, source: 'detail',
  });

  for (const [navigation, source] of [[direct, 'history'], [fromDetail, 'detail']]) {
    const path = getReturnPath(navigation);
    const context = parsePendingTryOnContext({ productId: 'second', source, returnPath: path }, hasProduct);
    const h = setup(context);
    await h.recovery.check();
    const recovered = h.arrivals[0];
    assert.deepEqual(getReturnPath(recovered), path);
    const origin = source === 'detail' ? goBack(goBack(recovered)) : goBack(recovered);
    assert.equal(activeScreen(origin), 'history');
    assert.equal(origin.stack.at(-1).kind, 'browsed');
    assert.equal(origin.tab, 'account');
  }
  assert.equal(activeScreen(goBack(openCart(direct))), 'history');
  const corrupt = parsePendingTryOnContext({
    productId: 'second', source: 'history', returnPath: { tab: 'account', screens: [{ screen: 'history', kind: 'other' }] },
  }, hasProduct);
  assert.equal(corrupt.returnPath, undefined);
});

test('pending picker results only restore in their original account or guest scope', async () => {
  const account = parsePendingTryOnContext({ accountId: 'account-a', productId: 'first', source: 'detail' }, hasProduct);
  const guest = parsePendingTryOnContext({ accountId: null, productId: 'first', source: 'detail' }, hasProduct);
  assert.equal(parsePendingTryOnContext({ accountId: 7, productId: 'first', source: 'detail' }, hasProduct), null);
  for (const [marker, otherScope] of [[account, null], [account, 'account-b'], [guest, 'account-a']]) {
    const h = setup(marker, undefined, otherScope);
    await h.recovery.check();
    assert.deepEqual(h.arrivals, []);
    assert.deepEqual(h.discarded, [selected.input]);
    assert.equal(h.counts().errors, 1);
  }
  for (const [marker, scope] of [[account, 'account-a'], [guest, null]]) {
    const h = setup(marker, undefined, scope);
    await h.recovery.check();
    assert.deepEqual(h.arrivals[0].stack.at(-1).recoveredPhoto, selected.input);
    assert.equal(h.arrivals[0].stack.at(-1).legacyRecoveredPhoto, undefined);
  }
});

test('an unavailable session leaves the picker result and marker untouched until the original account is verified', async () => {
  const marker = {
    accountId: 'account-a', productId: 'second', source: 'cart', returnPath: validPath,
    comparisonProductIds: ['second', 'first'], activeProductId: 'first',
  };
  let reads = 0;
  const h = setup(marker, async () => (++reads === 1 ? selected : null));
  h.updateIdentity(undefined);
  await Promise.all([h.recovery.check(), h.recovery.check()]);
  assert.equal(reads, 0);
  assert.deepEqual(h.arrivals, []);
  assert.deepEqual(h.counts(), { consumed: 0, cleared: 0, errors: 0 });

  h.updateIdentity('account-a');
  await Promise.all([h.recovery.check(), h.recovery.check()]);
  assert.equal(reads, 1);
  assert.equal(h.arrivals.length, 1);
  const navigation = h.arrivals[0];
  assert.deepEqual(getReturnPath(navigation), validPath);
  assert.deepEqual(navigation.stack.at(-1).recoveredPhoto, selected.input);
  assert.deepEqual(navigation.stack.at(-1).comparisonProductIds, marker.comparisonProductIds);
  assert.equal(navigation.stack.at(-1).activeProductId, 'first');
  assert.deepEqual(h.counts(), { consumed: 1, cleared: 0, errors: 0 });
  assert.deepEqual(h.discarded, []);
});

test('results that arrive after identity verification can still be recovered', async () => {
  const marker = { accountId: 'account-a', productId: 'first', source: 'detail' };
  let available = false;
  const h = setup(marker, async () => available ? selected : null, 'account-a');
  await h.recovery.check();
  assert.equal(h.counts().consumed, 0);
  available = true;
  await h.recovery.check();
  assert.deepEqual(h.arrivals[0].stack.at(-1).recoveredPhoto, selected.input);
});

test('an in-flight picker result is retained while the recovery target changes', async () => {
  for (const nextAccount of ['account-a', 'account-b', null]) {
    const marker = { accountId: 'account-a', productId: 'first', source: 'detail' };
    let completeRead;
    let reads = 0;
    const h = setup(marker, () => {
      reads++;
      return new Promise(resolve => { completeRead = resolve; });
    }, 'account-a');
    const firstCheck = h.recovery.check();
    await Promise.resolve();
    h.updateIdentity(undefined);
    completeRead(selected);
    await firstCheck;
    assert.deepEqual(h.counts(), { consumed: 0, cleared: 0, errors: 0 });
    assert.deepEqual(h.arrivals, []);
    assert.deepEqual(h.discarded, []);

    h.updateIdentity(nextAccount);
    await h.recovery.check();
    assert.equal(reads, 1);
    const matches = nextAccount === 'account-a';
    assert.equal(h.arrivals.length, matches ? 1 : 0);
    assert.deepEqual(h.discarded, matches ? [] : [selected.input]);
    assert.deepEqual(h.counts(), { consumed: 1, cleared: 0, errors: matches ? 0 : 1 });
  }
});

test('a picker completion uses the target registered after its native read began', async () => {
  for (const nextAccount of ['account-a', 'account-b']) {
    const originalArrivals = [];
    const currentArrivals = [];
    const discarded = [];
    let unrecoverable = 0;
    let target = { accountId: 'account-a', restore: navigation => originalArrivals.push(navigation) };
    let finishRead;
    let reads = 0;
    const recovery = createPhotoRecovery({
      getTarget: () => target,
      readPhoto() {
        reads++;
        return new Promise(resolve => { finishRead = resolve; });
      },
      consumeContext: () => ({ accountId: 'account-a', productId: 'first', source: 'detail' }),
      clearContext() {},
      discardPhoto: input => discarded.push(input),
      onUnrecoverable() { unrecoverable++; },
    });
    const reading = recovery.check();
    await Promise.resolve();
    target = { accountId: nextAccount, restore: navigation => currentArrivals.push(navigation) };
    const queued = recovery.check();
    finishRead(selected);
    await Promise.all([reading, queued]);

    const sameAccount = nextAccount === 'account-a';
    assert.equal(reads, 1);
    assert.deepEqual(originalArrivals, []);
    assert.deepEqual(currentArrivals.map(navigation => navigation.stack.at(-1).recoveredPhoto),
      sameAccount ? [selected.input] : []);
    assert.deepEqual(discarded, sameAccount ? [] : [selected.input]);
    assert.equal(unrecoverable, sameAccount ? 0 : 1);
  }
});

test('user navigation can abandon an unverified selection without consuming a replacement marker', async () => {
  const marker = { accountId: 'account-a', productId: 'first', source: 'detail' };
  const outcomes = [selected, null];
  const h = setup(marker, async () => outcomes.shift());
  h.updateIdentity(undefined);
  h.recovery.abandon();
  await h.recovery.check();
  h.updateIdentity('account-a');
  await h.recovery.check();
  assert.deepEqual(h.arrivals, []);
  assert.deepEqual(h.discarded, [selected.input]);
  assert.deepEqual(h.counts(), { consumed: 0, cleared: 1, errors: 0 });
});

test('disposing recovery releases a buffered selection without consuming its marker', async () => {
  const marker = { accountId: 'account-a', productId: 'first', source: 'detail' };
  let completeRead;
  const h = setup(marker, () => new Promise(resolve => { completeRead = resolve; }), 'account-a');
  const firstCheck = h.recovery.check();
  await Promise.resolve();
  h.updateIdentity(undefined);
  completeRead(selected);
  await firstCheck;
  h.recovery.dispose();
  await h.recovery.check();
  assert.deepEqual(h.discarded, [selected.input]);
  assert.deepEqual(h.counts(), { consumed: 0, cleared: 0, errors: 0 });
});

test('older unscoped picker markers restore a preview marked for display only', async () => {
  const marker = parsePendingTryOnContext({ productId: 'first', source: 'detail' }, hasProduct);
  const h = setup(marker, undefined, 'account-a');
  await h.recovery.check();
  const tryOn = h.arrivals[0].stack.at(-1);
  assert.deepEqual(tryOn.recoveredPhoto, selected.input);
  assert.equal(tryOn.legacyRecoveredPhoto, true);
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
