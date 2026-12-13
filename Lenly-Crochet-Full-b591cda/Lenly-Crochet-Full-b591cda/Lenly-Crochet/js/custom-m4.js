import { action, api, areaChoices, createForm, field, find, formatMoney, formatTime, getFields, goToPayment,
    labelFor, node, notice } from './m4-ui.js';
import { usesSampleCatalog } from './purchase-catalog.js';

const panel = find('[data-custom]');
const list = find('[data-requests]');
const detail = find('[data-request-detail]');
const target = new URLSearchParams(location.search);
const localDate = date => new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Ho_Chi_Minh'}).format(date);
const endpoint = id => '/custom/requests/' + encodeURIComponent(id);
let viewer;
let areas;
let variants;

async function readImages(files) {
    const images = [...files];
    if (images.length > 3 || images.some(file=>file.size > 5*1024*1024 || !['image/jpeg','image/png','image/webp'].includes(file.type))) {
        throw new Error('Chọn tối đa 3 ảnh JPG, PNG hoặc WebP, mỗi ảnh không quá 5 MB.');
    }
    return Promise.all(images.map(file=>new Promise((resolve,reject)=>{
        const reader = new FileReader();
        reader.onerror = ()=>reject(new Error('Không đọc được ảnh.'));
        reader.onload = ()=>resolve({ mime:file.type, data:reader.result.split(',')[1] });
        reader.readAsDataURL(file);
    })));
}

function requestForm(existing) {
    const form = createForm(async instance=>{
        const data = getFields(instance);
        data.quantity = Number(data.quantity);
        data.images = await readImages(instance.elements.images.files);
        const request = await api(existing ? endpoint(existing.id) + '/revise' : '/custom/requests',data);
        if (!existing) instance.reset();
        await reloadList();
        await openRequest(request.id);
        notice(existing ? 'Đã gửi nội dung bổ sung.' : 'Đã gửi yêu cầu. Theo dõi phản hồi của shop bên dưới.');
    });
    const snapshot = existing?.details;
    const saved = snapshot?.contact;
    const initial = existing?.kind ?? 'F12';
    const kind = field(form,'Hình thức','kind',{ choices:[['F12','Theo mẫu shop (F12)'],['F13','Yêu cầu riêng (F13)']],value:initial });
    if (existing) kind.disabled = true;
    const variant = field(form,'Biến thể mẫu','variantId',{ choices:[['','Chọn màu và kích thước mẫu']],
        value:snapshot?.variant?.id });
    const subject = field(form,'Tên hoặc chủ đề','subject',{ maxlength:120,value:snapshot?.subject });
    const color = field(form,'Màu mong muốn','color',{ maxlength:120,value:snapshot?.color });
    const size = field(form,'Kích thước mong muốn','size',{ maxlength:120,value:snapshot?.size });
    field(form,'Số lượng','quantity',{ type:'number',min:1,max:10,value:existing?.quantity ?? 1,required:'' });
    field(form,'Ghi chú cá nhân hóa','note',{ type:'textarea',maxlength:1000,value:snapshot?.note });
    const images = field(form,'Ảnh tham khảo F13 (tối đa 3)','images',{ type:'file',multiple:'',accept:'image/jpeg,image/png,image/webp' });
    const date = existing?.requested_date?.slice(0,10);
    const minimum = existing ? date : localDate(new Date(Date.now() + 5*86400_000));
    field(form,'Ngày mong muốn nhận','requestedDate',{ type:'date', min:minimum,value:date,required:'' });
    field(form,'Người nhận','recipient',{ value:saved?.recipient ?? viewer.name,required:'',maxlength:100 });
    field(form,'Số điện thoại nhận hàng','phone',{ type:'tel',value:saved?.phone,required:'' });
    field(form,'Khu vực giao','areaId',{ choices:areaChoices(areas),value:existing?.area_id,required:'' });
    field(form,'Địa chỉ cụ thể','address',{ value:saved?.address,minlength:5,maxlength:250,required:'' });
    form.append(action(existing ? 'Gửi nội dung cập nhật' : 'Gửi yêu cầu đặt làm',null,true));

    const update = selected => {
        const f12 = kind.value === 'F12';
        variant.replaceChildren(node('option',f12 ? 'Chọn biến thể được nhận đặt làm' : 'Không dùng mẫu gốc',{value:''}));
        for (const item of variants.filter(item=>!f12 || item.customEnabled)) {
            variant.append(node('option',[item.name,item.color,item.size,formatMoney(item.price)].filter(Boolean).join(' · '),{value:item.id}));
        }
        if (selected) variant.value = selected;
        variant.required = f12;
        for (const item of [subject,color,size,images]) {
            item.parentElement.hidden = f12;
            item.disabled = f12;
        }
        for (const item of [subject,color,size]) item.required = !f12;
    };
    kind.addEventListener('change',()=>update());
    update(snapshot?.variant?.id ?? target.get('variant'));
    return form;
}

function showEvents(targetPanel, events) {
    const history = node('ul');
    for (const event of events) history.append(node('li',
        [formatTime(event.occurred_at),labelFor(event.event),event.details?.note].filter(Boolean).join(' · ')));
    targetPanel.append(node('h3','Lịch sử cập nhật'),history);
}

