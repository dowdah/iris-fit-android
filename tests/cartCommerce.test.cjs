const assert = require('node:assert/strict');
const { test } = require('node:test');

const {
  EMPTY_COMMERCE_SNAPSHOT,
  cancelOrder,
  changeDefaultDeliveryAddress,
  parseCommerceSnapshot,
  prepareAddressSave,
  prepareSimulatedCheckout,
  prepareSimulatedReorder,
  removeDeliveryAddress,
  toggleFavoriteProduct,
} = require('../src/cart/cartCommerce.ts');
const {
  cartItemKey,
  getCartQuantity,
  parsePersistedCart,
  removeCartItem,
  serializeCart,
  setCartItemQuantity,
  summarizeCart,
  tryAddCartItem,
} = require('../src/cart/cartLogic.ts');
const { createCommercePersistence, getCommerceStorageFiles } = require('../src/cart/cartPersistence.ts');
const { createCheckoutQuote, normalizeNewProfileName, validateDeliveryAddress } = require('../src/orders/orderLogic.ts');

const address = { id: 'original', recipient: '林小雨', phone: '+8613800138000', detail: '彩虹街 1 号' };
const secondAddress = { recipient: '时安', phone: '5555-1234', detail: '海滨道路 2 号' };
const cart = {
  items: [
    { productId: 'gray', quantity: 2 },
    { productId: 'retired', quantity: 3 },
  ],
  profileName: '小雨',
  orders: [],
  addresses: [address],
  defaultAddressId: address.id,
  favoriteProductIds: [],
};
const products = { gray: { id: 'gray', name: '雾感灰', priceCents: 9900, packSpec: '1 盒' } };
const initialSummary = summarizeCart(cart.items, products);
const reviewedQuote = createCheckoutQuote(initialSummary);
const createdAt = 1796200000000;

function prepareOrder(snapshot = cart, addressId = address.id, accountName) {
  const result = prepareSimulatedCheckout(snapshot, initialSummary, reviewedQuote, createdAt, addressId, accountName);
  assert.equal(result.status, 'prepared');
  return result;
}

test('checkout snapshots the reviewed product and price and leaves retired products in the cart', () => {
  const result = prepareOrder();
  assert.deepEqual(result.snapshot.items, [{ productId: 'retired', quantity: 3 }]);
  assert.equal(result.order.createdAt, createdAt);
  assert.equal(result.order.profileName, '小雨');
  assert.deepEqual(result.order.deliveryAddress, address);
  assert.notEqual(result.order.deliveryAddress, address);
  assert.deepEqual(result.order.lines, [{
    productId: 'gray',
    productName: '雾感灰',
    packSpec: '1 盒',
    quantity: 2,
    unitPriceCents: 9900,
    subtotalCents: 19800,
  }]);
  assert.equal(result.order.totalCents, 19800);
  assert.deepEqual(result.snapshot.orders, [result.order]);
  assert.equal(cart.orders.length, 0);
  assert.equal(cart.items.length, 2);
});

test('checkout requires a new review after a price change and refuses an all-retired cart', () => {
  const changedSummary = summarizeCart(cart.items, {
    gray: { ...products.gray, priceCents: 10900 },
  });
  assert.deepEqual(prepareSimulatedCheckout(cart, changedSummary, reviewedQuote, createdAt, address.id), {
    status: 'changed',
    quote: createCheckoutQuote(changedSummary),
    excludedCount: 1,
  });
  assert.deepEqual(prepareSimulatedCheckout(cart, summarizeCart(cart.items, {}), reviewedQuote, createdAt, address.id), {
    status: 'empty',
  });
});

test('changing only the packaging of an ordinary product requires checkout review again', () => {
  const changedSummary = summarizeCart(cart.items, { gray: { ...products.gray, packSpec: '2 盒' } });
  const result = prepareSimulatedCheckout(cart, changedSummary, reviewedQuote, createdAt, address.id);
  assert.equal(result.status, 'changed');
  assert.equal(result.quote.totalCents, reviewedQuote.totalCents);
  assert.equal(result.quote.lines[0].packSpec, '2 盒');
  assert.equal(cart.orders.length, 0);
  const placed = prepareSimulatedCheckout(cart, changedSummary, result.quote, createdAt, address.id);
  assert.equal(placed.status, 'prepared');
  assert.equal(placed.order.lines[0].packSpec, '2 盒');
});

