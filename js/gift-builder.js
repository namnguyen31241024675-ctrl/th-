import { giftSets } from './gift-sets.js';
import { formatPrice } from './product-utils.js';
import { saleAmount } from './promotion-price.js';
import {
  fetchPurchaseCatalog, fetchPurchaseData, getPurchaseItem, getPurchaseVariant, purchaseItemsTotal,
  usePurchaseCatalog, usesSampleCatalog,
} from './purchase-catalog.js';
import { customGiftName, customGiftSetId, isGiftProduct, maxSuggestedProducts, rankedGifts } from './gift-recommendations.js';
import { addGiftSet } from './cart.js';
import { giftPackagingGroups, isGiftPackaging } from './gift-packaging.js';
import {
  loadGiftDraft, clearGiftDraft, loadGiftWorkspace, saveGiftWorkspace,
  createWorkspaceDraft, duplicateWorkspaceDraft,
} from './storage.js';

// Mỗi draftId là một khung độc lập; items luôn được sao chép sâu khi nhân bản.
let workspace = loadGiftWorkspace();
let recommended = [];
let page = 0;
const more = document.querySelector("#more-gifts");
const suggestions = document.querySelector(".gift-recommendations");
const editing = document.querySelector(".gift-editor");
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
  if (focusId) activeId = focusId;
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
  input.type = fieldName.includes('udget') ? 'tel' : 'number'; input.min = '1'; input.step = '1'; input.inputMode = 'numeric';
  input.value = value ?? '';
  input.dataset.field = fieldName;
  if (index !== null) input.dataset.index = index;
  input.id = `gift-${CSS.escape(draftId)}-${fieldName}-${index ?? 'set'}`;
  label.htmlFor = input.id;
  if (input.type === 'tel') moneyField(input);
  else {
    const step = element('span','gift-step');
    const minus = button('−','minus'), plus = button('+','plus');
    minus.setAttribute('aria-label','Giảm '+labelText); plus.setAttribute('aria-label','Tăng '+labelText);
    step.append(minus,input,plus); label.append(step); return label;
  }
  label.append(input);
  return label;
}
function giftItemPhoto(product, className, size) {
  const placeholder = element('span', className + ' gift-image-placeholder', 'Chưa có ảnh');
  if (typeof product?.image !== 'string' || !product.image.trim()) return placeholder;
  const image = element('img', className);
  image.alt = '';
  image.loading = 'lazy';
  image.width = size;
  image.height = size;
  image.addEventListener('error', () => image.replaceWith(placeholder), { once: true });
  image.src = product.image;
  return image;
}

