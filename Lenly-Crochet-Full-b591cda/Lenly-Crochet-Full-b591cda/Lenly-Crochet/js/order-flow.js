import { getCart, removePurchasedLines } from './cart.js';
import { formatPrice } from './product-utils.js';
import { getPurchaseItem, purchasePricing, usePurchaseCatalog } from './purchase-catalog.js';
import { saleAmount } from './promotion-price.js';
import { isGiftPackaging } from './gift-packaging.js';
import { provinceChoices, streetAddress } from './delivery-address.js';
import { readBuyNowItems } from './buy-now.js';
import { goToPayment } from './m4-ui.js';
import { formatOrderYarn, gramsPerYarnUnit, isMeasuredYarn, isYarn, maxYarnUnits,
    minMeasuredYarnGrams, minMeasuredYarnUnits, yarnRollGrams, yarnUnits } from './yarn.js';

const find = selector => document.querySelector(selector);
const message = find('[data-message]');
const statuses = {
    pending: 'Chờ xác nhận', confirmed: 'Đã xác nhận', expired: 'Đã hủy do quá hạn',
    awaiting_payment: 'Chờ thanh toán', preparing: 'Đang chuẩn bị hàng', shipping: 'Đang giao',
    delivery_failed: 'Giao hàng thất bại', completed: 'Hoàn thành', cancelled: 'Đã hủy',
};
const paymentLabels = {
    unpaid: 'Chưa thanh toán', processing: 'Đang xử lý', payment_failed: 'Thanh toán thất bại',
    paid: 'Đã thanh toán', refund_pending: 'Chờ hoàn tiền', refunding:'Đang hoàn tiền', refunded: 'Đã hoàn tiền', refund_failed: 'Hoàn tiền thất bại',
};

function node(tag, text) {
    const element = document.createElement(tag);
    if (text != null) element.textContent = text;
    return element;
}

function show(text = '', error = false) {
    message.textContent = text;
    message.dataset.error = String(error);
}

async function api(path, body) {
    const response = await fetch(path, {
        cache: 'no-store',
        headers: body === undefined ? { Accept: 'application/json' } : {
            Accept: 'application/json', 'Content-Type': 'application/json',
        },
        ...(body === undefined ? {} : { method: 'POST', body: JSON.stringify(body) }),
    });
    let payload;
    try { payload = await response.json(); } catch {
        throw new Error('Hãy mở trang này trên bản Lenly có máy chủ Express đang chạy.');
    }
    if (!response.ok) {
        const error = new Error(payload.error?.message ?? 'Không thể xử lý yêu cầu lúc này.');
        error.status = response.status;
        error.code = payload.error?.code;
        throw error;
    }
    return payload.data;
}

function totals(element, data) {
    const money = amount => Number.isFinite(amount) ? formatPrice(amount) : '—';
    element.replaceChildren();
    for (const [label, text] of [
        ['Tiền hàng', money(data.subtotal)],
        ...(data.productDiscount ? [['Khuyến mãi', '-' + formatPrice(data.productDiscount)]] : []),
        ...(data.voucherDiscount ? [['Voucher', '-' + formatPrice(data.voucherDiscount)]] : []),
        ['Phí giao', money(data.shippingFee)],
        ...(data.redeliveryFee ? [['Phí giao lại', formatPrice(data.redeliveryFee)]] : []),
        ['Tổng thanh toán', money(data.total)],
    ]) {
        element.append(node('dt', label), node('dd', text));
    }
    element.hidden = false;
}

