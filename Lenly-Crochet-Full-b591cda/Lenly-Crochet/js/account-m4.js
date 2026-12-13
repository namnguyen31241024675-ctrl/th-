import { action, api, createForm, field, find, formatMoney, formatTime, getFields, goToPayment, labelFor, node, notice } from './m4-ui.js';
import { readViewedProductIds, renderRecentlyViewed } from './product-shelf.js';
import { fetchPurchaseData } from './purchase-catalog.js';
import { productReviewUrl } from './product-reviews.js';
import { updateAccountShortcut } from './account-shortcut.js';
import { formatOrderYarn } from './yarn.js';
import { provinceChoices, streetAddress } from './delivery-address.js';
import { renderAuthCard } from './account-auth.js';

const guestPanel = find('[data-account-guest]');
const dashboard = find('[data-account-dashboard]');
const profile = find('[data-account-profile]');
const addressPanel = find('[data-addresses]');
const history = find('[data-history]');
const returnTo = new URLSearchParams(location.search).get('returnTo');
const orderColumns = [
    ['code', 'Đơn hàng'], ['date', 'Ngày'], ['address', 'Địa chỉ'], ['total', 'Tổng tiền'],
    ['status', 'Trạng thái'], ['payment', 'Thanh toán'], ['review', 'Đánh giá'],
];
let loadVersion = 0;

function showAccountPanel() {
    if (dashboard.hidden) return;
    const panels = [...dashboard.querySelectorAll('[data-account-panel]')];
    const targetId = location.hash.slice(1);
    const orderTarget = /^don-LENLY-[A-F0-9]{16}$/.test(targetId);
    const order = orderTarget ? document.getElementById(targetId) : null;
    const active = orderTarget ? panels.find(panel => panel.id === 'lich-su-don')
        : panels.find(panel => panel.id === targetId) ?? panels[0];
    for (const panel of panels) panel.hidden = panel !== active;
    for (const link of dashboard.querySelectorAll('[data-account-navigation] a')) {
        if (link.hash === '#' + active.id) link.setAttribute('aria-current', 'location');
        else link.removeAttribute('aria-current');
    }
    if (order) {
        const button = order.querySelector('[aria-controls]');
        const details = document.getElementById(button.getAttribute('aria-controls'));
        details.hidden = false;
        button.setAttribute('aria-expanded', 'true');
        order.scrollIntoView({ block: 'nearest' });
    }
}

function renderPasswordForm() {
    const form = createForm(async instance => {
        const { currentPassword, newPassword, repeatPassword } = getFields(instance);
        if (newPassword !== repeatPassword) throw new Error('Hai lần nhập mật khẩu mới chưa khớp.');
        await api('/account/password', { currentPassword, newPassword });
        instance.reset();
        notice('Đã đổi mật khẩu.');
    });
    field(form, 'Mật khẩu hiện tại', 'currentPassword', { type: 'password', required: '', maxlength: 128, autocomplete: 'current-password' });
    const options = { type: 'password', required: '', minlength: 10, maxlength: 128, autocomplete: 'new-password' };
    field(form, 'Mật khẩu mới', 'newPassword', options);
    field(form, 'Nhập lại mật khẩu mới', 'repeatPassword', options);
    form.append(action('Lưu mật khẩu', null, true));
    find('[data-account-password]').replaceChildren(form);
}

function renderOrderDetails(order) {
    const list = node('ul', null, { class: 'order-data' });
    for (const item of order.items) {
        const variant = item.variantName === 'Mặc định' ? '' : item.variantName;
        const text = formatOrderYarn(item) ?? [item.productName, variant, '× ' + item.quantity].filter(Boolean).join(' · ');
        list.append(node('li', text));
    }
    const cell = node('td', null, { colspan: orderColumns.length, role: 'cell' });
    cell.append(list);
    if (order.status === 'awaiting_payment' && order.paymentMethod === 'sandbox' && Date.parse(order.expiresAt) > Date.now()) {
        cell.append(action('Tiếp tục thanh toán',()=>goToPayment({kind:'ready',code:order.code},'./account-m4.html#don-' + order.code)));
    }
    if (['pending', 'awaiting_payment'].includes(order.status)) {
        const form = createForm(async instance => {
            await api('/account/orders/' + encodeURIComponent(order.code) + '/cancel', getFields(instance));
            await reload();
        });
        field(form, 'Lý do hủy', 'reason', { required: '', maxlength: 500 });
        form.append(action('Hủy đơn', null, true));
        cell.append(form);
    }
    const row = node('tr', null, {
        id: 'chi-tiet-' + order.code, class: 'account-order-details', role: 'row', hidden: '',
    });
    row.append(cell);
    return row;
}