test('legacy v1 cart opens without losing items and survives a completed checkout and restart', async () => {
  const slots = [null, null];
  const storage = {
    readSlot: async slot => slots[slot],
    readLegacyCart: async () => serializeCart(cart.items),
    writeSlot: async (slot, snapshot) => { slots[slot] = snapshot; },
  };
  const persistence = createCommercePersistence(storage);
  const legacy = await persistence.load();
  assert.deepEqual(legacy, { ...EMPTY_COMMERCE_SNAPSHOT, items: cart.items });
  assert.deepEqual(prepareSimulatedCheckout(legacy, initialSummary, reviewedQuote, createdAt, 'missing'), {
    status: 'address-required',
  });
  const savedAddress = prepareAddressSave(legacy, secondAddress, createdAt);
  const prepared = prepareOrder(savedAddress.snapshot, savedAddress.address.id);
  await persistence.commit(prepared.snapshot);
  const loaded = await createCommercePersistence(storage).load();
  assert.deepEqual(loaded, prepared.snapshot);
  assert.equal(loaded.orders[0].profileName, '');
  assert.equal(loaded.orders[0].lines[0].packSpec, '1 盒');
});

test('an interrupted checkout write leaves the previous durable cart intact and can be retried', async () => {
  const slots = [null, null];
  let fail = false;
  const storage = {
    readSlot: async slot => slots[slot],
    readLegacyCart: async () => null,
    writeSlot: async (slot, snapshot) => {
      if (fail) {
        slots[slot] = snapshot.slice(0, 50);
        throw new Error('write interrupted');
      }
      slots[slot] = snapshot;
    },
  };
  const persistence = createCommercePersistence(storage);
  await persistence.load();
  await persistence.commit(cart);
  const prepared = prepareOrder();
  fail = true;
  await assert.rejects(persistence.commit(prepared.snapshot), /interrupted/);
  assert.deepEqual(await createCommercePersistence(storage).load(), cart);
  fail = false;
  await persistence.commit(prepared.snapshot);
  assert.deepEqual(await createCommercePersistence(storage).load(), prepared.snapshot);
});

test('checkout waits for in-flight and coalesced cart edits before saving its combined snapshot', async () => {
  let completeFirstWrite;
  const firstWrite = new Promise(resolve => { completeFirstWrite = resolve; });
  const writes = [];
  const persistence = createCommercePersistence({
    readSlot: async () => null,
    readLegacyCart: async () => null,
    writeSlot: async (slot, contents) => {
      const snapshot = parseCommerceSnapshot(contents);
      assert.ok(snapshot);
      writes.push({ slot, revision: snapshot.revision, quantity: snapshot.items[0]?.quantity });
      if (writes.length === 1) await firstWrite;
    },
  });
  const withQuantity = quantity => ({ ...cart, items: [{ productId: 'gray', quantity }] });
  await persistence.load();
  persistence.enqueueCartUpdate(withQuantity(1));
  persistence.enqueueCartUpdate(withQuantity(2));
  persistence.enqueueCartUpdate(withQuantity(3));
  const checkout = persistence.commit({ ...cart, items: [] });
  assert.equal(writes.length, 1);
  completeFirstWrite();
  await checkout;
  assert.deepEqual(writes, [
    { slot: 1, revision: 1, quantity: 1 },
    { slot: 0, revision: 2, quantity: 3 },
    { slot: 1, revision: 3, quantity: undefined },
  ]);
});