function fillOrder(element, order, onlineLabel = 'Thanh toán trực tuyến') {
    const list = node('ul');
    list.className = 'order-data';
    for (const item of order.singleItems ?? order.items) {
        list.append(node('li', formatOrderYarn(item)
            ?? `${item.productName} · ${item.variantName} × ${item.quantity} · ${formatPrice(item.unitPrice)} / món`));
    }
    for (const gift of order.giftSets ?? []) {
        const row = node('li');
        row.append(node('strong', `${gift.name} × ${gift.setQuantity} bộ · ${formatPrice(gift.unitPrice)}/bộ`));
        const parts = node('ul');
        for (const item of gift.items) {
            parts.append(node('li', `${item.productName} · ${item.variantName} × ${item.quantity}/bộ · ${formatPrice(item.unitPrice)}/món`));
        }
        row.append(parts);
        if (!gift.hasPackaging) row.append(node('p', 'Gói cơ bản miễn phí cho từng bộ.'));
        list.append(row);
    }
    const prices = node('dl');
    prices.className = 'order-totals';
    totals(prices, order);
    element.replaceChildren(
        node('p', `Mã đơn ${order.code}`),
        node('p', [statuses[order.status], order.paymentMethod === 'sandbox' ? onlineLabel : 'COD',
            paymentLabels[order.paymentStatus]].filter(Boolean).join(' · ')),
        list,
        prices,
    );
    if (order.phoneSuffix) element.append(node('p', `Điện thoại •••${order.phoneSuffix}`));
    for (const refund of order.refunds ?? []) {
        element.append(node('p',[paymentLabels[refund.status],formatPrice(refund.amount),refund.method].join(' · ')));
    }
}

function paymentButton(element, order, contact, back, label = 'Tiếp tục thanh toán') {
    if (order.status !== 'awaiting_payment') return;
    const button = node('button', label);
    button.type = 'button';
    button.className = 'button button-primary';
    button.addEventListener('click', async () => {
        button.disabled = true;
        try {
            await goToPayment({ kind: 'ready', code: order.code, contact },back);
        } catch (error) {
            show(error.message, true);
            button.disabled = false;
        }
    });
    element.append(button);
}

