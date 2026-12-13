import { formatPrice, getProductDetailUrl } from './product-utils.js';
import { getDefaultMaterials, materialPhoto } from './diy-purchase.js';
import { buyNowUrl } from './buy-now.js';
import { groupRetailYarn, isYarn, yarnRollGrams } from './yarn.js';
import { renderPrice, saleAmount } from './promotion-price.js';

function makeAddButton(product, cartReady) {
  const add = document.createElement('button');
  add.type = 'button';
  add.className = 'button button-primary';
  add.dataset.addProduct = product.id;
  if (product.stockDemo < 1) add.textContent = 'Hết hàng';
  else if (product.cartAvailable === false) add.textContent = 'Chưa thể thêm vào giỏ';
  else add.textContent = 'Thêm vào giỏ';
  add.disabled = !cartReady || product.stockDemo < 1 || product.cartAvailable === false;
  if (!add.disabled) add.setAttribute('aria-label', 'Thêm ' + product.name + ' vào giỏ');
  if (!cartReady) add.setAttribute('aria-describedby', 'products-integration-note');
  return add;
}

function purchaseOptions(product, cartReady, onAdd, sampleMode) {
  const finished = product.variants.find(variant => variant.id === product.variantId && variant.stockQuantity > 0)
    ?? product.variants.find(variant => variant.stockQuantity > 0);
  const materials = getDefaultMaterials(product.id);
  const choices = [{
    label: 'Thành phẩm', price: finished?.price ?? product.price, promotionPercent: product.promotionPercent,
    available: Boolean(finished),
    items: finished ? [{ productId: product.id, variantId: finished.id, quantity: 1 }] : [],
  }];
  if (materials) choices.push({ label: 'Nguyên liệu cho một mẫu', ...materials });

  const fieldset = document.createElement('fieldset');
  fieldset.className = 'product-card-purchase product-card-action';
  const legend = document.createElement('legend');
  legend.className = 'sr-only';
  legend.textContent = 'Cách mua ' + product.name;
  fieldset.append(legend);
  let selected = choices.find(choice => choice.available);
  for (const choice of choices) {
    const label = document.createElement('label');
    const radio = document.createElement('input');
    radio.type = 'radio';
    radio.name = 'purchase-' + product.id;
    radio.disabled = !choice.available;
    radio.checked = choice === selected;
    radio.addEventListener('change', () => { if (radio.checked) selected = choice; });
    const caption = document.createElement('span');
    caption.textContent = choice.label;
    const price = document.createElement('span');
    price.className = 'product-option-price';
    if (choice.available) renderPrice(price, choice.price, choice.promotionPercent);
    else price.textContent = 'Tạm hết';
    label.append(radio, caption, price);
    fieldset.append(label);
  }
  const actions = document.createElement('div');
  actions.className = 'purchase-actions';
  const buy = document.createElement('button');
  buy.type = 'button';
  buy.className = 'button button-primary';
  buy.textContent = 'Mua ngay';
  buy.disabled = !cartReady || !selected;
  buy.addEventListener('click', () => location.assign(buyNowUrl(selected.items)));
  const add = document.createElement('button');
  add.type = 'button';
  add.className = 'button button-secondary';
  add.textContent = 'Thêm vào giỏ';
  add.disabled = !cartReady || !selected;
  add.addEventListener('click', () => onAdd(selected.items, product.name));
  if (!sampleMode) actions.append(buy);
  actions.append(add);
  fieldset.append(actions);
  return fieldset;
}

/**
 * Render vào [data-products-list] có sẵn, không gắn sự kiện hoặc tự chạy.
 * options là tùy chọn: 2A chưa nhận cart nên nút thêm giỏ hiển thị disabled.
 * 2B gọi với cartReady: true sau khi nối addSingle; detailReady: true
 * chỉ sau khi trang chi tiết của Khanh đã đọc và hiển thị đúng id.
 */
export function renderProducts(list, {
  cartReady = false,
  detailReady = false,
  emptyMessage = 'Không có sản phẩm phù hợp.',
  onAdd,
  sampleMode = false,
} = {}) {
  if (!Array.isArray(list)) throw new TypeError('Danh sách sản phẩm phải là mảng.');
  const container = document.querySelector('[data-products-list]');
  if (!container) throw new Error('Không tìm thấy vùng data-products-list.');
  const explicitPreview = new URLSearchParams(location.search).get('catalog') === 'static';
  const fragment = document.createDocumentFragment();
  const categories = new Set();
  for (const product of list) {
    const card = document.createElement('article');
    card.className = 'product-card';
    card.dataset.productId = product.id;
    // Giữ điểm đến các liên kết danh mục từ trang chủ/giới thiệu.
    if (!categories.has(product.category)) {
      card.id = product.category;
      categories.add(product.category);
    }
    const image = document.createElement('img');
    image.className = 'product-card-image';
    image.src = product.image;
    image.alt = product.name;
    const content = document.createElement('div');
    content.className = 'product-card-content';
    const code = document.createElement('p');
    code.className = 'product-code';
    code.textContent = product.id;
    const name = document.createElement('h2');
    name.className = 'product-name';
    const price = document.createElement('p');
    price.className = 'product-price';
    price.textContent = formatPrice(product.price);
    const detailUrl = product.detailAvailable === false ? null : product.detailFromApi
      ? './product-detail.html?id=' + encodeURIComponent(product.id)
      : getProductDetailUrl(product.id, { detailReady });
    if (detailUrl) {
      card.className += ' product-card--linked';
      const detail = document.createElement('a');
      detail.className = 'product-card-detail';
      detail.href = detailUrl;
      if (explicitPreview) {
        const target = new URL(detailUrl, location.href);
        target.searchParams.set('catalog', 'static');
        detail.href = target.href;
      }
      detail.textContent = product.name;
      name.append(detail);
    } else {
      name.textContent = product.name;
    }
    content.append(code, name);
    if (!product.detailFromApi || !detailUrl) content.append(price);
    if (product.detailFromApi) {
      const stock = document.createElement('p');
      stock.className = 'product-card-stock';
      stock.textContent = product.stockDemo > 0 ? `Tồn kho ${product.stockDemo}`
        : product.hasAvailableVariant ? 'Còn biến thể khác' : 'Hết hàng';
      content.append(stock);
    }
    if (product.detailFromApi && detailUrl) {
      content.append(purchaseOptions(product, cartReady, onAdd, sampleMode));
    } else {
      const button = makeAddButton(product, cartReady);
      button.className += ' product-card-action';
      content.append(button);
    }
    card.append(image, content);
    fragment.append(card);
  }
  if (list.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'products-empty';
    empty.setAttribute('role', 'status');
    empty.textContent = emptyMessage;
    fragment.append(empty);
  }
  container.replaceChildren(fragment);
  const count = document.querySelector('[data-products-count]');
  if (count) count.textContent = 'Hiển thị ' + list.length + ' sản phẩm.';
  return list.length;
}

