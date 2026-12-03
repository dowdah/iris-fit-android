const assert = require('node:assert/strict');
const { test } = require('node:test');
const {
  getComparisonProductIds, getComparisonTextureError, getRenderedComparisonProduct, getWipeSecondaryId,
  toggleComparisonProduct,
} = require('../src/tryOn/photoComparison.ts');

test('the comparison includes its original product and at most two distinct current choices', () => {
  const available = new Set(['a', 'b', 'c', 'd']);
  const ids = getComparisonProductIds('a', ['removed', 'b', 'a', 'b', 'c', 'd'], id => available.has(id));
  assert.deepEqual(ids, ['a', 'b', 'c']);
  assert.equal(toggleComparisonProduct(ids, 'a'), ids);
  assert.equal(toggleComparisonProduct(ids, 'd'), ids);
  assert.deepEqual(toggleComparisonProduct(toggleComparisonProduct(ids, 'b'), 'd'), ['a', 'c', 'd']);
  available.delete('b');
  assert.deepEqual(getComparisonProductIds('a', ids, id => available.has(id)), ['a', 'c']);
});

test('wipe always resolves a distinct current B after a layout or primary change', () => {
  assert.equal(getWipeSecondaryId(['a', 'b', 'c'], 'a', 'a'), 'b');
  assert.equal(getWipeSecondaryId(['a', 'b', 'c'], 'b', 'b'), 'a');
  assert.equal(getWipeSecondaryId(['a', 'b', 'c'], 'a', 'c'), 'c');
  assert.equal(getWipeSecondaryId(['a', 'b'], 'a', 'removed'), 'b');
  assert.equal(getWipeSecondaryId(['a'], 'a', null), undefined);
});

test('tile texture failures and idle textures can be retried instead of remaining pending', () => {
  assert.ok(getComparisonTextureError('error'));
  assert.ok(getComparisonTextureError('idle'));
  assert.ok(getComparisonTextureError(undefined));
  assert.equal(getComparisonTextureError('downloading'), undefined);
  assert.equal(getComparisonTextureError('ready'), undefined);
});

test('only a current product with the rendered texture can identify a comparison preview', () => {
  const a = { id: 'a', lensId: 'shared' };
  const b = { id: 'b', lensId: 'shared' };
  const copy = { productId: 'b', uri: 'texture', cacheKey: 'original' };
  const currentLens = { id: 'shared', sha256: 'original' };
  assert.equal(getRenderedComparisonProduct(copy, { a, b }, { shared: currentLens }), b);
  assert.equal(getRenderedComparisonProduct(copy, { a }, { shared: currentLens }), undefined);
  assert.equal(getRenderedComparisonProduct(copy, { a, b }, {
    shared: { ...currentLens, sha256: 'updated' },
  }), undefined);
});