async function checkout() {
    const form = find('[data-checkout]');
    const quoteArea = find('[data-quote]');
    const quoteStatus = find('[data-quote-status]');
    const retryQuote = find('[data-quote-retry]');
    const button = find('[data-checkout-action]');
    function redirectToLogin() {
        form.hidden = true;
        const query = new URLSearchParams({ returnTo: 'checkout.html' + location.search });
        location.replace('./account-m4.html?' + query);
    }
    const account = await api('./api/order-flow/account').catch(error => {
        if (error.status !== 401) throw error;
        redirectToLogin();
        return null;
    });
    if (!account) return;
    if (account.role !== 'customer') {
        location.replace('./admin-m4.html');
        return;
    }
    window.addEventListener('pageshow', event => {
        if (event.persisted) location.reload();
    });
    const params = new URLSearchParams(location.search);
    const legacyProduct = params.get('product');
    const direct = params.has('item') || Boolean(legacyProduct);
    const cart = direct ? [] : getCart().lines;
    if (!direct && !cart.length) {
        show('Giỏ đang trống. Chọn sản phẩm để tiếp tục.');
        return;
    }
    const [catalog, areas, payment] = await Promise.all([
        api('./api/products'), api('./api/order-flow/shipping-areas?method=sandbox&level=province'),
        api('./api/order-flow/payments/config').catch(() => null),
    ]);
    usePurchaseCatalog(catalog);
    const cartLines = params.has('item') ? readBuyNowItems(params)
        : legacyProduct ? [{ productId: legacyProduct, quantity: 1 }] : cart;
    if (!cartLines) {
        show('Lựa chọn mua ngay không còn hợp lệ. Hãy chọn lại sản phẩm.', true);
        return;
    }
    const usingDemo = payment?.provider === 'demo' && payment.enabled;
    const usingVnpay = payment?.provider === 'vnpay' && payment.enabled;
    const onlineOption = find('[data-online-payment]');
    onlineOption.disabled = !usingDemo && !usingVnpay;
    onlineOption.textContent = usingDemo ? 'Thanh toán thử nghiệm (mô phỏng local)' : 'VNPay Sandbox';
    find('[data-vnpay-unavailable]').hidden = !usingDemo;
    const paymentNote = find('#payment-mode-note');
    paymentNote.hidden = Boolean(usingVnpay);
    paymentNote.textContent = usingDemo
        ? 'Bạn có thể thử luồng thanh toán bằng mô phỏng local. VNPay Sandbox cần cấu hình cổng và địa chỉ HTTPS nhận kết quả.'
        : 'VNPay Sandbox chưa được cấu hình. Bạn có thể chọn thanh toán khi giao hàng.';
    if (!areas.length) {
        show('Shop chưa cấu hình khu vực giao COD.', true);
        return;
    }
    const areaSelect = form.elements.areaId;
    const areasById = new Map(areas.map(area => [area.id, area]));
    for (const [id, label] of provinceChoices(areas)) {
        areaSelect.add(new Option(label, id));
    }
    const shippingHint = find('[data-shipping-hint]');
    const saved = form.elements.savedAddress;
    const savedAddresses = new Map();
    const canShip = area => Boolean(area) && (form.elements.paymentMethod.value === 'sandbox' || area.codEnabled);
    const updateShippingHint = () => {
        const area = areasById.get(areaSelect.value);
        shippingHint.hidden = !area;
        shippingHint.textContent = area
            ? `Phí giao tiêu chuẩn ${formatPrice(area.baseFee)}. Miễn phí từ ${formatPrice(300000)} tiền hàng sau giảm.`
            : '';
    };
    const updateAreas = () => {
        for (const option of areaSelect.options) {
            option.disabled = Boolean(option.value) && !canShip(areasById.get(option.value));
        }
        for (const option of saved.options) {
            option.disabled = Boolean(option.value) && !canShip(savedAddresses.get(option.value)?.area);
        }
        if (areaSelect.selectedOptions[0]?.disabled) areaSelect.value = '';
        if (saved.selectedOptions[0]?.disabled) saved.value = '';
        updateShippingHint();
    };
    const addressFields = ['recipient', 'phone', 'areaId', 'address'];
    function useSavedAddress() {
        const entry = savedAddresses.get(saved.value);
        if (entry) {
            form.elements.recipient.value = entry.address.recipient;
            form.elements.phone.value = entry.address.phone;
            form.elements.address.value = streetAddress(entry.address);
            areaSelect.value = entry.area.id;
        } else {
            for (const key of addressFields) form.elements[key].value = '';
        }
        updateShippingHint();
    }
    form.elements.email.value = account.email;
    form.elements.email.readOnly = true;
    form.elements.recipient.value = account.name;
    form.elements.phone.value = account.phone ?? '';
    const addresses = await api('./api/order-flow/account/addresses').catch(error => {
        if (error.status !== 401) throw error;
        redirectToLogin();
        return null;
    });
    if (!addresses) return;
    find('[data-saved-address]').hidden = false;
    for (const address of addresses) {
        const area = areasById.get(address.area_id) ?? areas.find(item => item.province === address.province);
        const id = String(address.id);
        const label = [address.recipient, address.address, address.province].filter(Boolean).join(' · ');
        savedAddresses.set(id, { address, area });
        const option = new Option(area ? label : label + ' · Chưa hỗ trợ', id);
        saved.append(option);
    }
    const firstSaved = [...savedAddresses].find(([, entry]) => canShip(entry.area));
    if (firstSaved) {
        saved.value = firstSaved[0];
        useSavedAddress();
    }
    saved.addEventListener('change', () => {
        useSavedAddress();
        scheduleQuote();
    });
    for (const key of addressFields) {
        form.elements[key].addEventListener('input', () => { saved.value = ''; });
    }
    updateAreas();
    areaSelect.addEventListener('change', updateShippingHint);
    const products = new Map(catalog.map(product => [product.id, product]));
    const controls = [];
    const gifts = [];
    const giftItems = [];
    let giftPriceKnown = true;
    for (const line of cartLines) {
        if (line.type === 'gift') {
            const block = node('div');
            block.className = 'order-line';
            block.append(node('h3', `${line.name} × ${line.setQuantity} bộ`));
            const parts = node('ul');
            const items = line.items.map(item => {
                const product = getPurchaseItem(item);
                if (product) giftItems.push({
                    productId: product.id, variantId: product.variantId, quantity: item.quantity * line.setQuantity,
                });
                else giftPriceKnown = false;
                const variantId = item.variantId ?? product?.variantId ?? item.productId + '-DEFAULT';
                const name = product ? `${product.name} · ${product.variantName}` : variantId;
                parts.append(node('li', `${name} × ${item.quantity}/bộ`));
                return { variantId, quantity: item.quantity };
            });
            block.append(parts);
            if (!line.items.some(item => isGiftPackaging(getPurchaseItem(item)))) {
                block.append(node('p', 'Gói cơ bản miễn phí cho từng bộ.'));
            }
            block.append(node('p', 'Bạn có thể chỉnh số bộ trong giỏ hàng.'));
            find('[data-lines]').append(block);
            gifts.push({ giftSetId: line.giftSetId, setQuantity: line.setQuantity, items });
            continue;
        }
        const product = products.get(line.productId);
        const roll = isYarn(product) && (Boolean(legacyProduct) || Boolean(yarnRollGrams(line.variantId)));
        const gramsInput = !roll && isMeasuredYarn(getPurchaseItem(line));
        const variants = (product?.variants ?? []).filter(variant => !isYarn(product)
            || (roll ? yarnRollGrams(variant.id) : variant.name === 'Phần 5 g'));
        if (direct && !variants.some(variant => variant.stockQuantity > 0)) {
            show(`Sản phẩm ${line.productId} đang hết hàng hoặc ngừng bán. Vui lòng quay lại kiểm tra giỏ.`, true);
            return;
        }
        const block = node('div');
        block.className = 'order-line';
        const label = node('label', 'Biến thể');
        const select = node('select');
        select.required = true;
        const preferredId = line.variantId ?? (variants.find(variant => variant.id === line.productId + '-DEFAULT' && variant.stockQuantity)
            ?? variants.find(variant => variant.stockQuantity > 0) ?? variants[0])?.id ?? line.productId + '-DEFAULT';
        for (const variant of variants) {
            const price = saleAmount(variant.price * (gramsInput ? minMeasuredYarnUnits : 1), product.promotionPercent);
            const unitPrice = gramsInput ? `${formatPrice(price)}/${minMeasuredYarnGrams} g`
                : formatPrice(price) + (roll ? '/cuộn' : '');
            const description = [variant.name, variant.color, variant.size, unitPrice].filter(Boolean).join(' · ');
            const option = node('option', variant.stockQuantity ? description : `${description} · Hết hàng`);
            option.value = variant.id;
            option.disabled = variant.id !== preferredId && !variant.stockQuantity;
            select.append(option);
        }
        if (!variants.some(variant => variant.id === preferredId)) {
            const unavailable = node('option', `${preferredId} không còn bán`);
            unavailable.value = preferredId;
            select.prepend(unavailable);
        }
        select.value = preferredId;
        label.append(select);
        const quantityLabel = node('label', roll ? 'Số cuộn' : gramsInput ? 'Khối lượng (g)' : 'Số lượng');
        const quantity = node('input');
        quantity.type = 'number';
        quantity.min = gramsInput ? String(minMeasuredYarnGrams) : '1';
        quantity.max = String(gramsInput ? maxYarnUnits * gramsPerYarnUnit : 99);
        quantity.step = gramsInput ? String(gramsPerYarnUnit) : '1';
        quantity.required = true;
        quantity.value = gramsInput ? line.quantity * gramsPerYarnUnit : line.quantity;
        quantityLabel.append(quantity);
        block.append(node('h3', product?.name ?? line.productId), label, quantityLabel);
        if (gramsInput) block.append(node('p', `Mua tối thiểu ${minMeasuredYarnGrams} g mỗi màu.`));
        find('[data-lines]').append(block);
        controls.push({ select, quantity, gramsInput, variants, productId: line.productId });
    }
    form.hidden = false;
    let formVersion = 0;
    let timer;
    let currentQuote;
    let inFlight;
    let attempt;
    let submitting = false;

    function selection() {
        const items = controls.map(({ select, quantity, gramsInput }) => ({
            variantId: select.value,
            quantity: gramsInput ? yarnUnits(Number(quantity.value)) : Number(quantity.value),
        }));
        return { items, ...(gifts.length ? { gifts } : {}) };
    }

    function quoteInput() {
        return {
            areaId: areaSelect.value,
            voucherCode: form.elements.voucherCode.value,
            paymentMethod: form.elements.paymentMethod.value,
            ...selection(),
        };
    }

    function reportQuote(version, input) {
        if (currentQuote?.version === version) return Promise.resolve(currentQuote.data);
        if (inFlight?.version === version) return inFlight.promise;
        clearTimeout(timer);
        const promise = api('./api/order-flow/cod/quote', input).then(data => {
            if (version !== formVersion) return null;
            currentQuote = { version, data };
            totals(quoteArea, data);
            quoteStatus.textContent = '';
            button.disabled = submitting;
            return data;
        }).catch(error => {
            if (version === formVersion) {
                if (error.status === 401) {
                    redirectToLogin();
                    return null;
                }
                quoteStatus.textContent = error.message;
                quoteStatus.dataset.error = 'true';
                retryQuote.hidden = false;
            }
            return null;
        }).finally(() => {
            if (inFlight?.version === version) inFlight = undefined;
        });
        inFlight = { version, promise };
        return promise;
    }

    function scheduleQuote() {
        const version = ++formVersion;
        clearTimeout(timer);
        currentQuote = undefined;
        const input = quoteInput();
        const validItems = controls.every(({ select, quantity, variants }) =>
            quantity.validity.valid && variants.some(variant => variant.id === select.value));
        const estimate = validItems && giftPriceKnown ? purchasePricing([
            ...giftItems,
            ...input.items.map((item, index) => ({ ...item, productId: controls[index].productId })),
        ]) : {};
        totals(quoteArea, estimate);
        quoteStatus.dataset.error = 'false';
        const ready = Boolean(input.areaId) && validItems && giftPriceKnown;
        button.disabled = true;
        retryQuote.hidden = true;
        quoteStatus.textContent = !validItems || !giftPriceKnown ? 'Hãy kiểm tra các món trong giỏ hàng.'
            : !input.areaId ? 'Chọn tỉnh/thành phố để tính phí giao.' : 'Đang cập nhật tổng tiền…';
        button.textContent = input.paymentMethod === 'cod'
            ? 'Thanh toán khi giao hàng (COD)'
            : usingVnpay ? 'Đặt đơn qua VNPay Sandbox' : 'Đặt đơn thử';
        if (ready) timer = setTimeout(() => reportQuote(version, input), 220);
    }

    form.addEventListener('input', event => {
        const target = event.target;
        if (target === form.elements.paymentMethod) updateAreas();
        if (target === areaSelect || target === form.elements.voucherCode || target === form.elements.paymentMethod
            || target.closest('[data-lines]')) scheduleQuote();
    });
    retryQuote.addEventListener('click', scheduleQuote);
    scheduleQuote();
    form.addEventListener('submit', async event => {
        event.preventDefault();
        if (submitting || button.disabled) return;
        submitting = true;
        button.disabled = true;
        show('');
        const fields = Object.fromEntries(new FormData(form));
        const input = quoteInput();
        const version = formVersion;
        try {
            form.inert = true;
            const quote = await reportQuote(version, input);
            if (!quote || version !== formVersion) return;
            const body = { ...fields, ...input, quoteVersion: quote.quoteVersion };
            const key = JSON.stringify(body);
            if (attempt?.key !== key) attempt = { key, requestKey: crypto.randomUUID() };
            const order = await api('./api/order-flow/cod/orders', {
                ...body, requestKey: attempt.requestKey,
            });
            const updatedCart = direct ? null : removePurchasedLines(cart);
            form.hidden = true;
            find('[data-order-result]').hidden = false;
            fillOrder(find('[data-result-content]'), order, onlineOption.textContent);
            const orderUrl = './account-m4.html#don-' + encodeURIComponent(order.code);
            paymentButton(find('[data-result-content]'), order, fields.email, orderUrl,
                usingVnpay ? 'Mở VNPay Sandbox' : 'Mở thanh toán thử nghiệm');
            find('[data-account-order-link]').href = orderUrl;
            show(updatedCart?.ok === false
                ? 'Đơn đã được tạo. Giỏ trên máy chưa lưu được thay đổi.'
                : 'Bạn có thể xem trạng thái đơn trong Tài khoản.');
        } catch (error) {
            if (error.status === 401) {
                redirectToLogin();
                return;
            }
            if (error.status === 409 || error.code === 'VOUCHER_INVALID') scheduleQuote();
            show(error.message, true);
        } finally {
            form.inert = false;
            submitting = false;
            button.disabled = !currentQuote;
        }
    });
}

