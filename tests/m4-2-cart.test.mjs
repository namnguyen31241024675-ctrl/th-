import assert from 'node:assert/strict';
import test from 'node:test';
import { usePurchaseCatalog } from '../js/purchase-catalog.js';
import { CART_STORAGE_KEY, loadCart } from '../js/storage.js';

const data = new Map();
globalThis.localStorage = {
  getItem: key => data.get(key) ?? null,
  setItem: (key, value) => data.set(key, String(value)),
  removeItem: key => data.delete(key),
};

const { addSingle, addGiftSet, getCart, getCartSummary, removePurchasedLines } = await import('../js/cart.js');

test('giỏ tính theo biến thể và giữ các dòng được sửa sau khi bắt đầu đặt', () => {
  usePurchaseCatalog([{ id: 'KC-001', name: 'Móc khóa gấu len', variants: [
    { id: 'KC-001-DEFAULT', name: 'Mặc định', price: 45_000, stockQuantity: 2 },
    { id: 'KC-001-DO', name: 'Màu đỏ', price: 50_000, stockQuantity: 3 },
  ] }]);
  assert.equal(addSingle('KC-001', 1, 'KC-001-DEFAULT').ok, true);
  const gift = { giftSetId: 'GIFT-01', name: 'Quà thử', budget: 100_000, setQuantity: 1, items: [
    { productId: 'KC-001', variantId: 'KC-001-DEFAULT', quantity: 1 },
    { productId: 'KC-001', variantId: 'KC-001-DO', quantity: 2 },
  ] };
  assert.equal(addGiftSet(gift).ok, true);
  assert.equal(addGiftSet(gift).code, 'OUT_OF_STOCK');
  assert.equal(addSingle('KC-001', 1, 'KC-001-DO').ok, true);
  assert.equal(getCartSummary().totalAmount, 240_000);
  assert.deepEqual(loadCart(), getCart());

  const purchased = getCart().lines;
  const latest = loadCart();
  latest.lines[1].setQuantity = 2;
  localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(latest));
  assert.equal(removePurchasedLines(purchased).ok, true);
  assert.deepEqual(loadCart().lines, [latest.lines[1]]);
});
