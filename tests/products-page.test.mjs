import test from 'node:test';
import assert from 'node:assert/strict';

// DOM tối thiểu cho kiểm tra cách nối sự kiện; không thay kiểm tra giao diện.
class Element {
  constructor(tag = 'div') {
    this.tagName = tag; this.dataset = {}; this.children = []; this.listeners = {};
    this.value = ''; this.disabled = false; this.textContent = ''; this.attributes = {};
  }
  append(...items) {
    for (const item of items) {
      if (typeof item !== 'string') item.parent = this;
      this.children.push(item);
    }
  }
  add(option) {
    if (this.children.length === 0) this.value = option.value;
    this.append(option);
  }
  replaceChildren(...items) {
    this.children = [];
    for (const item of items) this.append(...(item.tagName === 'fragment' ? item.children : [item]));
  }
  setAttribute(name, value) { this.attributes[name] = value; }
  removeAttribute(name) { delete this.attributes[name]; }
  querySelectorAll(selector) {
    return this.children.filter(child => child.tagName === selector);
  }
  querySelector(selector) {
    return this.children.find(child => child.selector === selector) ?? null;
  }
  addEventListener(name, fn) { (this.listeners[name] ??= []).push(fn); }
  dispatchEvent(event) { for (const fn of this.listeners[event.type] ?? []) fn(event); return true; }
  closest(selector) {
    if (selector === 'fieldset') return fieldset;
    if (selector === '[data-add-product]' && this.dataset.addProduct) return this;
    return this.parent?.closest(selector) ?? null;
  }
  contains(element) { return element === this || this.children.some(child => child.contains?.(element)); }
}
const fieldset = new Element('fieldset');
const nodes = new Map();
for (const selector of ['[data-products-list]', '[data-product-search]', '[data-category-filter]',
  '[data-sort-select]', '[data-site-search-button]', '[data-reset-products]',
  '[data-cart-feedback]', '[data-products-count]', '[data-cart-count]', '#site-search',
  '[data-products-status]', '[data-retry-products]', '[data-product-groups]', '[data-catalog-views]',
  '[data-product-category-field]']) nodes.set(selector, new Element());
for (const selector of ['[data-catalog-finished]', '[data-catalog-materials]']) {
  const link = new Element('a');
  link.selector = selector;
  nodes.get('[data-catalog-views]').append(link);
}
globalThis.document = {
  querySelector: key => nodes.get(key) ?? null,
  querySelectorAll: key => nodes.has(key) ? [nodes.get(key)] : [],
  getElementById: id => nodes.get('#' + id) ?? null,
  createElement: tag => new Element(tag), createDocumentFragment: () => new Element('fragment')
};
globalThis.location = { hash: '', hostname: 'example.github.io', search: '' };
globalThis.Option = class {
  constructor(text, value) { this.textContent = text; this.value = value; }
};
const memory = new Map();
let rejectSave = false;
globalThis.localStorage = {
  getItem: key => memory.get(key) ?? null,
  setItem(key, value) { if (rejectSave) throw new Error('blocked'); memory.set(key, String(value)); },
  removeItem: key => memory.delete(key)
};
const { initProductsPage } = await import('../js/products-page.js');
const { getCartSummary } = await import('../js/cart.js');
const list = nodes.get('[data-products-list]');
const query = nodes.get('[data-product-search]');
const category = nodes.get('[data-category-filter]');
const sort = nodes.get('[data-sort-select]');
const update = (node, value, event) => { node.value = value; node.dispatchEvent(new Event(event)); };
const add = () => {
  const button = list.children[0].children[1].children.at(-1).children.at(-1).children.at(-1);
  button.dispatchEvent(new Event('click'));
};