async function openRequest(id) {
    const value = await api(endpoint(id));
    const { request,quotes,order,events,attachments,refunds } = value;
    detail.hidden = false;
    detail.replaceChildren(node('h2',request.details.subject),node('p',request.kind + ' · ' + labelFor(request.status)),
        node('p','Ngày mong muốn nhận: ' + request.requested_date.slice(0,10)));
    for (const image of attachments) {
        detail.append(node('a','Mở ảnh tham khảo',{ href:'./api/order-flow' + endpoint(id) + '/images/' + image.id,
            target:'_blank',rel:'noopener' }));
    }
    const quote = quotes[0];
    if (quote) {
        const quoteState = quote.status === 'open' && Date.parse(quote.expires_at) <= Date.now() ? 'Đã hết hạn' : labelFor(quote.status);
        detail.append(node('h3','Báo giá v' + quote.version + ' · ' + quoteState),
            node('p','Tiền hàng ' + formatMoney(quote.subtotal) + ' · Ship ' + formatMoney(quote.shipping_fee)
                + ' · Cọc ' + formatMoney(quote.deposit)),
            node('p','Shop dự kiến: ' + quote.promised_date + ' · Hạn báo giá và cọc: ' + formatTime(quote.expires_at)));
        if (quote.snapshot.shopNote) detail.append(node('p',quote.snapshot.shopNote));
        if (request.status === 'quoted' && quote.status === 'open' && Date.parse(quote.expires_at) > Date.now()) {
            for (const [key,caption] of [['accept','Đồng ý báo giá'],['decline','Từ chối báo giá']]) {
                detail.append(action(caption,async ()=>{
                    await api(endpoint(id) + '/decision',{ action:key,version:quote.version });
                    await reloadList();
                    await openRequest(id);
                }));
            }
        }
    }
    if (order) {
        detail.append(node('h3','Đơn đặt làm · ' + labelFor(order.status)),node('p',
            'Shop dự kiến: ' + order.promised_date + ' · ' + labelFor(order.payment_status)),
            node('p','Đã thu ' + formatMoney(order.paid_amount) + ' · Còn phải trả ' + formatMoney(order.remaining)));
        for (const refund of refunds) detail.append(node('p',
            [labelFor(refund.status),formatMoney(refund.amount),refund.method,formatTime(refund.at)].join(' · ')));
        const deposit = order.status === 'awaiting_deposit' && Date.parse(order.expires_at) > Date.now();
        const balance = order.status === 'packed' && order.remaining > 0;
        if (deposit || balance) {
            detail.append(action(deposit ? 'Thanh toán cọc' : 'Thanh toán phần còn lại',()=>{
                return goToPayment({requestId:id,kind:deposit ? 'deposit' : 'balance'},'./custom-m4.html?id=' + id);
            }));
        }
        if (order.status === 'awaiting_deposit') {
            const cancel = createForm(async form=>{
                await api(endpoint(id) + '/cancel',getFields(form));
                await openRequest(id);
            });
            field(cancel,'Lý do hủy','note',{ required:'',maxlength:500 });
            cancel.append(action('Hủy đơn đặt làm',null,true));
            detail.append(cancel);
        }
    } else if (['review','needs_info','quoted'].includes(request.status)) {
        const cancel = createForm(async form=>{
            await api(endpoint(id) + '/cancel',getFields(form));
            await reloadList();
            await openRequest(id);
        });
        field(cancel,'Lý do hủy yêu cầu','note',{required:'',maxlength:500});
        cancel.append(action('Hủy yêu cầu',null,true));
        detail.append(cancel);
    }
    if (['review','needs_info','quoted'].includes(request.status)) {
        const box = node('details');
        box.append(node('summary','Bổ sung hoặc sửa yêu cầu'),requestForm(request));
        detail.append(box);
    }
    showEvents(detail,events);
}

async function reloadList(showEmpty = false) {
    const requests = await api('/custom/requests');
    list.hidden = !showEmpty && !requests.length;
    list.replaceChildren(node('h2','Yêu cầu của tôi'));
    if (!requests.length) list.append(node('p','Chưa có yêu cầu đặt làm.'));
    for (const item of requests) list.append(action(
        [item.subject,item.kind,labelFor(item.order_status ?? item.status)].join(' · '),()=>openRequest(item.id)));
}

async function start() {
    const [{ acceptsNewRequests }, account] = await Promise.all([
        api('/custom/config'),
        api('/account').catch(error=>{ if (error.status !== 401) throw error; return null; }),
    ]);
    viewer = account;
    const webRequest = panel.closest('details');
    webRequest.hidden = !acceptsNewRequests;
    if (acceptsNewRequests && (target.has('variant') || location.hash === '#yeu-cau-tren-web')) webRequest.open = true;
    if (!viewer) {
        if (!acceptsNewRequests) return;
        panel.append(node('p','Đăng nhập để gửi yêu cầu trên web, xem báo giá và theo dõi tiến độ.'),
            node('a','Đăng nhập hoặc đăng ký',{ href:'./account-m4.html?returnTo=custom-m4.html%23yeu-cau-tren-web' }));
        return;
    }
    await reloadList(acceptsNewRequests);
    if (acceptsNewRequests || !list.hidden || target.has('id')) {
        [variants,areas] = await Promise.all([api('/custom/templates'),api('/shipping-areas?method=sandbox')]);
    }
    if (acceptsNewRequests) panel.append(node('h2','Gửi yêu cầu'),requestForm());
    if (target.has('id')) await openRequest(target.get('id'));
}

if (!usesSampleCatalog()) start().catch(error=>notice(error.message,true));