function renderOrderHistory(orders) {
    const table = node('table', null, { class: 'account-order-table', role: 'table', 'aria-labelledby': 'account-orders-title' });
    const head = node('thead', null, { role: 'rowgroup' });
    const headings = node('tr', null, { role: 'row' });
    for (const [key, label] of orderColumns) {
        headings.append(node('th', label, { id: 'order-column-' + key, scope: 'col', role: 'columnheader' }));
    }
    head.append(headings);
    table.append(head);
    if (!orders.length) {
        const body = node('tbody', null, { role: 'rowgroup' });
        const empty = node('tr', null, { role: 'row' });
        empty.append(node('td', 'Chưa có đơn mua hàng.', {
            colspan: orderColumns.length, class: 'account-orders-empty', role: 'cell',
        }));
        body.append(empty);
        table.append(body);
    }
    for (const order of orders) {
        const details = renderOrderDetails(order);
        const entry = node('tbody', null, { class: 'account-order-entry', role: 'rowgroup' });
        const row = node('tr', null, {
            id: 'don-' + order.code, class: 'account-order-summary', role: 'row',
        });
        const codeCell = node('td');
        const expand = node('button', order.code, {
            type: 'button', class: 'account-order-toggle', 'aria-expanded': 'false', 'aria-controls': details.id,
        });
        expand.addEventListener('click', () => {
            details.hidden = !details.hidden;
            expand.setAttribute('aria-expanded', String(!details.hidden));
        });
        codeCell.append(expand);
        const reviewCell = node('td');
        const products = order.reviewProducts ?? [];
        if (products.length) {
            const links = node('ul', null, { class: 'account-review-links' });
            for (const product of products) {
                const item = node('li');
                item.append(node('a', (product.reviewed ? 'Xem đánh giá' : 'Viết đánh giá') + ' · ' + product.name, {
                    href: productReviewUrl(product.id, order.code), class: 'detail-review-link',
                }));
                links.append(item);
            }
            reviewCell.append(links);
        } else {
            reviewCell.textContent = ['pending', 'confirmed', 'preparing', 'shipping', 'awaiting_payment', 'delivery_failed']
                .includes(order.status) ? 'Sau khi giao hàng' : '—';
        }
        const cells = [codeCell, node('td', formatTime(order.createdAt)),
            node('td', order.deliveryAddress || '—'), node('td', formatMoney(order.total)),
            node('td', order.status === 'completed' ? 'Đã giao' : labelFor(order.status)),
            node('td', labelFor(order.paymentStatus)), reviewCell];
        for (const [index, [key, label]] of orderColumns.entries()) {
            const cell = cells[index];
            cell.dataset.orderColumn = key;
            cell.setAttribute('role', 'cell');
            cell.setAttribute('headers', 'order-column-' + key);
            cell.prepend(node('span', label, { class: 'account-order-label', 'aria-hidden': 'true' }));
            row.append(cell);
        }
        entry.append(row, details);
        table.append(entry);
    }
    history.replaceChildren(table);
}

async function reload() {
    const version = ++loadVersion;
    const current = await api('/account').catch(error=>{ if (error.status !== 401) throw error; return null; });
    if (version !== loadVersion) return;
    updateAccountShortcut(current);
    find('[data-account-admin]').hidden = current?.role !== 'admin';
    find('[data-account-title]').hidden = !current;
    guestPanel.hidden = Boolean(current);
    dashboard.hidden = !current;
    if (!current) {
        history.replaceChildren();
        addressPanel.replaceChildren();
        profile.replaceChildren();
        find('[data-account-password]').replaceChildren();
        renderAuthCard(guestPanel, { returnTo, onLogin: reload });
        return;
    }
    guestPanel.replaceChildren();
    find('[data-account-greeting]').textContent = 'Xin chào, ' + current.name;
    const edit = createForm(async form => {
        await api('/account/profile',getFields(form));
        notice('Đã lưu hồ sơ.');
        await reload();
    });
    field(edit,'Họ tên','name',{ value:current.name,required:'',maxlength:100 });
    field(edit, 'Email đăng ký', 'emailDisplay', { value: current.email, type: 'email', readonly: '' });
    if (current.phone) field(edit, 'Số điện thoại', 'phoneDisplay', { value: current.phone, type: 'tel', disabled: '' });
    edit.append(action('Lưu tên',null,true));
    profile.replaceChildren(edit);
    renderPasswordForm();
    showAccountPanel();

    const [addresses,areas,orders] = await Promise.all([
        api('/account/addresses'),api('/shipping-areas?method=sandbox&level=province'),api('/account/orders'),
    ]);
    if (version !== loadVersion) return;
    const addressForm = createForm(async form => {
        await api('/account/addresses',getFields(form));
        await reload();
    });
    field(addressForm,'Họ và tên','recipient',{ value:current.name,required:'',maxlength:100,autocomplete:'name' });
    field(addressForm,'Số điện thoại','phone',{ type:'tel',value:current.phone,required:'',maxlength:24,autocomplete:'tel' });
    field(addressForm,'Tỉnh/Thành phố','areaId',{ choices:provinceChoices(areas),required:'',autocomplete:'address-level1' });
    field(addressForm,'Địa chỉ','address',{ required:'',minlength:5,maxlength:250,autocomplete:'street-address',
        placeholder:'Số nhà, tên đường và thông tin chỉ đường' });
    addressForm.append(action('Thêm địa chỉ',null,true));
    const addAddress = node('details', null, { class: 'account-order' });
    addAddress.append(node('summary', 'Thêm địa chỉ'), addressForm);
    addressPanel.replaceChildren(addAddress);
    find('[data-address-tab]').textContent = `Sổ địa chỉ (${addresses.length})`;
    for (const address of addresses) {
        const box = node('div',null,{ class:'order-line' });
        box.append(node('p',[address.recipient,address.phone,streetAddress(address),address.province].filter(Boolean).join(' · ')),
            action('Xóa địa chỉ',async ()=>{
                await api('/account/addresses/remove',{ id:address.id });
                await reload();
            }));
        addressPanel.append(box);
    }
    renderOrderHistory(orders);
    showAccountPanel();
}

reload().catch(error=>notice(error.message,true));
window.addEventListener('hashchange', showAccountPanel);
find('[data-account-signout]').addEventListener('click', async event => {
    const button = event.currentTarget;
    button.disabled = true;
    try {
        await api('/account/logout', {});
        window.history.replaceState(null, '', location.pathname + location.search);
        await reload();
        notice('Đã đăng xuất.');
    } catch (error) {
        notice(error.message, true);
    } finally {
        button.disabled = false;
    }
});
if (readViewedProductIds().length) {
    fetchPurchaseData('./api/products').then(catalog => renderRecentlyViewed(catalog)).catch(() => {});
}
