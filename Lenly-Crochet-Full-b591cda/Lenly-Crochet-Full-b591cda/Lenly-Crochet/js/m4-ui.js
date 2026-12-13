const root = new URL('../api/order-flow', import.meta.url).href;
export const find = selector => document.querySelector(selector);
const money = new Intl.NumberFormat('vi-VN');
export const formatMoney = amount => money.format(Number(amount)) + ' đ';
export const formatTime = (value,timeZone) => value && Number.isFinite(Date.parse(value))
    ? new Date(value).toLocaleString('vi-VN',{timeZone}) : '—';
export const statuses = {
    review:'Chờ shop xem xét', needs_info:'Cần bổ sung thông tin', rejected:'Bị từ chối',
    quoted:'Đã gửi báo giá', declined:'Đã từ chối báo giá', accepted:'Đã chấp nhận báo giá',
    awaiting_deposit:'Chờ đặt cọc', queued:'Chờ sản xuất', crafting:'Đang móc len',
    packed:'Đóng gói', shipping:'Đang giao', delivery_failed:'Giao thất bại', completed:'Hoàn thành',
    cancelled:'Đã hủy', pending:'Chờ xác nhận', confirmed:'Đã xác nhận', preparing:'Đang chuẩn bị',
    awaiting_payment:'Chờ thanh toán', expired:'Đã hết hạn', unpaid:'Chưa thanh toán', deposited:'Đã đặt cọc',
    paid:'Đã thanh toán đủ', processing:'Đang xử lý', refund_pending:'Chờ hoàn tiền',
    refunded:'Đã hoàn tiền', refunding:'Đang hoàn tiền', refund_failed:'Hoàn tiền thất bại', payment_failed:'Thanh toán thất bại',
    submitted:'Đã gửi yêu cầu', revised:'Đã bổ sung', rescheduled:'Đổi ngày dự kiến',
    redelivery:'Giao lại', late_payment:'Thanh toán đến muộn', deposit_paid:'Đã nhận tiền cọc',
    open:'Còn hiệu lực', superseded:'Đã thay thế', return_stock:'Đã nhận và kiểm tra hàng hoàn',
};
export const labelFor = value => statuses[value] ?? value ?? '—';

export function node(tag, text, attrs = {}) {
    const item = document.createElement(tag);
    if (text != null) item.textContent = text;
    for (const [key,value] of Object.entries(attrs)) item.setAttribute(key,value);
    return item;
}

export function notice(text = '', error = false) {
    const status = find('[data-message]');
    status.textContent = text;
    status.dataset.error = String(error);
}

export async function api(path, data) {
    const response = await fetch(root + path, {
        cache:'no-store',
        ...(data === undefined ? {} : { method:'POST',headers:{ 'Content-Type':'application/json' },body:JSON.stringify(data) }),
    });
    let payload;
    try { payload = await response.json(); } catch { throw new Error('Hãy mở trang trên bản Lenly có máy chủ Express.'); }
    if (!response.ok) {
        const error = new Error(payload.error?.message ?? 'Không xử lý được yêu cầu.');
        error.status = response.status;
        throw error;
    }
    return payload.data;
}

export function action(label, handler, submit = false) {
    const button = node('button',label,{ type:submit ? 'submit' : 'button', class:'button button-primary' });
    if (!submit) button.addEventListener('click', () => run(button,handler));
    return button;
}

async function run(button, work) {
    if (button?.disabled) return;
    if (button) button.disabled = true;
    notice();
    try { await work(); }
    catch (error) { notice(error.message,true); }
    finally { if (button) button.disabled = false; }
}

export function createForm(handler) {
    const form = node('form',null,{ class:'order-fields' });
    form.addEventListener('submit', event => {
        event.preventDefault();
        const button = event.submitter;
        run(button, () => handler(form,button));
    });
    return form;
}

export function field(form, label, name, opts = {}) {
    const { type = 'text', value, choices, ...attrs } = opts;
    const container = node('label',label);
    const input = node(choices ? 'select' : type === 'textarea' ? 'textarea' : 'input',null,{ name, ...attrs });
    if (choices) {
        for (const [id, caption] of choices) input.append(node('option',caption,{ value:id }));
    } else if (type !== 'textarea') input.type = type;
    if (type === 'checkbox') input.checked = Boolean(value);
    else if (value !== undefined && value !== null) input.value = value;
    container.append(input);
    form.append(container);
    return input;
}

export const getFields = form => Object.fromEntries(new FormData(form));
export function safeAccountRedirect(path) {
    const allowed = ['custom-m4.html', 'custom-m4.html#yeu-cau-tren-web'];
    if (allowed.includes(path) || /^checkout\.html(?:\?[^#]*)?$/.test(path ?? '')
        || /^payment-m4\.html\?id=[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(path ?? '')
        || /^pages\/product-reviews\.html\?id=[A-Z]{2}-[0-9]{3}(&order=LENLY-[A-F0-9]{16})?$/.test(path ?? '')) {
        return './' + path;
    }
    return null;
}

export function areaChoices(areas) {
    return [['','Chọn vùng giao'],...areas.map(a=>[a.id,[a.province,a.district,a.ward].join(' · ')])];
}

export async function goToPayment(body, back) {
    const payment = await api('/payments/start',body);
    sessionStorage.setItem('lenly-payment-return',back);
    location.assign(payment.url);
}