function tracking() {
    const form = find('[data-lookup]');
    const result = find('[data-order-result]');
    const button = form.querySelector('button');
    form.elements.code.value = new URLSearchParams(location.search).get('code') ?? '';
    form.addEventListener('submit', async event => {
        event.preventDefault();
        button.disabled = true;
        result.hidden = true;
        show('');
        try {
            const fields = Object.fromEntries(new FormData(form));
            const order = await api('./api/order-flow/cod/lookup', fields);
            fillOrder(find('[data-result-content]'), order);
            paymentButton(find('[data-result-content]'), order, fields.contact, './track-order.html?code=' + encodeURIComponent(order.code));
            if (['awaiting_payment','pending'].includes(order.status)) {
                const cancel = node('form');
                cancel.className = 'order-fields';
                const label = node('label','Lý do hủy đơn');
                const reason = node('input');
                reason.required = true;
                reason.maxLength = 500;
                const cancelButton = node('button','Gửi yêu cầu hủy');
                cancelButton.className = 'button button-primary';
                label.append(reason);
                cancel.append(label,cancelButton);
                cancel.addEventListener('submit', async event => {
                    event.preventDefault();
                    cancelButton.disabled = true;
                    try {
                        await api('./api/order-flow/cod/cancel',{ ...fields,reason:reason.value });
                        form.requestSubmit();
                    } catch (error) {
                        show(error.message,true);
                    } finally {
                        cancelButton.disabled = false;
                    }
                });
                find('[data-result-content]').append(cancel);
            }
            result.hidden = false;
        } catch (error) {
            show(error.message, true);
        } finally {
            button.disabled = false;
        }
    });
    button.disabled = false;
}

