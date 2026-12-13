import { giftSets } from './gift-sets.js';
import { formatPrice } from './product-utils.js';
import { saleAmount } from './promotion-price.js';
import {
  fetchPurchaseCatalog, fetchPurchaseData, getPurchaseItem, getPurchaseVariant, purchaseItemsTotal,
  usePurchaseCatalog, usesSampleCatalog,
} from './purchase-catalog.js';
import { customGiftName, customGiftSetId, isGiftProduct, maxSuggestedProducts, recommendGiftSets } from './gift-recommendations.js';
import { addGiftSet } from './cart.js';
import { giftPackagingGroups, isGiftPackaging } from './gift-packaging.js';
import {
  loadGiftDraft, clearGiftDraft, loadGiftWorkspace, saveGiftWorkspace,
  createWorkspaceDraft, duplicateWorkspaceDraft,
} from './storage.js';

// Mỗi draftId là một khung độc lập; items luôn được sao chép sâu khi nhân bản.
let workspace = loadGiftWorkspace();
let recommended = [];
let lastCriteria = null;
const messages = new Map();
const editor = document.querySelector('#gift-editor-list');
const editorCartLink = document.querySelector('[data-gift-editor-cart]');
const budgetForm = document.querySelector('#gift-budget-form');
const minimumInput = document.querySelector('#gift-budget-min');
const maximumInput = document.querySelector('#gift-budget-max');
const countInput = document.querySelector('#gift-product-count');
const recommendButton = document.querySelector('#btn-recommend');
const integer = value => Number.isSafeInteger(value) && value > 0;
const copy = value => JSON.parse(JSON.stringify(value));
const sampleCatalog = usesSampleCatalog();
let templates = giftSets;
let giftVariants = [];
let packagingOptions = [];
let catalogError = '';
message('#recommend-message', 'Đang tải danh mục thành phẩm…');
try {
  const [products, availableTemplates] = await Promise.all([
    fetchPurchaseCatalog(), sampleCatalog ? giftSets : fetchPurchaseData('./api/order-flow/gift-sets'),
  ]);
  usePurchaseCatalog(products);
  giftVariants = products.filter(isGiftProduct)
    .flatMap(product => product.variants.map(variant => getPurchaseVariant(variant.id)));
  packagingOptions = products.filter(isGiftPackaging)
    .flatMap(product => product.variants.map(variant => getPurchaseVariant(variant.id)));
  templates = availableTemplates;
} catch (error) {
  templates = [];
  catalogError = error.message;
}

function element(tag, className = '', text = '') {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}
function message(selector, text) {
  document.querySelector(selector).textContent = text;
}
function button(text, action, secondary = true) {
  const node = element('button', `button button-${secondary ? 'secondary' : 'primary'}`, text);
  node.type = 'button';
  node.dataset.action = action;
  return node;
}
function allowedVariants(draft) {
  if (draft.sourceGiftSetId === customGiftSetId) return giftVariants.map(product => product.variantId);
  const source = templates.find(set => set.id === draft.sourceGiftSetId);
  const defaults = source?.allowedProductIds?.map(id => id + '-DEFAULT');
  return (source?.allowedVariantIds ?? defaults ?? draft.items.map(item => item.variantId ?? item.productId + '-DEFAULT'))
    .filter(id => !isGiftPackaging(getPurchaseVariant(id)));
}
function evaluate(draft) {
  try {
    if (catalogError) throw Error(catalogError);
    if (!integer(draft.budget)) throw Error('Nhập ngân sách nguyên dương cho một bộ.');
    if (!integer(draft.setQuantity)) throw Error('Số bộ phải là số nguyên dương.');
    const packaging = draft.items.filter(item => isGiftPackaging(getPurchaseItem(item)));
    if (draft.items.length === packaging.length) throw Error('Bộ chưa có sản phẩm. Hãy thêm ít nhất một món.');
    if (!sampleCatalog && draft.sourceGiftSetId !== customGiftSetId && !templates.some(set => set.id === draft.sourceGiftSetId)) {
      throw Error('Bộ mẫu đã ngừng bán. Hãy chọn gợi ý mới để soạn bộ khác.');
    }
    const allowed = new Set(allowedVariants(draft));
    if (draft.items.some(item => {
      const product = getPurchaseItem(item);
      return !isGiftPackaging(product) && !allowed.has(product?.variantId);
    })) {
      throw Error('Có sản phẩm không còn trong danh sách được phép. Hãy thay hoặc bỏ sản phẩm đó.');
    }
    if (packaging.some(item => getPurchaseItem(item).stockDemo < draft.setQuantity)) {
      throw Error('Hộp, nơ hoặc thiệp đã chọn không đủ cho số bộ này. Hãy đổi lựa chọn hoặc giảm số bộ.');
    }
    const quantities = new Map();
    for (const item of draft.items) {
      const product = getPurchaseItem(item);
      const needed = (quantities.get(product.variantId) ?? 0) + item.quantity * draft.setQuantity;
      if (needed > product.stockDemo) throw Error(`${product.name} chỉ còn ${product.stockDemo} sản phẩm.`);
      quantities.set(product.variantId, needed);
    }
    const unitTotal = purchaseItemsTotal(draft.items);
    const total = unitTotal * draft.setQuantity;
    if (!Number.isSafeInteger(total)) throw Error('Tổng tiền vượt giới hạn an toàn. Hãy giảm số lượng.');
    return { unitTotal, total, packagingTotal: purchaseItemsTotal(packaging), error: '' };
  } catch (error) {
    return { unitTotal: null, total: null, packagingTotal: null, error: error.message };
  }
}
function price(value) {
  return value === null ? 'Chưa hợp lệ' : formatPrice(value);
}

