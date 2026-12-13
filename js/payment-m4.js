import { action, api, find, formatMoney, goToPayment, labelFor, node, notice } from './m4-ui.js';

const panel = find('[data-payment]');
const title = find('[data-payment-title]');
const root = new URL('../',import.meta.url);
const params = new URLSearchParams(location.search);
const rawRef = params.get('id') ?? params.get('vnp_TxnRef') ?? '';
const compact = rawRef.match(/^([a-f0-9]{8})([a-f0-9]{4})([a-f0-9]{4})([a-f0-9]{4})([a-f0-9]{12})$/i);
const id = compact ? compact.slice(1).join('-') : rawRef;
const ticket = params.get('ticket');
const savedBack = sessionStorage.getItem('lenly-payment-return') ?? '';
const legacyBack = /^\.\/(?:track-order|custom-m4)\.html(?:\?[^#]*)?$/.test(savedBack) ? savedBack : null;
const orderHistory = './account-m4.html#lich-su-don';
const resultPath = 'payment-m4.html?id=' + encodeURIComponent(id);
const resultUrl = new URL(resultPath,root);
const statuses = {
    paid:['Thanh toán thành công','Lenly đã ghi nhận thanh toán. Bạn có thể theo dõi đơn trong tài khoản.'],
    pending:['Đang chờ xác nhận thanh toán','Lenly đang chờ kết quả từ cổng thanh toán. Bạn có thể kiểm tra lại sau ít phút.'],
    failed:['Thanh toán thất bại','Giao dịch này chưa thanh toán thành công.'],
    cancelled:['Thanh toán đã hủy','Giao dịch này đã được hủy.'],
    expired:['Phiên thanh toán đã hết hạn','Phiên thanh toán này đã hết hiệu lực.'],
};

function setTitle(text) {
    title.textContent = text;
    document.title = text + ' | Lenly';
}

function link(text, href, style = 'primary') {
    return node('a',text,{href:new URL(href,root).href,class:'button button-' + style});
}

function renderResult(data) {
    let [heading, description] = statuses[data.status];
    const refund = data.refundStatus ?? (data.status === 'paid' && data.orderPaymentStatus.startsWith('refund')
        ? data.orderPaymentStatus : null);
    if (refund) {
        heading = 'Hoàn tiền giao dịch';
        description = 'Trạng thái hoàn tiền hiện tại: ' + labelFor(refund) + '.';
    }
    setTitle(heading);
    const orderUrl = './account-m4.html#don-' + encodeURIComponent(data.code);
    const details = node('dl',null,{class:'order-totals payment-details'});
    for (const [label,value] of [
        ['Mã đơn',data.code],['Số tiền giao dịch',formatMoney(data.amount)],
        ['Phương thức',data.provider === 'demo' ? 'Thanh toán thử nghiệm' : 'VNPay Sandbox'],
        ['Trạng thái đơn',labelFor(data.orderStatus)],
    ]) details.append(node('dt',label),node('dd',value));
    const actions = node('div',null,{class:'order-actions payment-actions'});
    actions.append(link('Xem đơn hàng của bạn',orderUrl));
    if (data.canRetry) actions.append(action('Thử thanh toán lại',()=>goToPayment({kind:'ready',code:data.code},orderUrl)));
    if (data.status === 'pending') actions.append(action('Kiểm tra lại',loadResult));
    panel.replaceChildren(node('p',description),details,actions);
}

async function loadResult() {
    try {
        const data = await api('/payments/result?id=' + encodeURIComponent(id));
        renderResult(data);
    } catch (error) {
        if ((error.status === 401 || error.status === 404) && legacyBack) {
            location.replace(new URL(legacyBack,root).href);
            return;
        }
        const signIn = new URL('account-m4.html',root);
        signIn.searchParams.set('returnTo',resultPath);
        const expiredSession = error.status === 401;
        setTitle('Kết quả thanh toán');
        panel.replaceChildren(node('p',expiredSession ? 'Đăng nhập để xem kết quả giao dịch của bạn.' : error.message),
            expiredSession ? link('Đăng nhập',signIn) : link('Xem đơn hàng của bạn',orderHistory));
    }
}

if (params.has('id') && id && ticket) {
    setTitle('Thanh toán thử nghiệm');
    const actions = node('div',null,{class:'order-actions payment-actions'});
    for (const [outcome,text] of [['paid','Mô phỏng thành công'],['failed','Mô phỏng thất bại'],['cancelled','Mô phỏng hủy giao dịch']]) {
        actions.append(action(text,async ()=>{
            const buttons = actions.querySelectorAll('button');
            for (const button of buttons) button.disabled = true;
            try {
                await api('/payments/demo',{id,ticket,outcome});
                location.replace(resultUrl.href);
            } catch (error) {
                for (const button of buttons) button.disabled = false;
                throw error;
            }
        }));
    }
    panel.append(node('p','Đây là chế độ giả lập phục vụ kiểm thử. Không nhập thông tin thẻ hay chuyển tiền.'),
        actions,link(legacyBack ? 'Quay lại đơn' : 'Xem đơn hàng của bạn',legacyBack ?? orderHistory,'secondary'));
} else if (id) {
    if (params.has('vnp_TxnRef')) history.replaceState(null,'',resultUrl.href);
    panel.append(node('p','Đang kiểm tra kết quả thanh toán…'));
    loadResult().catch(error=>notice(error.message,true));
} else {
    panel.append(node('p','Bạn có thể xem trạng thái thanh toán trong tài khoản.'),
        link('Xem đơn hàng của bạn',orderHistory));
}
