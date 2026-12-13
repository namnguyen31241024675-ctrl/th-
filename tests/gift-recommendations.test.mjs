import assert from 'node:assert/strict';
import test from 'node:test';
import { recommendGiftSets } from '../js/gift-recommendations.js';

const product = (id, price, options = {}) => ({
  id, variantId: id + '-DEFAULT', category: 'thu-len', stockDemo: 2, price, ...options,
});

test('gợi ý ba bộ trong khoảng, đủ món và ưu tiên khác lượt trước', () => {
  const criteria = { minimum: 250_000, maximum: 300_000, count: 3 };
  const variants = ['A','B','C','D','E','F'].map(id => product(id,90_000));
  variants.push(product('HET',90_000,{stockDemo:0}), product('LEN',90_000,{category:'len-soi'}),
    product('HOP',90_000,{category:'goi-qua-hop'}));
  const first = recommendGiftSets(criteria,variants);
  const next = recommendGiftSets(criteria,variants,first);
  for (const batch of [first,next]) {
    assert.equal(batch.length,3);
    assert.equal(new Set(batch.map(gift=>gift.key)).size,3);
    for (const gift of batch) {
      assert.equal(gift.unitTotal,270_000);
      assert.equal(new Set(gift.items.map(item=>item.productId)).size,3);
      assert.ok(gift.items.every(item=>/^[A-F]$/.test(item.productId)&&item.quantity===1));
    }
  }
  assert.ok(next.every(gift=>!first.some(other=>other.key===gift.key)));
});

test('chọn biến thể theo giá sau giảm và hỗ trợ hai đầu khoảng bằng nhau', () => {
  const variants = [product('A',40_000), product('A',100_000,{variantId:'A-LON',promotionPercent:20}),
    product('B',40_000)];
  const criteria = { minimum:120_000,maximum:120_000,count:2 };
  const [gift] = recommendGiftSets(criteria,variants);
  assert.equal(gift.unitTotal,120_000);
  assert.ok(gift.items.some(item=>item.variantId==='A-LON'));
  assert.deepEqual(recommendGiftSets({...criteria,count:3},variants),[]);
  assert.deepEqual(recommendGiftSets({...criteria,minimum:130_000},variants),[]);
});