// Chỉ thay trạng thái sau khi lưu thành công: lỗi dung lượng không làm mất bộ gốc.
function commit(next, successMessage = '', focusId = null, preserveControls = false) {
  const saved = saveGiftWorkspace(next);
  if (!saved.ok) {
    render();
    message('#editor-message', saved.message + ' Các bộ trước thao tác vẫn được giữ.');
    return false;
  }
  workspace = next;
  if (preserveControls) refreshTotals();
  else render();
  message('#editor-message', successMessage);
  if (focusId) {
    editor.querySelector(`[data-draft-id="${CSS.escape(focusId)}"] h3`)?.focus();
  }
  return true;
}
function updateDraft(draftId, update, preserveControls = false) {
  const next = copy(workspace);
  const draft = next.drafts.find(item => item.draftId === draftId);
  if (!draft) return;
  update(draft);
  messages.delete(draftId);
  commit(next, '', null, preserveControls);
}
function field(labelText, value, fieldName, draftId, index = null) {
  const label = element('label', 'gift-draft-field', labelText);
  const input = element('input');
  input.type = 'number'; input.min = '1'; input.step = '1'; input.inputMode = 'numeric';
  input.value = value ?? '';
  input.dataset.field = fieldName;
  if (index !== null) input.dataset.index = index;
  input.id = `gift-${CSS.escape(draftId)}-${fieldName}-${index ?? 'set'}`;
  label.htmlFor = input.id;
  label.append(input);
  return label;
}
function renderItem(draft, item, index) {
  const product = getPurchaseItem(item);
  const row = element('div', 'gift-editor-item');
  if (product) {
    const image = element('img', 'gift-editor-image');
    image.src = product.image; image.alt = product.name; image.loading = 'lazy';
    image.width = 120; image.height = 120;
    row.append(image);
  }
  const info = element('div', 'gift-editor-item-info');
  info.append(element('h4', '', product?.name ?? `Không tìm thấy: ${item.productId}`));
  info.append(element('p', '', product ? `${product.variantName} · ${formatPrice(saleAmount(product.price, product.promotionPercent))}` : 'Hãy thay hoặc bỏ sản phẩm này.'));
  const label = element('label', '', 'Sản phẩm và biến thể');
  const select = element('select', 'gift-product-select');
  select.dataset.field = 'product'; select.dataset.index = index;
  select.id = `gift-${draft.draftId}-product-${index}`; label.htmlFor = select.id;
  const selected = product?.variantId ?? item.variantId ?? item.productId + '-DEFAULT';
  for (const id of new Set([...allowedVariants(draft), selected])) {
    const candidate = getPurchaseVariant(id);
    const option = element('option', '', candidate
      ? `${candidate.name} · ${candidate.variantName} · ${formatPrice(saleAmount(candidate.price, candidate.promotionPercent))}${candidate.stockDemo === 0 ? ' · Hết hàng' : ''}`
      : `Mã không còn bán: ${id}`);
    option.value = id;
    option.selected = id === selected;
    option.disabled = id !== selected && (!candidate || candidate.stockDemo < 1);
    select.append(option);
  }
  label.append(select);
  const controls = element('div', 'gift-item-controls');
  controls.append(label, field('Số lượng trong một bộ', item.quantity, 'quantity', draft.draftId, index));
  info.append(controls);
  const actions = element('div','gift-item-actions');
  if (product) {
    const link = element('a', 'gift-detail-link', 'Xem chi tiết sản phẩm');
    link.href = `product-detail.html?id=${encodeURIComponent(product.id)}&from=gift`;
    actions.append(link);
  }
  const remove = button('Bỏ món', 'remove-item'); remove.dataset.index = index;
  actions.append(remove);
  info.append(actions);
  row.append(info);
  return row;
}

