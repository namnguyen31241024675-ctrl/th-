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

import { rankedGifts } from '../js/gift-recommendations.js';

test('giữ trần nghiêm ngặt kể cả khi chọn gói đắt nhất, mặc định không thu phí', () => {
  const groups=[[product('box',15000),product('cream',22000)],[product('bow',5000)],[product('card',7000)]];
  const items=[product('A',157500),product('B',148500),product('C',134100)];
  const criteria={minimum:10000,maximum:500000,count:3};
  const [best]=rankedGifts(criteria,items,groups);
  assert.equal(best.reserve,34000);
  assert.equal(best.unitTotal,463500);
  assert.ok(best.items.every(i=>['A','B','C'].includes(i.productId)));
  assert.ok(rankedGifts({...criteria,maximum:497500},items,groups).every(g=>g.unitTotal<463500));
});
test('gợi ý tính đủ tồn kho, khuyến mãi và phí dự trù theo số bộ',()=>{
  const result=rankedGifts({minimum:10000,maximum:200000,count:1,sets:2},
    [product('A',100000,{promotionPercent:10}),product('B',99000,{stockDemo:1})],[[product('box',5000)]]);
  assert.equal(result.length,1);
  assert.equal(result[0].unitTotal,90000);
});

test('không gợi ý bộ chạm trần kể cả khi khách chưa chọn gói', () => {
  const variants = [product('A', 100000)];
  const groups = [[product('box', 22000)], [product('bow', 5000)], [product('card', 7000)]];
  const criteria = { minimum: 100000, maximum: 134000, count: 1 };
  assert.deepEqual(rankedGifts(criteria, variants, groups), []);
  const [gift] = rankedGifts({...criteria, maximum: 134001}, variants, groups);
  assert.equal(gift.unitTotal, 100000);
  assert.equal(gift.reserve, 34000);
  assert.equal(gift.items.length, 1);
});

test('không ghép quá tồn kho khi dùng nhiều món giống nhau', () => {
  const criteria = { minimum: 1, maximum: 500000, count: 3, sets: 2 };
  assert.deepEqual(rankedGifts(criteria, [product('A', 50000, {stockDemo:5})], []), []);
  const [gift] = rankedGifts(criteria, [product('A', 50000, {stockDemo:6})], []);
  assert.equal(gift.items[0].quantity, 3);
});