function materialLinks(card, title, photo, sampleMode) {
  const imageLink = document.createElement('a');
  imageLink.className = 'material-image-link';
  imageLink.append(photo);
  card.append(imageLink);
  const nameLink = document.createElement('a');
  nameLink.textContent = title.textContent;
  title.replaceChildren(nameLink);
  return (product, variantId) => {
    const params = new URLSearchParams({id:product.id});
    if (variantId) params.set('variant',variantId);
    if (sampleMode) params.set('catalog','static');
    imageLink.href = nameLink.href = './product-detail.html?' + params;
    imageLink.setAttribute('aria-label','Xem chi tiết ' + product.name);
  };
}

function materialCard(name, caption) {
  const card = document.createElement('article');
  card.className = 'product-card material-card';
  const content = document.createElement('div');
  content.className = 'product-card-content';
  const category = document.createElement('p');
  category.className = 'product-code';
  category.textContent = caption;
  const title = document.createElement('h2');
  title.className = 'product-name';
  title.textContent = name;
  const price = document.createElement('p');
  price.className = 'product-price';
  const stock = document.createElement('p');
  stock.className = 'product-card-stock';
  content.append(category, title);
  card.append(content);
  return { card, content, price, stock, title };
}

function yarnCard(name, colors, sampleMode) {
  const { card, content, price, stock, title } = materialCard(`Len ${name}`, 'Len sợi');
  const rolls = colors.flatMap(product => product.variants
    .filter(v => yarnRollGrams(v.id))
    .map(v => ({ product, variant:v, amount:saleAmount(v.price, product.promotionPercent) })))
    .sort((a,b) => a.amount - b.amount);
  const available = rolls.filter(r => r.variant.stockQuantity > 0);
  const { product, variant, amount } = available[0] ?? rolls[0];
  const unit = document.createElement('p');
  unit.textContent = `${colors.length} màu · ${new Set(rolls.map(r => yarnRollGrams(r.variant.id))).size} cỡ cuộn`;
  price.textContent = `Từ ${formatPrice(amount)} / cuộn`;
  stock.textContent = available.length ? 'Còn hàng' : 'Hết hàng';
  materialLinks(card, title, materialPhoto(product), sampleMode)(product, variant.id);
  const link = document.createElement('a');
  link.href = title.children[0].href;
  link.className = 'button button-primary';
  link.textContent = 'Chọn màu và cỡ';
  content.append(unit, price, stock, link);
  return { element:card, price:amount, name:`Len ${name}` };
}
export function renderMaterials(list, { cartReady = false, sampleMode = false, sort = 'default' } = {}) {
  const container = document.querySelector('[data-products-list]');
  const count = document.querySelector('[data-products-count]');
  const fragment = document.createDocumentFragment();
  const cards = [];
  for (const [name, colors] of groupRetailYarn(list)) {
    cards.push(yarnCard(name, colors, sampleMode));
  }

  for (const product of list.filter(product => !isYarn(product))) {
    const { card, content, price, stock, title } = materialCard(product.name, product.id + ' · ' + product.categoryLabel);
    const unit = document.createElement('p');
    unit.textContent = product.saleUnit;
    renderPrice(price, product.price, product.promotionPercent);
    stock.textContent = product.stockDemo > 0 ? `Tồn kho ${product.stockDemo}` : 'Hết hàng';
    materialLinks(card, title, materialPhoto(product), sampleMode)(product);
    content.append(unit, price, stock, makeAddButton(product, cartReady));
    cards.push({ element: card, price: product.salePrice ?? product.price, name: product.name });
  }
  if (sort === 'price-asc') cards.sort((a, b) => a.price - b.price);
  else if (sort === 'price-desc') cards.sort((a, b) => b.price - a.price);
  else if (sort === 'name-asc') cards.sort((a, b) => a.name.localeCompare(b.name, 'vi'));
  for (const { element } of cards) fragment.append(element);
  count.textContent = `Hiển thị ${cards.length} sản phẩm.`;
  if (!cards.length) {
    const empty = document.createElement('p');
    empty.className = 'products-empty';
    empty.textContent = 'Không có vật tư phù hợp.';
    fragment.append(empty);
  }
  container.replaceChildren(fragment);
}