function renderPackaging(draft, evaluation) {
  const fieldset = element('fieldset', 'gift-packaging');
  fieldset.append(element('legend', '', 'Gói quà'));
  const choices = element('div', 'gift-packaging-choices');
  for (const [category, name, defaultLabel] of giftPackagingGroups) {
    const field = element('div', 'gift-draft-field');
    const label = element('label', '', name);
    const select = element('select');
    select.id = `gift-${draft.draftId}-${category}`;
    label.htmlFor = select.id;
    select.dataset.field = 'packaging';
    select.dataset.category = category;
    select.add(new Option(defaultLabel, ''));
    const selected = draft.items.find(item => getPurchaseItem(item)?.category === category);
    for (const option of packagingOptions.filter(product => product.category === category)) {
      const row = new Option(`${option.name} · ${formatPrice(saleAmount(option.price, option.promotionPercent))}${option.stockDemo === 0 ? ' · Hết hàng' : ''}`, option.variantId);
      row.disabled = option.stockDemo === 0 && option.variantId !== selected?.variantId;
      select.add(row);
    }
    select.value = selected?.variantId ?? '';
    field.append(label, select);
    choices.append(field);
  }
  fieldset.append(choices, element('p', 'gift-packaging-total', `Tiền gói quà mỗi bộ · ${price(evaluation.packagingTotal)}`));
  return fieldset;
}
function renderCard(draft, index) {
  const card = element('article', 'gift-draft-card');
  card.dataset.draftId = draft.draftId;
  const heading = element('h3', '', `Bộ ${index + 1} · ${draft.name}`);
  heading.tabIndex = -1;
  const evaluation = evaluate(draft);
  const header = element('div','gift-draft-header');
  header.append(heading, element('p', 'gift-draft-price', `${price(evaluation.unitTotal)} / bộ`));
  card.append(header);
  const columns = element('div','gift-draft-columns');
  const products = element('div','gift-draft-main');
  const options = element('div','gift-draft-options');
  products.append(element('h4','gift-draft-subtitle','Sản phẩm trong bộ'));
  options.append(element('h4','gift-draft-subtitle','Ngân sách và số bộ'));
  const settings = element('div', 'gift-draft-settings');
  if (draft.minimumBudget) settings.append(field('Từ (đ)', draft.minimumBudget, 'minimumBudget', draft.draftId));
  settings.append(field(draft.minimumBudget ? 'Đến (đ)' : 'Ngân sách tối đa (đ)', draft.budget, 'budget', draft.draftId),
    field('Số bộ muốn mua', draft.setQuantity, 'setQuantity', draft.draftId));
  options.append(settings, element('p', 'gift-draft-note', draftNote(draft, evaluation)));
  const items = element('div', 'gift-draft-items');
  draft.items.forEach((item, itemIndex) => {
    if (!isGiftPackaging(getPurchaseItem(item))) items.append(renderItem(draft, item, itemIndex));
  });
  if (!items.children.length) items.append(element('p', 'gift-empty-message', 'Bộ đang trống. Nhấn “Thêm sản phẩm” để chọn món.'));
  products.append(items);
  const addProduct = button('+ Thêm sản phẩm', 'add-product');
  addProduct.disabled = items.querySelectorAll('.gift-editor-item').length >= maxSuggestedProducts
    || !allowedVariants(draft).some(id => getPurchaseVariant(id)?.stockDemo > 0);
  products.append(addProduct);
  if (packagingOptions.length) options.append(renderPackaging(draft, evaluation));
  const purchase = element('div','gift-draft-purchase');
  const total = element('p','gift-draft-total');
  total.append(element('span','','Thành tiền'),element('strong','',price(evaluation.total)));
  const add = button('Thêm bộ này vào giỏ', 'add-cart', false);
  add.disabled = Boolean(evaluation.error);
  const feedback = element('p','gift-message gift-draft-feedback',messages.get(draft.draftId) ?? '');
  feedback.setAttribute('role','status');
  purchase.append(total,add,feedback);
  options.append(purchase);
  columns.append(products,options);
  card.append(columns);
  const actions = element('div', 'gift-draft-actions');
  actions.append(button('Nhân bản bộ này', 'duplicate'), button('Bỏ bộ đang soạn', 'remove-draft'));
  card.append(actions);
  return card;
}
function draftNote(draft, evaluation) {
  if (evaluation.error) return evaluation.error;
  const { unitTotal } = evaluation;
  if (unitTotal > draft.budget) return `Cao hơn ngân sách ${formatPrice(unitTotal - draft.budget)} mỗi bộ.`;
  if (draft.minimumBudget && unitTotal < draft.minimumBudget) {
    return `Thấp hơn mức tối thiểu ${formatPrice(draft.minimumBudget - unitTotal)} mỗi bộ.`;
  }
  return draft.minimumBudget ? 'Trong khoảng ngân sách.' : `Còn ${formatPrice(draft.budget - unitTotal)} trong ngân sách một bộ.`;
}
// Giữ nguyên các input/nút khi ô số mất focus để cú click kế tiếp không bị mất.
function refreshTotals() {
  for (const draft of workspace.drafts) {
    const selector = `[data-draft-id="${CSS.escape(draft.draftId)}"]`;
    const card = editor.querySelector(selector);
    const result = evaluate(draft);
    card.querySelector('.gift-draft-price').textContent = `${price(result.unitTotal)} / bộ`;
    card.querySelector('.gift-draft-note').textContent = draftNote(draft, result);
    const packagingTotal = card.querySelector('.gift-packaging-total');
    if (packagingTotal) packagingTotal.textContent = `Tiền gói quà mỗi bộ · ${price(result.packagingTotal)}`;
    card.querySelector('.gift-draft-total strong').textContent = price(result.total);
    card.querySelector('[data-action="add-cart"]').disabled = Boolean(result.error);
    card.querySelector('.gift-draft-feedback').textContent = messages.get(draft.draftId) ?? '';
  }
}
function render() {
  editor.replaceChildren(...workspace.drafts.map(renderCard));
  if (!workspace.drafts.length) editor.append(element('p','gift-empty-message','Chọn một bộ gợi ý để tùy chỉnh.'));
  editorCartLink.hidden = workspace.drafts.length === 0;
}
function recommend(event) {
  event.preventDefault();
  if (catalogError) {
    message('#recommend-message', catalogError);
    return;
  }
  const minimum = Number(minimumInput.value);
  const maximum = Number(maximumInput.value);
  const count = Number(countInput.value);
  if (!integer(minimum) || !integer(maximum) || minimum > maximum) {
    message('#budget-error', 'Nhập hai mức giá nguyên dương. Mức Từ phải nhỏ hơn hoặc bằng mức Đến.');
    return;
  }
  const maxCount = Number(countInput.max);
  if (!integer(count) || count > maxCount) {
    message('#budget-error', `Chọn từ 1 đến ${maxCount} sản phẩm cho mỗi bộ.`);
    return;
  }
  message('#budget-error', '');
  const same = lastCriteria?.minimum === minimum && lastCriteria.maximum === maximum && lastCriteria.count === count;
  const previous = same ? recommended : [];
  lastCriteria = { minimum, maximum, count };
  recommended = recommendGiftSets(lastCriteria, giftVariants, previous);
  const list = document.querySelector('#gift-set-list');
  list.replaceChildren();
  const range = minimum === maximum ? formatPrice(maximum) : `${formatPrice(minimum)} – ${formatPrice(maximum)}`;
  message('#recommend-description', `${count} sản phẩm mỗi bộ · ${range}`);
  for (const [index,gift] of recommended.entries()) {
    const card = element('article', 'gift-set-card');
    const header = element('div','gift-set-card-header');
    header.append(element('h3', '', `Bộ gợi ý ${index + 1}`), element('p', 'gift-set-price', formatPrice(gift.unitTotal)));
    const ul = element('ul', 'gift-suggestion-items');
    for (const {product} of gift.items) {
      const item = element('li');
      if (product.image) {
        const image = element('img');
        image.src = product.image;
        image.alt = '';
        image.width = 40;
        image.height = 40;
        image.loading = 'lazy';
        item.append(image);
      }
      item.append(element('span','',product.name));
      ul.append(item);
    }
    const choose = button('Tùy chỉnh bộ này', 'choose-gift', false);
    choose.dataset.giftKey = gift.key;
    card.append(header, ul, choose); list.append(card);
  }
  recommendButton.textContent = recommended.length ? 'Đổi gợi ý' : 'Gợi ý bộ quà';
  let feedback = '';
  if (!recommended.length) feedback = 'Chưa tìm thấy bộ phù hợp. Hãy thử nới khoảng giá hoặc đổi số sản phẩm.';
  else if (same && recommended.every(gift => previous.some(old => old.key === gift.key))) {
    feedback = 'Đã hiển thị tất cả bộ phù hợp. Đổi khoảng giá hoặc số sản phẩm để xem bộ khác.';
  } else if (recommended.length < 3) feedback = `Tìm được ${recommended.length} bộ phù hợp.`;
  message('#recommend-message', feedback);
}