test('nối tìm, lọc, sắp, xóa lọc và thêm giỏ sau khi render lại', () => {
  assert.equal(list.children.length, 15);
  assert.match(nodes.get('[data-catalog-views]').children[1].textContent, /Vật tư và dụng cụ \(18\)/);
  initProductsPage();
  assert.equal(list.listeners.click.length, 1);
  assert.equal(query.listeners.input.length, 2); // một bộ lọc, một đồng bộ ô tìm trên đầu trang
  update(query, 'KC-001', 'input');
  assert.equal(list.children.length, 1);
  assert.equal(list.children[0].dataset.productId, 'KC-001');
  add(); add();
  assert.equal(getCartSummary().totalQuantity, 2);
  assert.equal(getCartSummary().totalAmount, 90000);
  assert.equal(nodes.get('[data-cart-count]').textContent, '2');
  assert.match(nodes.get('[data-cart-feedback]').textContent, /Đã thêm/);
  update(query, 'khong-co-mon-nay', 'input');
  assert.equal(list.children[0].textContent, 'Không có sản phẩm phù hợp.');
  assert.equal(nodes.get('[data-products-count]').textContent, 'Hiển thị 0 sản phẩm.');
  nodes.get('[data-reset-products]').dispatchEvent(new Event('click'));
  assert.equal(list.children.length, 15);
  update(category, 'moc-khoa', 'change');
  assert.equal(list.children.length, 4);
  update(sort, 'price-asc', 'change');
  assert.equal(list.children[0].dataset.productId, 'KC-002');
  update(sort, 'price-desc', 'change');
  assert.equal(list.children[0].dataset.productId, 'KC-001');
  add();
  assert.equal(getCartSummary().totalQuantity, 3);
  rejectSave = true;
  const warn = console.warn; console.warn = () => {};
  try { add(); } finally { console.warn = warn; rejectSave = false; }
  assert.equal(getCartSummary().totalQuantity, 3);
  assert.doesNotMatch(nodes.get('[data-cart-feedback]').textContent, /Đã thêm/);
  nodes.get('[data-reset-products]').dispatchEvent(new Event('click'));
  nodes.get('#site-search').value = 'TL-001';
  nodes.get('[data-site-search-button]').dispatchEvent(new Event('click'));
  assert.equal(list.children[0].dataset.productId, 'TL-001');
  assert.equal(query.value, 'TL-001');
  const actions = list.children[0].children[1].children.at(-1).children.at(-1);
  assert.deepEqual(actions.children.map(button => [button.textContent, button.disabled]), [['Thêm vào giỏ', false]]);
});

test('vật tư từ danh mục tĩnh hiển thị 18 mục, gộp các màu len theo dòng', async () => {
  const { fetchProductCards } = await import('../js/product-api.js');
  const { renderMaterials } = await import('../js/product-list.js');
  const { isGiftPackaging } = await import('../js/gift-packaging.js');
  const materials = (await fetchProductCards()).filter(product =>
    ['len-soi', 'phu-lieu', 'dung-cu'].includes(product.category) || isGiftPackaging(product));
  assert.equal(materials.length, 27);
  renderMaterials(materials, {cartReady: true});
  assert.equal(list.children.length, 18);
  assert.equal(nodes.get('[data-products-count]').textContent, 'Hiển thị 18 sản phẩm.');
  assert.ok(!list.children[0].children[0].children.some(child => child.className === 'material-card-choices'));
});

test('ảnh và tên vật tư mở cùng trang chi tiết, chọn màu và cỡ len tại trang chi tiết', async () => {
  const { fetchProductCards } = await import('../js/product-api.js');
  const { renderMaterials } = await import('../js/product-list.js');
  const materials = (await fetchProductCards()).filter(product => /^(VT|GQ)-/.test(product.id));
  renderMaterials(materials, {cartReady:true, sampleMode:true});
  for (const card of list.children) {
    const [content, image] = card.children;
    assert.equal(image.href, content.children[1].children[0].href);
    assert.match(image.href, /product-detail\.html\?id=(VT|GQ)-/);
  }
  const [content, image] = list.children[0].children;
  assert.equal(content.children.at(-1).href, image.href);
  assert.equal(content.children.at(-1).textContent, 'Chọn màu và cỡ');
  assert.match(image.href, /variant=VT-\d+-ROLL-\d+&catalog=static/);
});

test('danh sách và giỏ dùng cùng ảnh vật tư và đơn vị gói quà', async () => {
  const { fetchProductCards } = await import('../js/product-api.js');
  const { getPurchaseItem } = await import('../js/purchase-catalog.js');
  const cards = (await fetchProductCards()).filter(p => /^(VT|GQ)-/.test(p.id));
  assert.equal(cards.length, 27);
  for (const card of cards) {
    const item = getPurchaseItem({ productId:card.id, variantId:card.variantId });
    assert.equal(card.image, 'images/product-' + card.id.toLowerCase() + '.png');
    assert.equal(item.image, card.image);
    if (card.id.startsWith('GQ-')) {
      const unit = ['1 hộp','1 hộp','1 chiếc','1 chiếc','1 tấm','1 tấm'][Number(card.id.slice(3))-1];
      assert.equal(card.saleUnit, unit);
      assert.equal(item.variantName, unit);
    }
  }
});