test('a remounted provider reads after the account storage completes queued and durable writes', async () => {
  let releaseWrite;
  const firstWrite = new Promise(resolve => { releaseWrite = resolve; });
  let readCount = 0;
  let writeCount = 0;
  const slots = [null, null];
  const persistence = createCommercePersistence({
    readSlot: async slot => {
      readCount++;
      return slots[slot];
    },
    readLegacyCart: async () => null,
    writeSlot: async (slot, contents) => {
      if (++writeCount === 1) await firstWrite;
      slots[slot] = contents;
    },
  });
  await persistence.load();
  assert.equal(readCount, 2);
  persistence.enqueueCartUpdate(cart);
  const prepared = prepareOrder();
  const checkout = persistence.commit(prepared.snapshot);
  const afterRemount = persistence.load();
  assert.equal(readCount, 2);
  releaseWrite();
  await checkout;
  assert.deepEqual(await afterRemount, prepared.snapshot);
});

test('persisted commerce rejects invalid order prices and timestamps instead of rewriting history', () => {
  const { snapshot, order } = prepareOrder();
  const serialize = orders => JSON.stringify({ ...snapshot, version: 2, revision: 1, orders });
  assert.ok(parseCommerceSnapshot(serialize([order])));
  assert.equal(parseCommerceSnapshot(serialize([{ ...order, totalCents: 1 }])), null);
  assert.equal(parseCommerceSnapshot(serialize([{ ...order, createdAt: 9e15 }])), null);
  assert.equal(parseCommerceSnapshot(serialize([{ ...order, cancelledAt: createdAt - 1 }])), null);
  assert.equal(parseCommerceSnapshot(serialize([{ ...order, lines: [{ ...order.lines[0], packSpec: ' ' }] }])), null);
});

test('v1 commerce history loads without addresses and is preserved when the current address book is saved', async () => {
  const { deliveryAddress, lines, ...currentOrder } = prepareOrder().order;
  const [{ packSpec, ...legacyLine }] = lines;
  const previousOrder = { ...currentOrder, lines: [legacyLine] };
  const oldRecord = { version: 1, revision: 1, items: cart.items, profileName: '小雨', orders: [previousOrder] };
  const slots = [null, JSON.stringify(oldRecord)];
  const storage = {
    readSlot: async slot => slots[slot],
    readLegacyCart: async () => { throw new Error('v1 snapshot should take precedence over legacy'); },
    writeSlot: async (slot, contents) => { slots[slot] = contents; },
  };
  const persistence = createCommercePersistence(storage);
  const restored = await persistence.load();
  assert.deepEqual(restored.orders, [previousOrder]);
  assert.deepEqual(restored.addresses, []);
  const prepared = prepareAddressSave(restored, secondAddress, createdAt);
  await persistence.commit(prepared.snapshot);
  assert.equal(JSON.parse(slots[0]).version, 3);
  assert.deepEqual(await createCommercePersistence(storage).load(), prepared.snapshot);
});

test('address validation, editing and defaults do not change prior order delivery information', () => {
  const placed = prepareOrder().snapshot;
  assert.ok(validateDeliveryAddress({ ...secondAddress, phone: '5555-ABC' }).phone);
  assert.ok(validateDeliveryAddress({ ...secondAddress, recipient: ' ' }).recipient);
  assert.ok(validateDeliveryAddress({ ...secondAddress, recipient: '\u200b' }).recipient);
  assert.ok(validateDeliveryAddress({ ...secondAddress, detail: '\u200b' }).detail);
  assert.ok(validateDeliveryAddress({ ...secondAddress, detail: '甲'.repeat(161) }).detail);
  assert.equal(prepareAddressSave(placed, { ...secondAddress, id: 'missing' }, createdAt), null);
  const added = prepareAddressSave(placed, { ...secondAddress, phone: ' +852 (5555) 1234 ', detail: '  海滨道路 2 号  ' }, createdAt);
  assert.equal(added.address.phone, '+85255551234');
  assert.equal(added.address.detail, secondAddress.detail);
  assert.equal(added.snapshot.defaultAddressId, address.id);
  const selected = changeDefaultDeliveryAddress(added.snapshot, added.address.id);
  assert.equal(selected.defaultAddressId, added.address.id);
  const edited = prepareAddressSave(selected, { ...address, detail: '彩虹街 3 号' }, createdAt);
  assert.equal(edited.address.id, address.id);
  assert.deepEqual(edited.snapshot.orders[0].deliveryAddress, address);
  const removed = removeDeliveryAddress(edited.snapshot, added.address.id);
  assert.equal(removed.defaultAddressId, address.id);
  assert.equal(removeDeliveryAddress(removed, address.id).defaultAddressId, null);
});

