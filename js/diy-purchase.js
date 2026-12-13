import { addSingleItems } from './cart.js';
import { formatPrice } from './product-utils.js';
import { getPurchaseItem, usesSampleCatalog } from './purchase-catalog.js';
import { diyRecipes } from './diy-recipes.js';
import { gramsPerYarnUnit, isMeasuredYarn, minMeasuredYarnUnits } from './yarn.js';
import { buyNowUrl } from './buy-now.js';
import { saleAmount } from './promotion-price.js';

const tools = [
    { productId: 'VT-005', quantity: 1, fallback: 'Kim móc 2,5 mm' },
    { productId: 'VT-006', quantity: 1, fallback: 'Kim khâu len đầu tù' },
    { productId: 'VT-007', quantity: 1, fallback: 'Móc đánh dấu mũi' },
];

function materialQuantity(item) {
    return isMeasuredYarn(item.product) ? Math.max(item.quantity, minMeasuredYarnUnits) : item.quantity;
}

export function materialPhoto(product) {
    const image = document.createElement('img');
    image.className = 'material-photo';
    image.alt = '';
    image.loading = 'lazy';
    image.decoding = 'async';
    const id = product.id ?? product.productId;
    const local = /^(VT|GQ)-\d{3}$/.test(id) ? 'images/product-' + id.toLowerCase() + '.png' : '';
    const src = product.image && !product.image.endsWith('/logo.png') ? product.image : local;
    if (src) image.src = src;
    else image.hidden = true;
    image.onerror = () => {
        if (local && image.getAttribute('src') !== local) image.src = local;
        else image.hidden = true;
    };
    return image;
}

function makeMaterialOption(item) {
    const product = item.product;
    const measured = isMeasuredYarn(product);
    const purchaseQuantity = materialQuantity(item);
    const label = document.createElement('label');
    label.className = 'diy-material-option';
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.disabled = !product || product.stockDemo < purchaseQuantity;
    checkbox.checked = !checkbox.disabled;

    const details = document.createElement('span');
    const name = document.createElement('strong');
    name.textContent = product?.name ?? item.fallback;
    const portion = document.createElement('small');
    const purchaseAmount = measured
        ? `${purchaseQuantity * gramsPerYarnUnit} g`
        : `${purchaseQuantity} × ${product?.saleUnit ?? 'đơn vị'}`;
    const amountLabel = purchaseQuantity > item.quantity
        ? `Mua ${purchaseAmount} · Mẫu cần ${item.quantity * gramsPerYarnUnit} g` : purchaseAmount;
    portion.textContent = [amountLabel, item.usage].filter(Boolean).join(' · ');
    const stock = document.createElement('small');
    const stockLabel = measured ? `${product.stockDemo * gramsPerYarnUnit} g` : `${product?.stockDemo} đơn vị`;
    stock.textContent = product ? `Tồn kho ${stockLabel}` : 'Tạm hết hàng';
    if (product && checkbox.disabled) stock.textContent += ' · Không đủ cho mẫu';
    details.append(name, portion, stock);

    const amount = product ? saleAmount(product.price * purchaseQuantity, product.promotionPercent) : 0;
    const price = document.createElement('span');
    price.className = 'diy-material-price';
    price.textContent = product ? formatPrice(amount) : '';
    label.append(checkbox, materialPhoto(product ?? item), details, price);
    return { label, checkbox, amount, item, purchaseQuantity, variantId: product?.variantId };
}

export function getDiyPurchase(productId) {
    const recipe = diyRecipes[productId];
    if (!recipe) return null;
    const materials = recipe.materials.map(([productId, quantity, usage]) => ({
        productId, quantity, usage, product: getPurchaseItem({ productId }),
    }));
    return materials.every(item => item.product) ? { recipe, materials } : null;
}

export function getDefaultMaterials(productId) {
    const purchase = getDiyPurchase(productId);
    if (!purchase) return null;
    const materials = purchase.materials.map(item => ({ ...item, quantity: materialQuantity(item) }));
    return {
        available: materials.every(({ product, quantity }) => product.stockDemo >= quantity),
        price: materials.reduce((total, { product, quantity }) =>
            total + saleAmount(product.price * quantity, product.promotionPercent), 0),
        items: materials.map(({ product, quantity }) => ({ productId: product.id, variantId: product.variantId, quantity })),
    };
}