function renderItem(draft, item, index) {
  const product = getPurchaseItem(item);
  const row = element('div', 'gift-editor-item');
  row.append(giftItemPhoto(product, 'gift-editor-image', 64));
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
    link.href = `product-detail.html?id=${encodeURIComponent(product.id)}&from=gift&draft=${encodeURIComponent(draft.draftId)}${sampleCatalog ? '&catalog=static' : ''}`;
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
function itemCount(draft) {
  const count=draft.items.reduce((sum,item)=>isGiftPackaging(getPurchaseItem(item))?sum:sum+item.quantity,0);
  return count+' món';
}
function renderCard(draft) {
  const card = element('article', 'gift-draft-card');
  card.dataset.draftId = draft.draftId;
  const position = recommended.findIndex(g=>g.id===draft.draftId);
  const heading = element('h3','',position<0?draft.name:'Bộ gợi ý '+(position+1));
  heading.tabIndex = -1;
  const evaluation = evaluate(draft);
  const header = element('div','gift-draft-header');
  header.append(heading, element('p', 'gift-draft-price', `${price(evaluation.unitTotal)} / bộ`));
  card.append(header);
  const columns = element('div','gift-draft-columns');
  const products = element('div','gift-draft-main');
  const options = element('div','gift-draft-options');
  products.append(element('h4','gift-draft-subtitle','Sản phẩm trong bộ'));
  const count=element('span','gift-count');
  products.firstChild.append(count);
  count.textContent=itemCount(draft);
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
  purchase.append(breakdown(draft,evaluation),total,add,feedback);
  options.append(purchase);
  columns.append(products,options);
  card.append(columns);
  const actions = element('div', 'gift-draft-actions');
  actions.append(button('Nhân bản bộ này', 'duplicate'), button('Xóa bộ này', 'remove-draft'));
  products.append(actions);
  actions.prepend(addProduct);
  const again=button('Tìm lại bộ sát ngân sách','rerank');
  options.append(again);
  card.querySelector('.gift-draft-note').classList.toggle('warn',Boolean(evaluation.error)||evaluation.total>=draft.budget);
  return card;
}
function draftNote(draft, evaluation) {
  if (evaluation.error) return evaluation.error;
  const amount=evaluation.total;
  if(amount>draft.budget)return 'Vượt ngân sách '+price(amount-draft.budget);
  if(amount===draft.budget)return 'Chạm mức tối đa';
  if(amount<draft.minimumBudget)return 'Dưới mức tối thiểu '+price(draft.minimumBudget-amount);
  return 'Trong ngân sách · Còn '+price(draft.budget-amount);
}
function breakdown(draft,result){
  const node=element('div','gift-costs');
  if(!result.error){
    const fee=result.packagingTotal*draft.setQuantity;
    for(const [label,value] of [['Tiền sản phẩm',price(result.total-fee)],['Phí gói quà',price(fee)],['Số bộ',draft.setQuantity]]){
      const line=element('p');line.append(element('span','',label),element('strong','',value));node.append(line);
    }
  }
  return node;
}
// Giữ nguyên các input/nút khi ô số mất focus để cú click kế tiếp không bị mất.
function refreshTotals() {
  syncGiftCards();
  editor.querySelector('.gift-picker')?.replaceWith(giftPicker());
  for (const draft of workspace.drafts) {
    const selector = `[data-draft-id="${CSS.escape(draft.draftId)}"]`;
    const card = editor.querySelector(selector);
    if (!card) continue;
    const result = evaluate(draft);
    card.querySelector('.gift-count').textContent=itemCount(draft);
    card.querySelector('.gift-costs').replaceWith(breakdown(draft,result));
    card.querySelector('.gift-draft-note').classList.toggle('warn',Boolean(result.error)||result.total>=draft.budget);
    const selected = editor.querySelector('.gift-saved select option:checked');
    if (selected?.value) selected.textContent = `Bộ ${selected.index + 1} · ${price(result.unitTotal)} / bộ`;
    card.querySelector('.gift-draft-price').textContent = `${price(result.unitTotal)} / bộ`;
    card.querySelector('.gift-draft-note').textContent = draftNote(draft, result);
    const packagingTotal = card.querySelector('.gift-packaging-total');
    if (packagingTotal) packagingTotal.textContent = `Tiền gói quà mỗi bộ · ${price(result.packagingTotal)}`;
    card.querySelector('.gift-draft-total strong').textContent = price(result.total);
    card.querySelector('[data-action="add-cart"]').disabled = Boolean(result.error);
    card.querySelector('.gift-draft-feedback').textContent = messages.get(draft.draftId) ?? '';
  }
}
let activeId = new URLSearchParams(location.search).get('draft');
function render() {
  syncGiftCards();
  const drafts = workspace.drafts;
  const current = drafts.find(d => d.draftId === activeId) ?? drafts.at(-1);
  activeId = current?.draftId;
  editor.replaceChildren();
  document.querySelectorAll('.gift-set-card').forEach((card,i)=>{
    const selected=Boolean(activeId) && recommended[i]?.id===activeId;
    card.classList.toggle('is-selected',selected);
    card.querySelector('button').setAttribute('aria-pressed',String(selected));
  });
  if (recommended.length) editor.append(giftPicker());
  if (drafts.length > 1 && drafts.some(d=>!recommended.some(g=>g.id===d.draftId))) {
    const saved = element('details','gift-saved');
    saved.append(element('summary','','Bộ đã lưu và bản sao'));
    const label = element('label', 'gift-draft-field', 'Mở lại bộ đã lưu');
    const picker = element('select');
    drafts.forEach((d, i) => {
      const option = element('option', '', `Bộ ${i + 1} · ${price(evaluate(d).unitTotal)} / bộ`);
      option.value = d.draftId;
      picker.append(option);
    });
    picker.value = activeId;
    picker.addEventListener('change', () => {
      activeId = picker.value;
      message('#editor-message', '');
      render();
      editor.querySelector('h3')?.focus();
    });
    label.append(picker);
    saved.append(label);
    editor.append(saved);
  }
  if (current) editor.append(renderCard(current));
  if (!workspace.drafts.length) editor.append(element('p','gift-empty-message','Chọn một bộ gợi ý để tùy chỉnh.'));
  editorCartLink.hidden = workspace.drafts.length === 0;
}
function money(input) {
  return Number(input.value.replaceAll('.',''));
}
function moneyField(input) {
  function format(event) {
    if (event?.isComposing) return;
    const raw = input.value;
    const right = raw.slice(input.selectionStart).replace(/\D/g,'').length;
    const digits = raw.replace(/\D/g,'').replace(/^0+(?=\d)/,'').slice(0,15);
    const formatted = digits.replace(/\B(?=(\d{3})+(?!\d))/g,'.');
    if (formatted === raw) return;
    input.value = formatted;
    let pos = formatted.length, remaining = right;
    while (pos && remaining) if (formatted[--pos] !== '.') remaining--;
    input.setSelectionRange(pos,pos);
  }
  format();
  input.addEventListener('beforeinput', e => {
    const p = input.selectionStart;
    if (e.isComposing || p !== input.selectionEnd) return;
    if (e.inputType === 'deleteContentBackward' && input.value[p-1] === '.') input.setSelectionRange(p-2,p);
    if (e.inputType === 'deleteContentForward' && input.value[p] === '.') input.setSelectionRange(p,p+2);
  });
  input.addEventListener('input',format);
  input.addEventListener('compositionend',()=>input.dispatchEvent(new Event('input',{bubbles:true})));
}
function choose(index, scroll = true) {
  const gift = recommended[index];
  if (!gift) return;
  message('#editor-message','');
  let draft = workspace.drafts.find(d=>d.draftId === gift.id);
  // Khi lặp lại cùng yêu cầu, dùng lại bộ chưa chỉnh thay vì sinh thêm bản lưu.
  if (!draft) {
    draft = workspace.drafts.find(d=>!d.copyOfDraftId && !d.copiedFromLineId &&
      d.sourceGiftSetId===customGiftSetId && d.budget===gift.maximum &&
      d.minimumBudget===gift.minimum && d.setQuantity===gift.sets &&
      d.items.length===gift.items.length && d.items.every((item,i)=>
        item.variantId===gift.items[i].variantId && item.quantity===gift.items[i].quantity));
    if (draft) gift.id=draft.draftId;
  }
  if (!draft) {
    draft = createWorkspaceDraft({version:1,budget:gift.maximum,minimumBudget:gift.minimum,
      name:customGiftName,sourceGiftSetId:customGiftSetId,items:gift.items,setQuantity:gift.sets,copiedFromLineId:null});
    gift.id = draft.draftId;
    if (!commit({...workspace,drafts:[...workspace.drafts,draft]})) {
      gift.id = null;
      message('#budget-error','Không lưu được bộ quà. Hãy kiểm tra dung lượng trình duyệt.');
      return;
    }
  }
  activeId = draft.draftId;
  editing.hidden = false;
  render();
  if (scroll) editing.scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
}
function suggestionDraft(gift) {
  return workspace.drafts.find(d => d.draftId === gift.id) ?? {
    ...gift, budget:gift.maximum, minimumBudget:gift.minimum,
    setQuantity:gift.sets, sourceGiftSetId:customGiftSetId
  };
}

// Giữ nguyên thẻ và nút đang có tiêu điểm khi người dùng sửa bộ.
function syncGiftCards() {
  document.querySelectorAll('#gift-set-list .gift-set-card').forEach((card,index) => {
    const gift = recommended[index];
    if (!gift) return;
    const draft = suggestionDraft(gift);
    const result = evaluate(draft);
    const sets = draft.setQuantity;
    card.querySelector('strong').textContent = price(result.total);
    const costs = card.querySelector('small');
    costs.textContent = result.error ? '' : sets + ' bộ · Phí gói quà ' + price(result.packagingTotal * sets);
    const note = card.querySelector('p');
    note.textContent = draftNote(draft,result);
    note.classList.toggle('warn', Boolean(result.error) || result.total >= draft.budget);
    const photos = card.querySelector('.gift-photos');
    const lines = card.querySelector('.gift-lines');
    const items = draft.items.filter(item => !isGiftPackaging(getPurchaseItem(item)));
    const key = JSON.stringify(items.map(i => [i.productId,i.variantId]));
    const changed = photos.dataset.key !== key;
    if (changed) {
      photos.replaceChildren();
      photos.dataset.key = key;
      photos.dataset.count = items.length;
      photos.hidden = !items.length;
    }
    lines.replaceChildren();
    for (const item of items) {
      const product = getPurchaseItem(item);
      if (!product) continue;
      if (changed) photos.append(giftItemPhoto(product,'gift-photo',240));
      const li = element('li');
      const quantity = item.quantity * sets;
      li.append(element('span','',product.name + (quantity > 1 ? ' × ' + quantity : '')),
        element('span','',price(result.error ? null : purchaseItemsTotal([item]) * sets)));
      lines.append(li);
    }
  });
}

function giftPicker() {
  const menu = element('details','gift-picker');
  menu.append(element('summary','','Chọn bộ quà'));
  const list = element('div');
  recommended.forEach((gift,i)=>{
    const d = suggestionDraft(gift);
    const result = evaluate(d);
    const option = button('Bộ gợi ý '+(i+1)+' · '+price(result.total)+(gift.id && gift.id===activeId?' ✓':''),'pick');
    option.append(element('small',result.error || result.total>=d.budget?'warn':'',draftNote(d,result)));
    option.onclick=()=>choose(i,false);
    list.append(option);
  });
  menu.append(list);
  return menu;
}
// Chỉ lưu tiêu chí và mã bản soạn. Giá và tồn kho luôn lấy lại từ danh mục hiện tại.
const returnKey = 'lenly.gift.return';
editor.addEventListener('click', event => {
  if (!event.target.closest('.gift-detail-link')) return;
  try {
    const first = recommended[0];
    if (!first) { sessionStorage.removeItem(returnKey); return; }
    const {minimum,maximum,sets} = first;
    sessionStorage.setItem(returnKey, JSON.stringify({
      activeId, minimum, maximum, sets, page, count:Number(countInput.value),
      links: recommended.map(g=>({id:g.id, key:JSON.stringify(g.items)}))
    }));
  } catch { /* Vẫn có thể mở lại bản soạn qua đường dẫn. */ }
});
function restoreSuggestions() {
  const requested=new URLSearchParams(location.search).get('draft');
  if (!requested || !workspace.drafts.some(d=>d.draftId===requested)) return;
  let state;
  try { state=JSON.parse(sessionStorage.getItem(returnKey)); } catch { return; }
  if (!state || state.activeId!==requested || !Array.isArray(state.links) ||
      ![state.minimum,state.maximum,state.sets,state.count].every(integer) ||
      state.count>6 || !Number.isSafeInteger(state.page) || state.page<0) return;
  minimumInput.value=state.minimum.toLocaleString('vi-VN');
  maximumInput.value=state.maximum.toLocaleString('vi-VN');
  countInput.value=String(state.count);
  recommend(null,state.sets,state);
}
function recommend(event,sets=1,restored=null) {
  event?.preventDefault();
  const minimum=money(minimumInput), maximum=money(maximumInput), count=Number(countInput.value);
  if (!integer(minimum)||!integer(maximum)||minimum>=maximum||!integer(count)||count>6||catalogError) {
    message('#budget-error',catalogError||'Nhập hai mức tiền dương, mức tối đa phải lớn hơn mức tối thiểu.');
    return;
  }
  const groups=giftPackagingGroups.map(([category])=>packagingOptions.filter(p=>p.category===category));
  const all=rankedGifts({minimum,maximum,count,sets},giftVariants,groups);
  if (!all.length) {
    message('#budget-error','Không có bộ phù hợp sau khi dự trù gói quà. Hãy đổi ngân sách hoặc số món.');
    if (!event) message('#editor-message','Chưa tìm được gợi ý phù hợp với số bộ này.');
    return;
  }
  message('#budget-error','');
  message('#recommend-message','');
  page=restored ? restored.page%all.length : event?.submitter===more ? (page+3)%all.length : 0;
  more.hidden=all.length<=3;
  recommended=Array.from({length:Math.min(3,all.length)},(_,i)=>({
    ...all[(page+i)%all.length],minimum,maximum,sets
  }));
  if (restored) {
    for (const gift of recommended) {
      const link=restored.links.find(row=>row?.key===JSON.stringify(gift.items));
      if (link && workspace.drafts.some(d=>d.draftId===link.id)) gift.id=link.id;
    }
  }
  const list=document.querySelector('#gift-set-list');
  list.replaceChildren();
  message('#recommend-description','Tiêu chí ban đầu · '+count+' món mỗi bộ · Tổng cho '+sets+' bộ · Dự trù gói quà tối đa '+price(all[0].reserve)+'/bộ · Tổng dưới '+price(maximum));
  recommended.forEach((gift,index)=>{
    const card=element('article','gift-set-card');
    const header=element('div','gift-set-card-header');
    header.append(element('h3','','Bộ gợi ý '+(index+1)),element('strong'));
    card.append(header,element('div','gift-photos'),element('ul','gift-lines'),
      element('small'),element('p'),button('Tùy chỉnh bộ này','choose-gift'));
    card.onclick=()=>choose(index);
    list.append(card);
  });
  syncGiftCards();
  suggestions.hidden=false;
  if (restored) return;
  choose(0,false);
  suggestions.scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
}
moneyField(minimumInput);
moneyField(maximumInput);
budgetForm.addEventListener('submit',e=>recommend(e));
budgetForm.addEventListener('input',()=>{
  suggestions.hidden=editing.hidden=more.hidden=true;
  message('#budget-error','');
});
document.addEventListener('keydown',e=>{
  const menu=editor.querySelector('.gift-picker[open]');
  if(menu && e.key==='Escape'){
    menu.open=false;
    menu.querySelector('summary').focus();
  }
});
document.addEventListener('click',e=>{
  const menu=editor.querySelector('details');
  if(menu && !menu.contains(e.target)) menu.open=false;
});

function handleFieldChange(event) {
  if (event.isComposing) return;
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
    });
    document.getElementById('gift-'+draftId+'-'+category)?.focus({preventScroll:true});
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
    const value = input.type === 'tel' ? money(input) : Number(input.value);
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
  if (action === 'plus' || action === 'minus') {
    const input = control.parentElement.querySelector('input');
    input.value = Math.max(1,Number(input.value)+(action === 'plus' ? 1 : -1));
    input.dispatchEvent(new Event('input',{bubbles:true}));
    return;
  }
  if(action==='rerank'){
    if(!validVisibleInputs(draftId))return;
    minimumInput.value=(draft.minimumBudget??1).toLocaleString('vi-VN');
    maximumInput.value=draft.budget.toLocaleString('vi-VN');
    recommend(null,draft.setQuantity);
    return;
  }
  if (action === 'add-cart') {
    if (!validVisibleInputs(draftId) || evaluate(draft).error) return;
    const over = evaluate(draft).total - draft.budget;
    if (over >= 0 && !confirm((over ? 'Vượt ngân sách '+price(over) : 'Đã chạm mức tối đa')+'. Vẫn thêm vào giỏ?')) return;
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
    commit(next, 'Đang chỉnh bản sao. Bộ gốc vẫn được lưu.', duplicate.draftId);
  } else if (action === 'remove-draft') {
    if (!window.confirm('Xóa bản nháp này? Các món trong giỏ hàng vẫn được giữ.')) return;
    messages.delete(draftId);
    const next = copy(workspace); next.drafts = next.drafts.filter(item => item.draftId !== draftId);
    commit(next, 'Đã xóa bản nháp.');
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
const requestedDraft = workspace.drafts.some(d => d.draftId === activeId);
restoreSuggestions();
render();
function resumeDraft() {
  const draft = workspace.drafts.find(d => d.draftId === activeId);
  if (!draft) return;
  if (suggestions.hidden) {
    minimumInput.value = (draft.minimumBudget ?? 1).toLocaleString('vi-VN');
    maximumInput.value = draft.budget.toLocaleString('vi-VN');
    const count = draft.items.reduce((sum,item) =>
      isGiftPackaging(getPurchaseItem(item)) ? sum : sum + item.quantity, 0);
    countInput.value = String(Math.min(6, Math.max(1, count)));
    recommend(null, draft.setQuantity, {page:0, links:[]});
    render();
  }
  editing.hidden = false;
  editing.scrollIntoView();
}
if (workspace.drafts.length) {
  if (requestedDraft || location.hash === '#saved-gift') resumeDraft();
}
if (catalogError) message('#budget-error', catalogError);
else {
  const availableProducts = new Set(giftVariants.filter(product => product.stockDemo > 0).map(product => product.id));
  if (availableProducts.size) {
    message('#recommend-message', '');
    recommendButton.disabled = false;
  } else message('#budget-error', 'Hiện chưa có thành phẩm còn hàng để gợi ý.');
}