test('new nicknames require visible single-line text while legacy nicknames remain readable', () => {
  assert.equal(normalizeNewProfileName('\u200b'), null);
  assert.equal(normalizeNewProfileName('小\u2028雨'), null);
  assert.equal(normalizeNewProfileName(' '), '');
  assert.equal(normalizeNewProfileName('  👩\u200d💻  '), '👩\u200d💻');
  const legacy = parseCommerceSnapshot(JSON.stringify({ ...cart, profileName: '\u200b', version: 1, revision: 1 }));
  assert.equal(legacy?.profileName, '\u200b');
});

test('signed-in checkout snapshots the username only when the local nickname is empty', () => {
  const signedIn = prepareOrder({ ...cart, profileName: '' }, address.id, 'rain_01');
  assert.equal(signedIn.order.profileName, 'rain_01');
  assert.equal(signedIn.snapshot.profileName, '');
  assert.equal(prepareOrder(cart, address.id, 'rain_01').order.profileName, '小雨');
});

test('cancelling a legacy order preserves the cart and the historical receipt', () => {
  const { deliveryAddress, ...legacyOrder } = prepareOrder().order;
  const history = { ...cart, orders: [legacyOrder] };
  const cancelled = cancelOrder(history, legacyOrder.id, createdAt + 1);
  assert.equal(cancelled.items, history.items);
  assert.deepEqual(cancelled.orders[0], { ...legacyOrder, cancelledAt: createdAt + 1 });
  assert.equal(cancelOrder(cancelled, legacyOrder.id, createdAt + 2), cancelled);
  assert.equal(cancelOrder(cancelled, 'missing', createdAt + 2), null);
});

test('reorder adds eligible quantities at the current price and reports retirement and quantity limits', () => {
  const fullCatalog = {
    ...products,
    retired: { id: 'retired', name: '已下架款', priceCents: 7900 },
  };
  const previouslyReviewed = summarizeCart(cart.items, fullCatalog);
  const placed = prepareSimulatedCheckout(cart, previouslyReviewed, createCheckoutQuote(previouslyReviewed), createdAt, address.id);
  assert.equal(placed.status, 'prepared');
  const history = { ...placed.snapshot, items: [{ productId: 'gray', quantity: 98 }] };
  const currentCatalog = { gray: { ...products.gray, priceCents: 10900 } };
  const reordered = prepareSimulatedReorder(history, placed.order.id, currentCatalog);
  assert.equal(reordered.status, 'prepared');
  assert.equal(reordered.addedQuantity, 1);
  assert.equal(reordered.skippedQuantity, 4);
  assert.deepEqual(history.items, [{ productId: 'gray', quantity: 98 }]);
  assert.deepEqual(reordered.snapshot.items, [{ productId: 'gray', quantity: 99 }]);
  assert.equal(summarizeCart(reordered.snapshot.items, currentCatalog).totalCents, 99 * 10900);
  assert.equal(reordered.snapshot.orders, history.orders);
  assert.deepEqual(prepareSimulatedReorder(reordered.snapshot, placed.order.id, currentCatalog), {
    status: 'empty', skippedQuantity: 5,
  });
});