export function initializeDiyPurchase(finishedProduct, initialMode = 'finished') {
    const purchase = getDiyPurchase(finishedProduct.id);
    if (!purchase) return;
    const { recipe, materials } = purchase;
    const suggestedTools = tools.slice(0, recipe.marker ? tools.length : 2).map(item => ({
        ...item, product: getPurchaseItem(item),
    }));
    const groups = [
        { title: 'Len và phụ liệu', items: materials },
        { title: 'Dụng cụ tùy chọn', items: suggestedTools },
    ];

    const options = document.querySelector('[data-diy-purchase-options]');
    const finishedForm = document.getElementById('add-to-cart-form');
    const form = document.getElementById('diy-materials-form');
    const list = form.querySelector('[data-diy-materials-list]');
    const total = form.querySelector('[data-diy-total]');
    const submitButtons = [...form.querySelectorAll('button[type="submit"]')];
    if (usesSampleCatalog()) form.querySelector('[data-diy-buy-now]').hidden = true;
    const feedback = form.querySelector('[data-diy-feedback]');
    const cartLink = form.querySelector('[data-diy-cart-link]');
    const stockNote = form.querySelector('[data-diy-stock-note]');
    const modeButtons = [...options.querySelectorAll('[data-diy-mode]')];
    const rows = [];

    form.querySelector('h3').textContent = `Tự móc mẫu ${finishedProduct.name}`;
    form.querySelector('[data-diy-instructions]').textContent =
        `Danh sách cho ${recipe.unit ?? 'một mẫu'}. Bỏ chọn những món bạn đã có.`;
    for (const group of groups) {
        const fieldset = document.createElement('fieldset');
        const legend = document.createElement('legend');
        legend.textContent = group.title;
        fieldset.append(legend);
        for (const item of group.items) {
            const row = makeMaterialOption(item);
            fieldset.append(row.label);
            rows.push(row);
        }
        list.append(fieldset);
    }

    const selectedRows = () => rows.filter(row => row.checkbox.checked && !row.checkbox.disabled);
    function updateSelection() {
        const selected = selectedRows();
        total.value = formatPrice(selected.reduce((sum, row) => sum + row.amount, 0));
        for (const button of submitButtons) button.disabled = selected.length === 0;
        stockNote.hidden = rows.slice(0, materials.length).every(row => !row.checkbox.disabled);
    }

    const colors = (recipe.colors ?? []).map(productId => getPurchaseItem({ productId })).filter(Boolean);
    if (colors.length > 0) {
        const colorLabel = form.querySelector('[data-diy-color]');
        const colorSelect = colorLabel.querySelector('select');
        const yarnChoices = [materials[0].product, ...colors];
        for (const yarn of yarnChoices) {
            colorSelect.add(new Option(yarn.color || yarn.name, yarn.id));
        }
        colorLabel.hidden = false;
        colorSelect.addEventListener('change', () => {
            const yarn = yarnChoices.find(product => product.id === colorSelect.value);
            const nextRow = makeMaterialOption({ ...materials[0], productId: yarn.id, product: yarn });
            nextRow.checkbox.checked = rows[0].checkbox.checked && !nextRow.checkbox.disabled;
            rows[0].label.replaceWith(nextRow.label);
            rows[0] = nextRow;
        });
    }

    function showMode(mode) {
        const showMaterials = mode === 'materials';
        finishedForm.hidden = showMaterials;
        form.hidden = !showMaterials;
        for (const option of modeButtons) {
            option.setAttribute('aria-pressed', String(option.dataset.diyMode === mode));
        }
    }

    for (const button of modeButtons) {
        button.addEventListener('click', () => showMode(button.dataset.diyMode));
    }
    form.addEventListener('change', () => {
        feedback.hidden = true;
        cartLink.hidden = true;
        updateSelection();
    });
    form.addEventListener('submit', event => {
        event.preventDefault();
        const items = selectedRows().map(({ item, variantId, purchaseQuantity }) => ({
            productId: item.productId, variantId, quantity: purchaseQuantity,
        }));
        if (event.submitter?.hasAttribute('data-diy-buy-now')) {
            if (items.length) location.assign(buyNowUrl(items));
            return;
        }
        const result = addSingleItems(items);
        feedback.textContent = result.message;
        feedback.classList.toggle('success', result.ok);
        feedback.classList.toggle('error', !result.ok);
        feedback.hidden = false;
        cartLink.hidden = !result.ok;
    });
    updateSelection();
    showMode(initialMode);
    options.hidden = false;
}