async function admin() {
    const login = find('[data-admin-login]');
    const section = find('[data-admin-section]');
    const detail = find('[data-admin-detail]');
    const confirm = find('[data-confirm-order]');
    let selected;

    function showLogin() {
        login.hidden = false;
        section.hidden = true;
        detail.hidden = true;
    }

    async function reload() {
        const orders = await api('./api/order-flow/admin/orders');
        const list = find('[data-admin-list]');
        list.replaceChildren();
        login.hidden = true;
        section.hidden = false;
        if (!orders.length) list.append(node('p', 'Chưa có đơn COD.'));
        for (const order of orders) {
            const row = node('div');
            row.className = 'order-line';
            row.append(node('p', `${order.code} · ${order.recipient} · ${formatPrice(order.total)}`));
            row.append(node('p', `${statuses[order.status]}${order.needsReminder ? ' · Đang chờ quá 24 giờ' : ''}`));
            const button = node('button', 'Xem đơn');
            button.className = 'button button-secondary';
            button.type = 'button';
            button.addEventListener('click', () => openOrder(order.code).catch(handleError));
            row.append(button);
            list.append(row);
        }
    }

    async function openOrder(code) {
        const order = await api('./api/order-flow/admin/orders/' + encodeURIComponent(code));
        selected = order.code;
        const content = detail.querySelector('[data-result-content]');
        fillOrder(content, order);
        content.append(node('p', `${order.recipient} · ${order.phone} · ${order.email}`));
        content.append(node('p', [order.address, order.ward, order.district, order.province].filter(Boolean).join(', ')));
        confirm.hidden = order.status !== 'pending';
        detail.hidden = false;
    }

    function handleError(error) {
        if (error.status === 401) showLogin();
        show(error.message, true);
    }

    login.addEventListener('submit', async event => {
        event.preventDefault();
        const button = login.querySelector('button');
        button.disabled = true;
        try {
            await api('./api/order-flow/admin/login', { password: login.elements.password.value });
            login.reset();
            show('');
            await reload();
        } catch (error) {
            handleError(error);
        } finally {
            button.disabled = false;
        }
    });
    confirm.addEventListener('click', async () => {
        const code = selected;
        confirm.disabled = true;
        try {
            await api('./api/order-flow/admin/orders/' + encodeURIComponent(code) + '/confirm', {});
            await reload();
            if (selected === code) await openOrder(code);
            show('Đã xác nhận đơn ' + code + '.');
        } catch (error) {
            handleError(error);
        } finally {
            confirm.disabled = false;
        }
    });
    find('[data-logout]').addEventListener('click', async () => {
        try {
            await api('./api/order-flow/admin/logout', {});
            show('');
            showLogin();
        } catch (error) {
            handleError(error);
        }
    });
    try {
        await reload();
    } catch (error) {
        if (error.status === 401) showLogin();
        else throw error;
    }
}

const pages = { checkout, tracking, admin };
Promise.resolve(pages[document.body.dataset.orderPage]?.()).catch(error => show(error.message, true));