test('account snapshots start empty and the guest alone sees its legacy cart', async () => {
  const guestFiles = getCommerceStorageFiles();
  const accountFiles = getCommerceStorageFiles('account/1');
  const anotherFiles = getCommerceStorageFiles('account_002f1');
  assert.equal(accountFiles.legacy, null);
  assert.notEqual(accountFiles.slots[0], anotherFiles.slots[0]);
  assert.doesNotMatch(accountFiles.slots[0], /[/\\]/);
  const disk = new Map([[guestFiles.legacy, serializeCart(cart.items)]]);
  const open = files => createCommercePersistence({
    readSlot: async slot => disk.get(files.slots[slot]) ?? null,
    readLegacyCart: async () => disk.get(files.legacy) ?? null,
    writeSlot: async (slot, contents) => { disk.set(files.slots[slot], contents); },
  });
  const account = open(accountFiles);
  assert.deepEqual(await account.load(), EMPTY_COMMERCE_SNAPSHOT);
  const accountSnapshot = prepareOrder().snapshot;
  await account.commit(accountSnapshot);
  assert.deepEqual(await open(anotherFiles).load(), EMPTY_COMMERCE_SNAPSHOT);
  assert.deepEqual(await open(guestFiles).load(), { ...EMPTY_COMMERCE_SNAPSHOT, items: cart.items });
  assert.deepEqual(await open(accountFiles).load(), accountSnapshot);
});

const standard = { id: 'standard', label: '标准', packSpec: '2 片/盒', priceCents: 12900 };
const valuePack = { id: 'value-pack', label: '组合装', priceCents: 21900 };
const unavailable = { id: 'unavailable', label: '停售', priceCents: 1000, available: false };
const withVariants = variants => ({ gray: { ...products.gray, variants } });
const variantCatalog = withVariants([standard, valuePack, unavailable]);

test('a product with options requires a live choice and maintains independent cart quantities', () => {
  const legacyBase = [{ productId: 'gray', quantity: 2 }];
  assert.equal(tryAddCartItem(legacyBase, 'gray', variantCatalog).status, 'unavailable');
  assert.equal(tryAddCartItem(legacyBase, 'gray', variantCatalog, unavailable.id).status, 'unavailable');
  assert.equal(tryAddCartItem(legacyBase, 'gray', variantCatalog, 'unknown').status, 'unavailable');
  assert.equal(tryAddCartItem(legacyBase, 'gray', variantCatalog, undefined, true).items[0].quantity, 3);
  assert.equal(tryAddCartItem([], 'gray', variantCatalog, undefined, true).status, 'unavailable');
  const withStandard = tryAddCartItem(legacyBase, 'gray', variantCatalog, standard.id).items;
  const atLimit = setCartItemQuantity(withStandard, 'gray', 99, variantCatalog, standard.id);
  assert.equal(tryAddCartItem(atLimit, 'gray', variantCatalog, standard.id).status, 'limit');
  const added = tryAddCartItem(atLimit, 'gray', variantCatalog, valuePack.id);
  assert.equal(added.status, 'added');
  assert.equal(getCartQuantity(added.items, 'gray'), 2);
  assert.equal(getCartQuantity(added.items, 'gray', standard.id), 99);
  assert.equal(getCartQuantity(added.items, 'gray', valuePack.id), 1);
  assert.notEqual(cartItemKey('gray', standard.id), cartItemKey('gray', valuePack.id));
  assert.deepEqual(parsePersistedCart(serializeCart(added.items)), added.items);

  const summary = summarizeCart(added.items, variantCatalog);
  assert.deepEqual(summary.lines.map(line => line.unitPriceCents), [9900, 12900, 21900]);
  assert.equal(summary.totalCents, 2 * 9900 + 99 * 12900 + 21900);
  assert.deepEqual(removeCartItem(added.items, 'gray', standard.id), [legacyBase[0], added.items[2]]);
});

