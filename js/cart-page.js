import { getGiftCopyName } from './gift-names.js';
import { isGiftPackaging } from './gift-packaging.js';
import { renderGiftAddOns } from './gift-add-ons.js';
import {
    addSingle,
    getCart,
    setSingleQuantity,
    setGiftQuantity,
    removeCartLine,
    getCartSummary,
    updateCartBadge
} from './cart.js';

import { formatPrice } from './product-utils.js';
import { saleAmount } from './promotion-price.js';
import {
    fetchPurchaseCatalog, getPurchaseItem, purchaseItemsTotal, usePurchaseCatalog, usesSampleCatalog,
} from './purchase-catalog.js';
import { appendGiftWorkspaceDraft } from './storage.js';
import { gramsPerYarnUnit, isMeasuredYarn, minMeasuredYarnGrams, minMeasuredYarnUnits, yarnRollGrams } from './yarn.js';

const cartLinesElement =
    document.querySelector('[data-cart-lines]');

const emptyElement =
    document.querySelector('[data-cart-empty]');

const summaryElement =
    document.querySelector('[data-cart-summary]');

const messageElement =
    document.querySelector('[data-cart-message]');

const totalQuantityElement =
    document.querySelector('[data-cart-total-quantity]');

const totalSetsElement =
    document.querySelector('[data-cart-total-sets]');

const totalAmountElement =
    document.querySelector('[data-cart-total-amount]');
const giftAddOns = document.querySelector('[data-gift-add-ons]');
let catalog = [];

