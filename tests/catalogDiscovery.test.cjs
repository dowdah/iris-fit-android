const assert = require('node:assert/strict');
const { test } = require('node:test');
const {
  EMPTY_DISCOVERY_FILTERS,
  filterCatalogProducts,
  formatCatalogDisplayPackSpec,
  formatCatalogDisplayPrice,
  getColorFamily,
  getDiscoveryOptions,
} = require('../src/catalog/catalogDiscovery.ts');

const product = (id, fields) => ({
  id, name: id, subtitle: '', description: '', lensId: id, categoryIds: [],
  priceCents: 8900, wearCycle: '日抛', packSpec: '2 片装', diameterMm: '14.2 mm',
  graphicDiameterMm: '13.2 mm', waterContent: '45%', baseCurveMm: '8.6 mm',
  toneLabel: '', swatchHex: '#7d8297', ringHex: '#67666f', ...fields,
});
const catalog = (...products) => ({
  schemaVersion: 1, revision: 'test', updatedAt: '2026-12-02',
  categories: [{ id: 'natural', label: '自然通勤' }], featuredProductIds: [], lenses: [], products,
});
const find = (catalogData, filters) => filterCatalogProducts(catalogData, {
  ...EMPTY_DISCOVERY_FILTERS, ...filters,
}).map(({ id }) => id);

test('catalog cards describe selectable packs without advertising the legacy pack', () => {
  const variant = { id: 'small', label: '小盒', packSpec: '5 片装', priceCents: 8900 };
  const multi = product('multi', { packSpec: '20 片装', variants: [variant] });
  assert.equal(formatCatalogDisplayPackSpec(product('single')), '2 片装');
  assert.equal(formatCatalogDisplayPackSpec(multi), '可选规格');
  assert.equal(formatCatalogDisplayPackSpec(multi, variant), '5 片装');
  assert.equal(formatCatalogDisplayPackSpec(multi, { ...variant, packSpec: undefined }), '20 片装');
});

test('search matches name, descriptions, category, and color across normalized terms', () => {
  const gray = product('gray', {
    name: '极光 Ｓｏｆｔ', description: '柔雾边缘，适合日常妆容',
    categoryIds: ['natural'], toneLabel: '灰调',
  });
  const other = product('other', { name: '琥珀棕', description: '柔雾边缘', toneLabel: '琥珀棕' });
  const data = catalog(gray, other);
  assert.deepEqual(find(data, { query: 'soft、柔雾 自然通勤 灰色' }), ['gray']);
  assert.deepEqual(find(data, { query: '　gray　' }), ['gray']);
  assert.deepEqual(find(data, { query: 'soft 月抛' }), []);
  assert.deepEqual(find(data, { query: '　' }), ['gray', 'other']);
});

test('color, wear cycle, payable price, diameter and search all apply to the same product', () => {
  const fields = {
    toneLabel: '深棕', description: '自然妆感', wearCycle: ' 月抛 ',
    priceCents: 10000, graphicDiameterMm: '１３.２０ ＭＭ',
  };
  const data = catalog(
    product('match', fields),
    product('color', { ...fields, toneLabel: '云灰' }),
    product('cycle', { ...fields, wearCycle: '日抛' }),
    product('price', { ...fields, priceCents: 9999 }),
    product('diameter', { ...fields, graphicDiameterMm: '13.3 mm' }),
    product('query', { ...fields, description: '浓妆混血' }),
  );
  assert.deepEqual(find(data, {
    color: 'brown', cycle: '月抛', price: '100-up', diameter: 13.2, query: '自然',
  }), ['match']);
});

test('price bands use purchasable variants and never bridge a gap in their prices', () => {
  const available = product('available', {
    priceCents: 9000,
    variants: [
      { id: 'trial', label: '试戴装', priceCents: 7999 },
      { id: 'combo', label: '组合装', priceCents: 10000 },
      { id: 'sold-out', label: '缺货装', priceCents: 9000, available: false },
    ],
  });
  const soldOut = product('sold-out', {
    priceCents: 7000,
    variants: [{ id: 'single', label: '单片装', priceCents: 7000, available: false }],
  });
  const legacy = product('legacy', { priceCents: 8000 });
  const data = catalog(available, soldOut, legacy);
  assert.deepEqual(find(data, { price: 'under-80' }), ['available']);
  assert.deepEqual(find(data, { price: '80-to-100' }), ['legacy']);
  assert.deepEqual(find(data, { price: '100-up' }), ['available']);
  assert.equal(formatCatalogDisplayPrice(available), '¥79.99–¥100.00');
  assert.equal(formatCatalogDisplayPrice(soldOut), '暂不可购');
  assert.equal(formatCatalogDisplayPrice(legacy), '¥80.00');
});

test('filter options come from the catalog and prefer labeled tones over the preview swatch', () => {
  const gray = product('gray', { toneLabel: '琉璃 ＧＲＡＹ', swatchHex: '#2674b3', graphicDiameterMm: '13.5 mm' });
  const blue = product('blue', { toneLabel: '琉璃', swatchHex: '#2674b3', graphicDiameterMm: '13.20 毫米' });
  const legacy = product('legacy', { toneLabel: '云灰', wearCycle: ' 日抛', graphicDiameterMm: '13.2' });
  const options = getDiscoveryOptions([gray, blue, legacy]);
  assert.equal(getColorFamily(gray), 'gray');
  assert.equal(getColorFamily(blue), 'blue');
  assert.deepEqual(options.colors.map(({ id }) => id), ['gray', 'blue']);
  assert.deepEqual(options.cycles, [{ id: '日抛', label: '日抛' }]);
  assert.deepEqual(options.prices.map(({ id }) => id), ['80-to-100']);
  assert.deepEqual(options.diameters.map(({ id }) => id), [13.2, 13.5]);
});