test('checkout snapshots variants and removes only the purchased selections', () => {
  const items = [
    { productId: 'gray', variantId: standard.id, quantity: 2 },
    { productId: 'gray', variantId: valuePack.id, quantity: 3 },
    { productId: 'gray', variantId: unavailable.id, quantity: 7 },
    { productId: 'gray', variantId: 'removed-option', quantity: 2 },
  ];
  const snapshot = { ...cart, items, favoriteProductIds: ['gray'] };
  const summary = summarizeCart(items, variantCatalog);
  assert.deepEqual(summary.unavailableItems, items.slice(2));
  assert.deepEqual(removeCartItem(items, 'gray', unavailable.id), [items[0], items[1], items[3]]);
  const quote = createCheckoutQuote(summary);
  assert.deepEqual(quote.lines.map(line => [line.variantId, line.variantLabel, line.packSpec, line.unitPriceCents]), [
    [standard.id, '标准', '2 片/盒', standard.priceCents],
    [valuePack.id, '组合装', '1 盒', valuePack.priceCents],
  ]);

  const packChanged = summarizeCart(items, withVariants([{ ...standard, packSpec: '4 片/盒' }, valuePack]));
  assert.equal(prepareSimulatedCheckout(snapshot, packChanged, quote, createdAt, address.id).status, 'changed');
  const placed = prepareSimulatedCheckout(snapshot, summary, quote, createdAt, address.id);
  assert.equal(placed.status, 'prepared');
  assert.equal(placed.order.totalCents, 2 * standard.priceCents + 3 * valuePack.priceCents);
  assert.deepEqual(placed.snapshot.items, items.slice(2));
  assert.deepEqual(placed.snapshot.favoriteProductIds, ['gray']);
  assert.deepEqual(parseCommerceSnapshot(JSON.stringify({ version: 3, revision: 1, ...placed.snapshot }))?.orders, [placed.order]);
  const [{ packSpec, ...firstLine }, ...otherLines] = placed.order.lines;
  const oldOrder = { ...placed.order, lines: [{ ...firstLine, variantLabel: `标准 · ${packSpec}` }, ...otherLines] };
  const oldSnapshot = { ...placed.snapshot, orders: [oldOrder] };
  assert.deepEqual(parseCommerceSnapshot(JSON.stringify({ version: 3, revision: 1, ...oldSnapshot }))?.orders, [oldOrder]);
  const cancelled = cancelOrder(placed.snapshot, placed.order.id, createdAt + 1);
  assert.deepEqual(cancelled.orders[0].lines, placed.order.lines);

  const current = withVariants([{ ...standard, priceCents: 15900 }, { ...valuePack, available: false }]);
  const fromHistory = { ...placed.snapshot, items: [{ ...items[0], quantity: 98 }, ...items.slice(2)] };
  const reordered = prepareSimulatedReorder(fromHistory, placed.order.id, current);
  assert.equal(reordered.status, 'prepared');
  assert.equal(reordered.addedQuantity, 1);
  assert.equal(reordered.skippedQuantity, 4);
  assert.equal(summarizeCart(reordered.snapshot.items, current).totalCents, 99 * 15900);
  assert.deepEqual(reordered.snapshot.orders[0].lines, placed.order.lines);
});

test('favorites survive a version upgrade and stay isolated in the account that saved them', async () => {
  const files = getCommerceStorageFiles('lens-favorites');
  const { favoriteProductIds: _favorites, ...v2 } = cart;
  const disk = new Map([[files.slots[1], JSON.stringify({ version: 2, revision: 1, ...v2 })]]);
  const open = namespace => createCommercePersistence({
    readSlot: async slot => disk.get(namespace.slots[slot]) ?? null,
    readLegacyCart: async () => null,
    writeSlot: async (slot, data) => { disk.set(namespace.slots[slot], data); },
  });
  const persistence = open(files);
  const current = await persistence.load();
  assert.deepEqual(current, cart);
  assert.equal(toggleFavoriteProduct(current, 'retired', products), null);
  const next = toggleFavoriteProduct(current, 'gray', products);
  assert.deepEqual(next.favoriteProductIds, ['gray']);
  await persistence.commit(next);
  assert.deepEqual(await open(files).load(), next);
  assert.deepEqual(await open(getCommerceStorageFiles()).load(), EMPTY_COMMERCE_SNAPSHOT);
  assert.deepEqual(await open(getCommerceStorageFiles('another')).load(), EMPTY_COMMERCE_SNAPSHOT);
  await persistence.commit(toggleFavoriteProduct(next, 'gray', {}));
  assert.deepEqual(await open(files).load(), cart);
});