const htmlEntities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escapeHtml = value => String(value).replace(/[&<>"']/g, character => htmlEntities[character]);

function createSingleCartLine(line) {
    const product = getPurchaseItem(line);
    const article = document.createElement('article');

    article.className = 'cart-line cart-line--single';
    article.dataset.lineId = line.lineId;

    if (!product) {
        article.textContent = `Món ${line.variantId ?? line.productId} không còn bán.`;
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.dataset.cartAction = 'remove';
        remove.textContent = 'Xóa';
        article.append(remove);
        return article;
    }

    const lineAmount = saleAmount(product.price * line.quantity, product.promotionPercent);
    const measured = isMeasuredYarn(product);
    const roll = yarnRollGrams(product.variantId);
    const quantityLabel = measured ? `${line.quantity * gramsPerYarnUnit} g` : roll ? `${line.quantity} cuộn` : line.quantity;
    const unitPriceLabel = measured ? `${formatPrice(saleAmount(product.price * minMeasuredYarnUnits, product.promotionPercent))} / ${minMeasuredYarnGrams} g`
        : formatPrice(saleAmount(product.price, product.promotionPercent)) + (roll ? ' / cuộn' : '');

    article.innerHTML = `
        <img
            class="cart-line__image"
            src="./${escapeHtml(product.image)}"
            alt="${escapeHtml(product.name)}"
        >

        <div class="cart-line__information">
            <p class="cart-line__type">
                ${measured ? 'Len theo định lượng' : 'Sản phẩm mua lẻ'}
            </p>

            <h2>${escapeHtml(product.name)}</h2>
            <p>${escapeHtml(product.variantName)}</p>

            <p>
                Đơn giá:
                ${unitPriceLabel}
            </p>

            <div class="cart-line__quantity">
                <button
                    type="button"
                    data-cart-action="decrease-single"
                    ${measured && line.quantity <= minMeasuredYarnUnits ? 'disabled' : ''}
                >
                    −
                </button>

                <span>${quantityLabel}</span>

                <button
                    type="button"
                    data-cart-action="increase-single"
                >
                    +
                </button>
            </div>

            ${measured && line.quantity < minMeasuredYarnUnits ? `<p>Tăng lên tối thiểu ${minMeasuredYarnGrams} g để đặt hàng.</p>` : ''}

            <p>
                Thành tiền:
                <strong>
                    ${formatPrice(lineAmount)}
                </strong>
            </p>

            <button
                type="button"
                data-cart-action="remove"
            >
                Xóa
            </button>
        </div>
    `;

    return article;
}

function createGiftCartLine(line) {
    const article = document.createElement('article');

    article.className = 'cart-line cart-line--gift';
    article.dataset.lineId = line.lineId;

    const hasAllItems = line.items.every(getPurchaseItem);
    const hasPackaging = line.items.some(item => isGiftPackaging(getPurchaseItem(item)));
    const unitAmount = hasAllItems ? purchaseItemsTotal(line.items) : null;
    const unitPrice = unitAmount === null ? 'Cần chỉnh lại bộ quà' : formatPrice(unitAmount);
    const total = unitAmount === null ? 'Chưa tính được'
        : formatPrice(purchaseItemsTotal(line.items.map(item => ({ ...item, quantity: item.quantity * line.setQuantity }))));

    const itemsHtml = line.items
        .map((item) => {
            const product = getPurchaseItem(item);

            if (!product) {
                return `
                    <li>
                        Món ${escapeHtml(item.variantId ?? item.productId)} không còn bán.
                    </li>
                `;
            }

            return `
                <li class="cart-gift-item">
                    <img
                        src="./${escapeHtml(product.image)}"
                        alt="${escapeHtml(product.name)}"
                    >

                    <span>
                        ${escapeHtml(product.name)} · ${escapeHtml(product.variantName)}
                        × ${item.quantity}
                    </span>
                </li>
            `;
        })
        .join('');

    article.innerHTML = `
        <div class="cart-line__information">
            <p class="cart-line__type">
                Bộ quà
            </p>

            <h2>${escapeHtml(line.name)}</h2>
            ${hasPackaging ? '' : '<p>Gói cơ bản miễn phí cho từng bộ.</p>'}

            <p>
                Ngân sách đã chọn:
                ${formatPrice(line.budget)}
            </p>

            <ul class="cart-gift-items">
                ${itemsHtml}
            </ul>

            <p>
                Giá một bộ:
                ${unitPrice}
            </p>

            <div class="cart-line__quantity">
                <button
                    type="button"
                    data-cart-action="decrease-gift"
                >
                    −
                </button>

                <span>${line.setQuantity}</span>

                <button
                    type="button"
                    data-cart-action="increase-gift"
                >
                    +
                </button>
            </div>

            <p>
                Thành tiền:
                <strong>
                    ${total}
                </strong>
            </p>

            <button
    type="button"
    class="cart-line__copy"
    data-cart-action="copy-gift"
>
    Nhân bản để chỉnh riêng
</button>

<button
    type="button"
    data-cart-action="remove"
>
    Xóa bộ quà
</button>
        </div>
    `;

    return article;
}
function renderCartPage() {
    const cart = getCart();
    const summary = getCartSummary();
    const isEmpty = cart.lines.length === 0;

    /*
     * Xóa nội dung cũ trước khi hiển thị lại.
     */
    cartLinesElement.replaceChildren();

    /*
     * Duyệt qua từng dòng trong giỏ hàng.
     * Bước này đang hiển thị sản phẩm mua lẻ.
     */
    for (const line of cart.lines) {
    if (line.type === 'single') {
        cartLinesElement.append(
            createSingleCartLine(line)
        );

        continue;
    }

    if (line.type === 'gift') {
        cartLinesElement.append(
            createGiftCartLine(line)
        );
    }
}

    /*
     * Hiện thông báo giỏ trống khi không có dòng nào.
     */
    emptyElement.hidden = !isEmpty;
    summaryElement.hidden = isEmpty;

    /*
     * Cập nhật phần tổng giỏ hàng.
     */
    totalQuantityElement.textContent =
        String(summary.totalQuantity);

    totalSetsElement.textContent =
        String(summary.totalSets);

    totalAmountElement.textContent =
        summary.totalAmount === null ? 'Cần cập nhật giỏ' : formatPrice(summary.totalAmount);

    /*
     * Cập nhật số trên biểu tượng giỏ hàng.
     */
    updateCartBadge();
    renderGiftAddOns(giftAddOns, cart.lines, catalog, (productId, variantId) => {
        showCartResult(addSingle(productId, 1, variantId));
        messageElement.focus();
    });
}

/*
 * Hiển thị giỏ hàng khi trang vừa mở.
 */
function showCartResult(result) {
    messageElement.textContent = result.message;

    if (!result.ok) {
        messageElement.dataset.status = 'error';
        return;
    }

    messageElement.dataset.status = 'success';
    renderCartPage();
}

function handleCartClick(event) {
    const button = event.target.closest(
        '[data-cart-action]'
    );

    if (!button) {
        return;
    }

    const article = button.closest('[data-line-id]');

    if (!article) {
        return;
    }

    const lineId = article.dataset.lineId;
    const action = button.dataset.cartAction;

    const line = getCart().lines.find(
        (cartLine) => cartLine.lineId === lineId
    );

    if (!line) {
        messageElement.textContent =
            'Không tìm thấy sản phẩm trong giỏ.';

        messageElement.dataset.status = 'error';
        return;
    }

    let result;
    if (action === 'increase-single') {
        result = setSingleQuantity(
            lineId,
            line.quantity + 1
        );
    }

    if (action === 'decrease-single') {
        if (line.quantity === 1) {
            messageElement.textContent = 'Bạn có thể nhấn Xóa để bỏ dòng này khỏi giỏ.';

            messageElement.dataset.status = 'error';
            return;
        }

        result = setSingleQuantity(
            lineId,
            line.quantity - 1
        );
    }

    if (action === 'increase-gift') {
        result = setGiftQuantity(
            lineId,
            line.setQuantity + 1
        );
    }

    if (action === 'decrease-gift') {
        if (line.setQuantity === 1) {
            messageElement.textContent =
                'Số bộ tối thiểu là 1. Bạn có thể nhấn Xóa bộ quà.';

            messageElement.dataset.status = 'error';
            return;
        }

        result = setGiftQuantity(
            lineId,
            line.setQuantity - 1
        );
    }

    if (action === 'copy-gift') {
    if (line.type !== 'gift') {
        messageElement.textContent =
            'Chỉ có thể nhân bản bộ quà.';

        messageElement.dataset.status = 'error';
        return;
    }

    result = appendGiftWorkspaceDraft({
        version: 1,
        budget: line.budget,
        minimumBudget: line.minimumBudget,
        sourceGiftSetId: line.giftSetId,
        name: getGiftCopyName(line.name),
        items: line.items.map(item => ({ ...item })),
        setQuantity: 1,
        copiedFromLineId: line.lineId
    });

    if (!result.ok) {
        showCartResult(result);
        return;
    }

    window.location.href = 'gift-builder.html#saved-gift';
    return;
}
    if (action === 'remove') {
        result = removeCartLine(lineId);
    }

    if (result) {
        showCartResult(result);
    }
}

try {
    catalog = await fetchPurchaseCatalog();
    usePurchaseCatalog(catalog);
    if (usesSampleCatalog()) {
        const checkoutLink = summaryElement.querySelector('a[href="./checkout.html"]');
        const note = document.createElement('p');
        note.textContent = 'Để đặt hàng, hãy mở Lenly trên bản có máy chủ Express.';
        checkoutLink.replaceWith(note);
    }
    cartLinesElement.addEventListener('click', handleCartClick);
    renderCartPage();
} catch (error) {
    summaryElement.hidden = true;
    messageElement.textContent = error.message;
    messageElement.dataset.status = 'error';
}
