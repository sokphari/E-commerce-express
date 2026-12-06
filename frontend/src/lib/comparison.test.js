import test from 'node:test';
import assert from 'node:assert/strict';
import { parseComparisonItems, serializeComparisonItems } from './comparison.js';

const productA = '00000000-0000-4000-8000-000000000001';
const productB = '00000000-0000-4000-8000-000000000002';
const productC = '00000000-0000-4000-8000-000000000003';
const productD = '00000000-0000-4000-8000-000000000004';
const productE = '00000000-0000-4000-8000-000000000005';
const variantA = '00000000-0000-4000-8000-000000000011';

test('comparison share values retain selected order and optional variants', () => {
  const items = [{ productId: productB }, { productId: productA, variantId: variantA }];
  const serialized = serializeComparisonItems(items);
  assert.equal(serialized, `${productB},${productA}.${variantA}`);
  assert.deepEqual(parseComparisonItems(serialized), [
    { productId: productB, variantId: null },
    { productId: productA, variantId: variantA },
  ]);
});

test('comparison URL parsing ignores invalid identifiers and caps restored selections at four', () => {
  const values = [productA, 'not-an-id', productB, `${productA}.${variantA}`, `${productB}.${productA}.extra`, productC, productD, productE];
  const items = parseComparisonItems(values.join(','));
  assert.equal(items.length, 4);
  assert.deepEqual(items.map((item) => item.productId), [productA, productB, productA, productC]);
});