budgetForm.addEventListener('submit', recommend);
budgetForm.addEventListener('input',()=>{
  recommendButton.textContent = 'Gợi ý bộ quà';
  message('#budget-error','');
});
document.querySelector('#gift-set-list').addEventListener('click', event => {
  const choose = event.target.closest('[data-action="choose-gift"]');
  const gift = recommended.find(item => item.key === choose?.dataset.giftKey);
  if (!gift) return;
  const draft = createWorkspaceDraft({ version: 1, budget: lastCriteria.maximum, minimumBudget: lastCriteria.minimum,
    sourceGiftSetId: customGiftSetId, name: customGiftName, items: gift.items,
    setQuantity: 1, copiedFromLineId: null });
  const next = copy(workspace); next.drafts.push(draft);
  commit(next, 'Đã thêm một khung bộ quà mới. Các bộ trước đó được giữ nguyên.', draft.draftId);
});
function handleFieldChange(event) {
  const input = event.target;
  const draftId = input.closest('[data-draft-id]')?.dataset.draftId;
  if (!draftId || !input.dataset.field) return;
  const draft = workspace.drafts.find(item => item.draftId === draftId);
  const index = Number(input.dataset.index);
  const name = input.dataset.field;
  if (name === 'packaging') {
    if (event.type !== 'change') return;
    const category = input.dataset.category;
    const product = packagingOptions.find(option => option.variantId === input.value && option.category === category);
    updateDraft(draftId, target => {
      target.items = target.items.filter(item => getPurchaseItem(item)?.category !== category);
      if (product) target.items.push({ productId: product.id, variantId: product.variantId, quantity: 1 });
    }, true);
    return;
  }
  if (name === 'product') {
    if (event.type === 'input') return;
    const product = getPurchaseVariant(input.value);
    if (!product || !allowedVariants(draft).includes(input.value)) return;
    updateDraft(draftId, target => {
      target.items[index] = { productId: product.id, variantId: product.variantId, quantity: target.items[index].quantity };
    });
  } else {
    const value = Number(input.value);
    const reversed = name === 'minimumBudget' && value > draft.budget
      || name === 'budget' && value < (draft.minimumBudget ?? 1);
    if (!integer(value) || reversed) {
      input.setAttribute('aria-invalid', 'true');
      input.setCustomValidity(reversed ? 'Mức Từ phải nhỏ hơn hoặc bằng mức Đến.' : 'Nhập số nguyên dương.');
      if (event.type === 'change') input.reportValidity();
      message('#editor-message', input.validationMessage);
      return;
    }
    input.setCustomValidity(''); input.removeAttribute('aria-invalid');
    const previousValue = name === 'quantity' ? draft.items[index].quantity : draft[name];
    if (value === previousValue) return;
    updateDraft(draftId, target => {
      if (name === 'quantity') target.items[index].quantity = value;
      else target[name] = value;
    }, true);
  }
  const selector = `[data-draft-id="${CSS.escape(draftId)}"] [data-field="${name}"]${input.dataset.index === undefined ? '' : `[data-index="${index}"]`}`;
  if (name === 'product') editor.querySelector(selector)?.focus({ preventScroll: true });
}
editor.addEventListener('input', handleFieldChange);
editor.addEventListener('change', handleFieldChange);
editor.addEventListener('click', event => {
  const control = event.target.closest('[data-action]');
  const action = control?.dataset.action;
  const card = control?.closest('[data-draft-id]');
  const draftId = card?.dataset.draftId;
  const draft = workspace.drafts.find(item => item.draftId === draftId);
  if (!draft || !action) return;
  if (action === 'add-cart') {
    if (!validVisibleInputs(draftId) || evaluate(draft).error) return;
    const result = addGiftSet({ giftSetId: draft.sourceGiftSetId ?? draft.draftId,
      name: draft.name, budget: draft.budget, minimumBudget: draft.minimumBudget,
      items: copy(draft.items), setQuantity: draft.setQuantity });
    const feedback = result.ok ? `Đã thêm ${draft.setQuantity} bộ vào giỏ.` : result.message;
    messages.set(draftId,feedback);
    card.querySelector('.gift-draft-feedback').textContent = feedback;
  } else if (action === 'duplicate') {
    if (!validVisibleInputs(draftId)) return;
    const next = copy(workspace);
    const duplicate = duplicateWorkspaceDraft(draft);
    next.drafts.splice(next.drafts.findIndex(item => item.draftId === draftId) + 1, 0, duplicate);
    commit(next, 'Đã tạo bản sao ngay dưới bộ gốc. Bản sao mặc định một bộ, chỉnh riêng và chưa thêm vào giỏ.', duplicate.draftId);
  } else if (action === 'remove-draft') {
    messages.delete(draftId);
    const next = copy(workspace); next.drafts = next.drafts.filter(item => item.draftId !== draftId);
    commit(next, 'Đã bỏ khung đang soạn. Các bộ khác và giỏ hàng vẫn được giữ nguyên.');
  } else if (action === 'remove-item') {
    const index = Number(event.target.closest('[data-index]').dataset.index);
    updateDraft(draftId, target => target.items.splice(index, 1));
  } else if (action === 'add-product') {
    const choices = allowedVariants(draft).map(getPurchaseVariant).filter(product => product?.stockDemo > 0);
    const product = choices.find(candidate => !draft.items.some(item => getPurchaseItem(item)?.variantId === candidate.variantId))
      ?? choices[0];
    if (product) updateDraft(draftId, target => target.items.push({
      productId: product.id, variantId: product.variantId, quantity: 1,
    }));
  }
});
function validVisibleInputs(draftId) {
  const card = editor.querySelector(`[data-draft-id="${CSS.escape(draftId)}"]`);
  const invalid = card?.querySelector('input:invalid, [aria-invalid="true"]');
  if (!invalid) return true;
  invalid.focus(); invalid.reportValidity();
  message('#editor-message', 'Có giá trị chưa hợp lệ trong bộ này. Hãy sửa trước khi tiếp tục.');
  return false;
}
// Chuyển bản soạn v1 cũ sang danh sách một lần, giữ cả dữ liệu giỏ và các bộ đã soạn.
function restoreLegacyDraft() {
  const legacy = loadGiftDraft();
  if (!legacy) return;
  const fingerprint = JSON.stringify(legacy);
  if (workspace.legacyDraftFingerprint !== fingerprint) {
    const next = copy(workspace);
    next.drafts.push(createWorkspaceDraft(legacy));
    next.legacyDraftFingerprint = fingerprint;
    const saved = saveGiftWorkspace(next);
    if (!saved.ok) { message('#editor-message', saved.message + ' Bản soạn cũ vẫn được giữ để khôi phục.'); return; }
    workspace = next;
  }
  const cleared = clearGiftDraft();
  if (!cleared.ok) message('#editor-message', cleared.message + ' Bản đã chuyển sẽ không bị nhập lặp khi tải lại.');
}
restoreLegacyDraft();
render();
if (catalogError) message('#recommend-message', catalogError);
else {
  const availableProducts = new Set(giftVariants.filter(product => product.stockDemo > 0).map(product => product.id));
  const limit = Math.min(maxSuggestedProducts, availableProducts.size);
  countInput.max = String(limit);
  if (limit) {
    countInput.value = String(Math.min(Number(countInput.value),limit));
    message('#recommend-message', '');
    recommendButton.disabled = false;
  } else message('#recommend-message', 'Hiện chưa có thành phẩm còn hàng để gợi ý.');
}
const firstDraft = workspace.drafts[0];
if (firstDraft?.minimumBudget) {
  minimumInput.value = firstDraft.minimumBudget;
  maximumInput.value = firstDraft.budget;
}
