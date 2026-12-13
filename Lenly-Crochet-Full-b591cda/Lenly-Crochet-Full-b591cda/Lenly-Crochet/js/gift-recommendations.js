import { isGiftPackaging } from './gift-packaging.js';
import { saleAmount } from './promotion-price.js';

export const customGiftSetId = 'GIFT-TU-CHON';
export const customGiftName = 'Bộ quà tự chọn';
export const maxSuggestedProducts = 27;
const suggestionLimit = 3;
const craftingCategories = new Set(['len-soi', 'phu-lieu', 'dung-cu']);

export function isGiftProduct(product) {
  return Boolean(product?.category) && !craftingCategories.has(product.category) && !isGiftPackaging(product);
}

export function recommendGiftSets({ minimum, maximum, count }, variants, previous = []) {
  if (![minimum, maximum, count].every(value => Number.isSafeInteger(value) && value > 0)
    || minimum > maximum || count > maxSuggestedProducts) return [];

  const byProduct = new Map();
  for (const product of variants) {
    if (!isGiftProduct(product) || !Number.isSafeInteger(product.stockDemo) || product.stockDemo < 1
      || !Number.isSafeInteger(product.price)) continue;
    const price = saleAmount(product.price, product.promotionPercent);
    if (price > maximum) continue;
    if (!byProduct.has(product.id)) byProduct.set(product.id, []);
    byProduct.get(product.id).push({ product, price });
  }
  const groups = [...byProduct.values()];
  if (groups.length < count) return [];
  for (let index = groups.length - 1; index > 0; index--) {
    const swap = Math.floor(Math.random() * (index + 1));
    [groups[index], groups[swap]] = [groups[swap], groups[index]];
  }

  // Mỗi hàng cho biết tổng rẻ nhất và đắt nhất có thể chọn từ phần danh mục còn lại.
  const bounds = Array.from({ length: groups.length + 1 }, () => [[0, 0]]);
  for (let index = groups.length - 1; index >= 0; index--) {
    const prices = groups[index].map(option => option.price);
    const lowest = Math.min(...prices);
    const highest = Math.max(...prices);
    for (let remaining = 1; remaining <= Math.min(count, groups.length - index); remaining++) {
      const [skipLow, skipHigh] = bounds[index + 1][remaining] ?? [Infinity,-Infinity];
      const [takeLow, takeHigh] = bounds[index + 1][remaining - 1];
      bounds[index].push([Math.min(skipLow, lowest + takeLow), Math.max(skipHigh, highest + takeHigh)]);
    }
  }

  const oldKeys = new Set(previous.map(gift => gift.key));
  const seen = new Set();
  const fresh = [];
  const repeated = [];
  const chosen = [];
  function collect(index, remaining, total) {
    const range = bounds[index][remaining];
    if (!range || total + range[0] > maximum || total + range[1] < minimum) return;
    if (!remaining) {
      const key = chosen.map(product => product.id).sort().join('|');
      if (seen.has(key)) return;
      seen.add(key);
      const target = oldKeys.has(key) ? repeated : fresh;
      if (target.length < suggestionLimit) target.push({
        key, unitTotal: total,
        items: chosen.map(product => ({ productId: product.id, variantId: product.variantId, quantity: 1, product })),
      });
      return;
    }
    for (const {product,price} of groups[index]) {
      chosen.push(product);
      collect(index + 1, remaining - 1, total + price);
      chosen.pop();
      if (fresh.length === suggestionLimit) return;
    }
    collect(index + 1, remaining, total);
  }
  collect(0, count, 0);
  return [...fresh,...repeated].slice(0,suggestionLimit);
}
