import { action, api, createForm, field, find, formatMoney, formatTime, getFields, labelFor, node, notice } from './m4-ui.js';
import { formatOrderYarn } from './yarn.js';

const login = find('[data-admin-login]');
const menu = find('[data-admin-sections]');
const panel = find('[data-admin-work]');
const layout = find('[data-admin-layout]');
const menuToggle = find('[data-admin-menu-toggle]');
const signout = find('[data-admin-signout]');
const sections = {
    dashboard:'Tổng quan', orders:'Đơn hàng', custom:'Hồ sơ đặt làm cũ', categories:'Danh mục',
    products:'Sản phẩm', variants:'Biến thể và tồn', gifts:'Mẫu bộ quà', vouchers:'Voucher',
    promotions:'Khuyến mãi', shipping:'Phí giao', users:'Người dùng', refunds:'Hoàn tiền',
};
const menuGroups = [
    ['Bán hàng',['dashboard','orders','refunds','custom']],
    ['Hàng hóa',['products','categories','variants','gifts']],
    ['Cửa hàng',['vouchers','promotions','shipping','users']],
];
const labels = {
    id:'Mã', name:'Tên', categoryId:'Mã danh mục', description:'Mô tả', image:'Đường dẫn ảnh',
    material:'Chất liệu', displayOrder:'Thứ tự', customEnabled:'Nhận đặt làm', isActive:'Đang bật',
    productId:'Mã sản phẩm', color:'Màu', size:'Kích thước', price:'Giá', stock:'Số lượng thực tế',
    code:'Mã voucher', kind:'Loại voucher', amount:'Mức giảm', minimum:'Tiền hàng tối thiểu',
    maxUses:'Số lượt tối đa', maxDiscount:'Số tiền giảm tối đa', startsAt:'Bắt đầu', endsAt:'Hết hạn',
    returnOnCustomerCancel:'Trả lượt khi khách tự hủy', percent:'Phần trăm',
    combinable:'Kết hợp voucher', role:'Quyền người dùng',
};
const numeric = new Set(['displayOrder','price','stock','amount','minimum','maxUses','maxDiscount','percent']);
const checks = new Set(['customEnabled','isActive','returnOnCustomerCancel','combinable']);
const definitions = {
    categories:['id','name'], products:['id','categoryId','name','description','image','material','displayOrder','customEnabled','isActive'],
    variants:['id','productId','name','color','size','price','stock','isActive'], gifts:['id','name','isActive'],
    vouchers:['code','kind','amount','minimum','maxUses','maxDiscount','categoryId','productId','startsAt','endsAt','returnOnCustomerCancel','isActive'],
    promotions:['productId','percent','startsAt','endsAt','combinable','isActive'],
    users:['role','isActive'],
};
const required = new Set(['id','name','description','categoryId','image','displayOrder','productId','price','stock','code','amount','maxUses','percent']);
const removableRecords = {
    categories:['danh mục', row => row.name],
    products:['sản phẩm', row => row.name],
    promotions:['khuyến mãi', row => `${row.product_id} · giảm ${row.percent}%`],
};
const choices = {
    kind:[['fixed','Số tiền cố định'],['percent','Phần trăm']],
    role:[['customer','Khách hàng'],['admin','Quản trị']],
};
const sourceName = key => key.replace(/[A-Z]/g, char=>'_' + char.toLowerCase());
const sectionPath = section => '/admin/manage/' + section;
const ordersPath = code => '/admin/orders/' + encodeURIComponent(code);
const customPath = id => '/admin/custom/' + encodeURIComponent(id);
const readyStatuses = ['awaiting_payment','pending','confirmed','preparing','shipping','delivery_failed','completed','cancelled','expired'];
const orderStatusLabel = status => status === 'completed' ? 'Đã giao' : labelFor(status);
let onlineCustomEnabled = false;
let showCustomHistory = false;
let orderFilters = {};
let browseVersion = 0;

function orderStatusTable(readyCounts) {
    const table = node('table', null, { class:'admin-status-table' });
    const head = node('thead');
    const headers = node('tr');
    for (const label of ['Trạng thái', 'Số đơn']) {
        headers.append(node('th', label, { scope:'col' }));
    }
    head.append(headers);
    const body = node('tbody');
    for (const state of readyStatuses) {
        const row = node('tr');
        const label = node('th', null, { scope:'row' });
        const status = action(orderStatusLabel(state), () => openOrders(state));
        status.className = 'admin-status-link';
        label.append(status);
        const count = Number(readyCounts[state] ?? 0);
        const value = node('td', count ? null : 0);
        if (count) value.append(node('span', count, { class:'admin-status-count' }));
        row.append(label,value);
        body.append(row);
    }
    table.append(node('caption', 'Đơn hàng theo trạng thái'), head, body);
    return table;
}

function dashboardView(rows) {
    const metrics = node('dl', null, { class:'admin-metrics' });
    for (const [label,value] of [
        ['Doanh thu thực thu',formatMoney(rows.ready_revenue)],
        ['Đơn hàng',rows.ready_orders],
        ['Khách hàng',rows.customers],
        ['Món chờ giao',rows.waiting_ready],
    ]) {
        const card = node('div', null, { class:'admin-metric' });
        card.append(node('dt',label),node('dd',value));
        metrics.append(card);
    }
    metrics.firstElementChild.classList.add('admin-metric-accent');
    const grid = node('div', null, { class:'admin-dashboard-grid' });
    const statuses = node('div', null, { class:'admin-card' });
    statuses.append(orderStatusTable(rows.ready_status_counts ?? {}));
    const bestSellers = node('section', null, { class:'admin-card' });
    bestSellers.append(node('h2','Sản phẩm bán chạy'));
    if (rows.best_sellers.length) {
        const products = node('ol', null, { class:'admin-best-sellers' });
        for (const item of rows.best_sellers) products.append(node('li',item.product_name + ' · ' + item.quantity + ' món'));
        bestSellers.append(products);
    } else {
        bestSellers.append(node('p','Chưa có đơn hàng đã giao.',{ class:'admin-empty' }));
    }
    grid.append(statuses,bestSellers);
    return [metrics,grid];
}

function fill(container, content) {
    container.replaceChildren(...content);
    container.hidden = false;
}

function loginView() {
    layout.hidden = signout.hidden = true;
    menuToggle.setAttribute('aria-expanded','false');
    const form = createForm(async instance=>{
        await api('/admin/login',getFields(instance));
        await browse('dashboard');
    });
    field(form,'Mật khẩu quản trị','password',{ type:'password',required:'',autocomplete:'current-password' });
    form.append(action('Đăng nhập quản trị',null,true));
    fill(login,[node('h1','Đăng nhập quản trị'),form,node('a','Đăng nhập bằng tài khoản Lenly',{href:'../account-m4.html'})]);
}

function valueFor(row,key) {
    if (key === 'stock') return row?.stock_quantity;
    if (key === 'isActive') return row?.is_active ?? row?.active ?? row?.enabled ?? true;
    if (key === 'combinable') return row?.combinable ?? true;
    const value = row?.[sourceName(key)];
    if (key.endsWith('At') && value) {
        const date = new Date(value);
        return new Date(+date - date.getTimezoneOffset()*60000).toISOString().slice(0,16);
    }
    return value;
}

function editor(section,row,catalog) {
    const form = createForm(async instance=>{
        const data = getFields(instance);
        for (const key of definitions[section]) {
            if (numeric.has(key)) data[key] = data[key] === '' ? null : Number(data[key]);
            if (checks.has(key) && instance.elements[key]) data[key] = instance.elements[key].checked;
            if (key.endsWith('At') && data[key]) data[key] = new Date(data[key]).toISOString();
        }
        if (section === 'products' && !onlineCustomEnabled) data.customEnabled = Boolean(row?.custom_enabled);
        if (row?.id && !data.id) data.id = row.id;
        if (section === 'gifts') data.items = [...instance.querySelectorAll('[data-gift-variant]')]
            .filter(input=>input.value !== '')
            .map(input=>({ variantId:input.dataset.giftVariant, quantity:Number(input.value) }));
        await api(sectionPath(section),data);
        await browse(section);
        notice('Đã lưu thay đổi.');
    });
    for (const key of definitions[section]) {
        if (key === 'customEnabled' && !onlineCustomEnabled) continue;
        const type = checks.has(key) ? 'checkbox' : numeric.has(key) ? 'number'
            : key.endsWith('At') ? 'datetime-local' : key === 'description' ? 'textarea' : 'text';
        const optionalScope = section === 'vouchers' && ['categoryId','productId'].includes(key);
        field(form,labels[key],key,{ type,value:valueFor(row,key),choices:choices[key],
            ...(required.has(key) && !optionalScope ? {required:''} : {}),
            ...(numeric.has(key) ? {min:0,step:1} : {}),
            ...(section === 'vouchers' && key === 'endsAt' ? {required:''} : {}),
            ...(row && ['id','code'].includes(key) ? {readonly:''} : {}),
        });
    }
    if (section === 'gifts') {
        form.append(node('p','Để trống nếu biến thể không thuộc mẫu. Nhập 0 để cho phép thay thế. Nhập từ 1 để thêm sẵn vào bộ.'));
        const quantities = new Map((row?.items ?? []).map(item=>[item.variantId,item.quantity]));
        for (const variant of catalog) {
            const input = field(form,variant.product_id + ' · ' + variant.name,variant.id,
                {type:'number',min:0,max:99,value:quantities.get(variant.id)});
            input.dataset.giftVariant = variant.id;
        }
    }
    form.append(action('Lưu',null,true));
    return form;
}

function shippingView(rates) {
    const card = node('div',null,{class:'admin-card admin-shipping'});
    const form = createForm(async instance=>{
        const {hcm,other} = getFields(instance);
        await api(sectionPath('shipping'),{hcm:Number(hcm),other:Number(other)});
        notice('Đã lưu phí giao.');
    });
    const inputs = node('div',null,{class:'admin-shipping-fields'});
    const fee = {type:'number',min:0,max:100000000,step:1,required:''};
    field(inputs,'TP. Hồ Chí Minh (đ)','hcm',{...fee,value:rates.hcm});
    field(inputs,'Các tỉnh/thành khác (đ)','other',{...fee,value:rates.other});
    form.append(inputs, node('p','Miễn phí giao từ 300.000 đ tiền hàng sau giảm.',{class:'admin-shipping-note'}),
        action('Lưu phí giao',null,true));
    card.append(form);
    return card;
}

function productSummary(product) {
    const summary = node('summary',null,{class:'admin-product-summary'});
    const thumbnail = node('span',null,{class:'admin-product-thumbnail'});
    if (product.image?.startsWith('images/')) {
        const image = node('img',null,{src:new URL('../' + product.image,import.meta.url).href,alt:'',loading:'lazy',
            width:58,height:58});
        image.addEventListener('error',()=>{image.hidden = true;});
        thumbnail.append(image);
    }
    const text = node('span',null,{class:'admin-product-label'});
    text.append(node('strong',product.name),node('small',product.id));
    summary.append(thumbnail,text,node('span',null,{class:'admin-product-arrow','aria-hidden':'true'}));
    return summary;
}

async function manage(section, view) {
    const rows = await api(sectionPath(section));
    if (section === 'dashboard') {
        showCustomHistory = rows.has_custom_requests || onlineCustomEnabled;
        view.append(...dashboardView(rows));
        return;
    }
    if (section === 'shipping') {
        view.append(shippingView(rows));
        return;
    }
    if (section === 'refunds') {
        for (const item of rows) {
            const box = node('div',null,{class:'admin-refund'});
            box.append(node('p', [item.code ?? item.custom_request_id,formatMoney(item.amount),labelFor(item.status),item.reason].join(' · ')),
                node('p',[item.method,formatTime(item.due_at)].join(' · ')));
            if (item.status !== 'refunded') {
                const form = createForm(async instance=>{
                    await api(sectionPath(section),{ id:item.id,...getFields(instance) });
                    await browse(section);
                });
                const results = item.status === 'refunding'
                    ? [['refunded','Đã hoàn tiền'],['refund_failed','Hoàn tiền thất bại']]
                    : [['refunding','Đã gửi yêu cầu hoàn cho bên thanh toán']];
                field(form,'Kết quả xử lý','action',{ choices:results });
                field(form,'Mã tham chiếu hoặc lý do','reference',{ required:'',maxlength:250 });
                form.append(action('Lưu kết quả hoàn',null,true));
                box.append(form);
            }
            view.append(box);
        }
        if (!rows.length) view.append(node('p','Chưa có khoản hoàn tiền.',{class:'admin-empty'}));
        return;
    }
    const catalog = section === 'gifts' ? await api(sectionPath('variants')) : [];
    if (section !== 'users') {
        const create = node('details',null,{class:'admin-record'});
        create.append(node('summary','Thêm mới'),editor(section,null,catalog));
        view.append(create);
    }
    const products = section === 'products';
    const rowList = node('div',null,{class:products ? 'admin-record-list admin-product-grid' : 'admin-record-list'});
    const showRows = items => {
        rowList.replaceChildren();
        for (const row of items) {
            const entry = node('details',null,{class:products ? 'admin-record admin-product-record' : 'admin-record'});
            const heading = products ? productSummary(row)
                : node('summary',[row.code ?? row.id,row.name ?? row.email ?? row.product_id].filter(Boolean).join(' · '));
            entry.append(heading,editor(section,row,catalog));
            if (removableRecords[section]) {
                const [label, recordName] = removableRecords[section];
                const name = recordName(row);
                const remove = action(`Xóa ${label}`, async () => {
                    if (!window.confirm(`Xóa ${label} “${name}”?`)) return;
                    const removed = await api(sectionPath(section) + '/remove', { id:row.id });
                    await browse(section);
                    notice(removed.softDeleted
                        ? `Đã xóa ${label} “${name}” khỏi cửa hàng và giữ dữ liệu liên quan.`
                        : `Đã xóa ${label} “${name}”.`);
                });
                remove.className = 'button button-secondary';
                entry.append(remove);
            }
            rowList.append(entry);
        }
        if (!items.length) rowList.append(node('p','Chưa có kết quả phù hợp.',{class:'admin-empty',role:'status'}));
    };
    if (section === 'users') {
        const search = createForm(async form=>{
            const data = await api(sectionPath('users') + '?q=' + encodeURIComponent(getFields(form).q));
            showRows(data);
        });
        field(search,'Tìm theo tên hoặc email','q',{maxlength:100});
        search.append(action('Tìm',null,true));
        search.classList.add('admin-card');
        view.append(search);
    }
    if (products) {
        const search = node('div',null,{class:'admin-card order-fields admin-product-search'});
        const input = field(search,'Tìm theo tên hoặc mã sản phẩm','product-search',{type:'search'});
        input.addEventListener('input',()=>{
            const term = input.value.trim().toLocaleLowerCase('vi');
            showRows(rows.filter(row=>[row.id,row.name].some(value=>value.toLocaleLowerCase('vi').includes(term))));
        });
        view.append(search);
    }
    showRows(rows);
    view.append(rowList);
}

function addStatusCheckbox(form,status,when,label,name) {
    const checkbox = field(form,label,name,{type:'checkbox'});
    const sync = () => {
        const active = status.value === when;
        checkbox.parentElement.hidden = !active;
        checkbox.disabled = !active;
        if (!active) checkbox.checked = false;
    };
    status.addEventListener('change',sync);
    sync();
}

async function readyDetail(code) {
    const order = await api(ordersPath(code));
    const detail = node('div',null,{class:'admin-order-detail',id:'admin-order-detail',tabindex:'-1'});
    const lines = node('ul');
    for (const item of order.singleItems ?? order.items) {
        lines.append(node('li',formatOrderYarn(item) ?? item.productName + ' × ' + item.quantity));
    }
    for (const gift of order.giftSets ?? []) {
        lines.append(node('li',gift.name + ' × ' + gift.setQuantity + ' bộ · ' + gift.items.map(i=>i.productName + ' × ' + i.quantity).join(', ')));
    }
    detail.append(node('h3',code),node('p',[order.recipient,order.phone,order.address,order.ward,order.district,order.province].filter(Boolean).join(' · ')),lines,
        node('p',[orderStatusLabel(order.status),labelFor(order.paymentStatus),formatMoney(order.total)].join(' · ')));
    if (order.status === 'pending') detail.append(action('Xác nhận đơn',async ()=>{
        await api(ordersPath(code) + '/confirm',{});
        await browse('orders',code);
    }));
    const next = {
        awaiting_payment:['cancelled'],pending:['cancelled'],confirmed:['preparing','cancelled'],
        preparing:['shipping','cancelled'],shipping:['completed','delivery_failed'],
        delivery_failed:['shipping','cancelled','return_stock'],cancelled:['return_stock'],
    }[order.status];
    if (next?.length) {
        const form = createForm(async instance=>{
            const data = getFields(instance);
            for (const name of ['customerAgreed','checked','customerFault','customerNotified']) {
                data[name] = instance.elements[name]?.checked ?? false;
            }
            data.customerCancelled = data.action === 'cancelled' && Boolean(instance.elements.customerCancelled?.checked);
            data.collected = data.action === 'completed' && Boolean(instance.elements.collected?.checked);
            if (data.returnCost) data.returnCost = Number(data.returnCost);
            else delete data.returnCost;
            data.redeliveryFee = Number(data.redeliveryFee || 0);
            if (data.agreedAt) data.agreedAt = new Date(data.agreedAt).toISOString();
            await api(ordersPath(code) + '/status',data);
            await browse('orders',code);
        });
        const status = field(form,'Trạng thái','action',{choices:next.map(value=>[value,orderStatusLabel(value)])});
        field(form,'Lý do hoặc ghi chú','reason',{ maxlength:500 });
        if (next.includes('cancelled')) {
            addStatusCheckbox(form,status,'cancelled','Do khách yêu cầu hủy','customerCancelled');
        }
        if (next.includes('completed')) {
            const redeliveryFeeDue = order.paymentMethod === 'sandbox' && order.redeliveryFee > 0
                && order.paidAmount === order.total - order.redeliveryFee;
            if (order.paymentMethod === 'cod') {
                addStatusCheckbox(form,status,'completed','Xác nhận đã thu tiền','collected');
            } else if (redeliveryFeeDue) {
                addStatusCheckbox(form,status,'completed','Xác nhận đã thu phí giao lại','collected');
            }
        }
        if (order.status === 'delivery_failed') {
            field(form,'Khách đồng ý giao lại','customerAgreed',{type:'checkbox'});
            field(form,'Khách đồng ý lúc','agreedAt',{type:'datetime-local'});
            field(form,'Phí giao lại','redeliveryFee',{type:'number',min:0});
            field(form,'Lỗi khách đã xác minh','customerFault',{type:'checkbox'});
            field(form,'Đã thông báo khoản khấu trừ','customerNotified',{type:'checkbox'});
            field(form,'Chi phí giao và hoàn thực tế','returnCost',{type:'number',min:0});
        } else form.append(node('input',null,{name:'customerAgreed',type:'checkbox',hidden:''}));
        if (next.includes('return_stock')) field(form,'Đã kiểm hàng hoàn và có thể bán lại','checked',{type:'checkbox'});
        else form.append(node('input',null,{name:'checked',type:'checkbox',hidden:''}));
        form.append(action('Lưu trạng thái',null,true));
        detail.append(form);
    }
    const events = node('ul');
    for (const event of order.events ?? []) events.append(node('li',[formatTime(event.at),labelFor(event.event),event.actor,event.details?.reason].filter(Boolean).join(' · ')));
    detail.append(node('h3','Lịch sử đơn'),events);
    return detail;
}

async function customDetail(id) {
    const data = await api(customPath(id));
    const { request,quotes,order,attachments,events } = data;
    const block = node('div',null,{ class:'admin-order-detail' });
    block.append(node('h3',request.details.subject + ' · ' + request.kind),
        node('p',[request.details.color,request.details.size,'Số lượng ' + request.quantity,labelFor(request.status)].filter(Boolean).join(' · ')),
        node('p','Ngày khách muốn nhận: ' + request.requested_date.slice(0,10)),node('p',request.details.note));
    for (const image of attachments) block.append(node('a','Ảnh tham khảo',{ href:'./api/order-flow' + customPath(id) + '/images/' + image.id,
        rel:'noopener',target:'_blank' }));
    if (['review','needs_info','quoted'].includes(request.status)) {
        const form = createForm(async instance=>{
            const payload = getFields(instance);
            payload.unitPrice = Number(payload.unitPrice);
            await api(customPath(id) + '/review',payload);
            await browse('custom',id);
        });
        field(form,'Phản hồi','action',{choices:[['quote',request.kind === 'F12' ? 'Xác nhận nhận làm' : 'Gửi báo giá'],
            ['needs_info','Cần bổ sung'],['rejected','Từ chối']]});
        field(form,'Ngày shop dự kiến','promisedDate',{type:'date'});
        field(form,'Đơn giá cho F13','unitPrice',{type:'number',min:1000});
        field(form,'Ghi chú hoặc lý do','note',{type:'textarea',maxlength:1000});
        form.append(action('Gửi phản hồi',null,true));
        block.append(form);
    }
    if (order) {
        block.append(node('p',[labelFor(order.status),labelFor(order.payment_status),'Đã thu ' + formatMoney(order.paid_amount),
            'Còn ' + formatMoney(order.remaining),'Dự kiến ' + order.promised_date].join(' · ')));
        const next = {awaiting_deposit:['cancelled'],queued:['crafting','reschedule','cancelled'],
            crafting:['packed','reschedule','cancelled'],packed:['shipping','reschedule','cancelled'],
            shipping:['completed','delivery_failed'],delivery_failed:['shipping','cancelled']}[order.status];
        if (next) {
            const form = createForm(async instance=>{
                const data = getFields(instance);
                for (const key of ['collected','customerAgreed']) data[key] = instance.elements[key].checked;
                await api(customPath(id) + '/progress',data);
                await browse('custom',id);
            });
            field(form,'Tiến độ','action',{choices:next.map(value=>[value,labelFor(value)])});
            field(form,'Ngày dự kiến mới','promisedDate',{type:'date'});
            field(form,'Ghi chú hoặc lý do','note',{maxlength:1000});
            field(form,'Đã nhận đủ tiền còn lại','collected',{type:'checkbox'});
            field(form,'Nguyên nhân hủy đã xác minh','cause',{choices:[
                ['','Chọn nếu hủy đơn đã thu tiền'],['shop','Lỗi shop'],['customer','Khách đổi ý hoặc từ chối nhận'],
                ['carrier','Lỗi đơn vị vận chuyển'],
            ]});
            field(form,'Khách đồng ý giao lại','customerAgreed',{type:'checkbox'});
            form.append(action('Cập nhật tiến độ',null,true));
            block.append(form);
        }
    }
    const history = node('ul');
    for (const quote of quotes) history.append(node('li',
        ['Báo giá v' + quote.version,labelFor(quote.status),formatMoney(quote.subtotal + quote.shipping_fee),formatTime(quote.expires_at)].join(' · ')));
    for (const event of events) history.append(node('li',[formatTime(event.occurred_at),labelFor(event.event),event.details?.note].filter(Boolean).join(' · ')));
    block.append(node('h3','Lịch sử'),history);
    return block;
}

function listOrders() {
    const params = new URLSearchParams(orderFilters);
    return api('/admin/orders' + (params.size ? '?' + params : ''));
}

function ordersView(orders, detail, id) {
    const box = node('div',null,{class:'admin-orders'});
    const filters = node('form',null,{class:'order-fields admin-order-filters'});
    field(filters,'Tìm theo mã đơn','q',{type:'search',value:orderFilters.q});
    field(filters,'Trạng thái','status',{
        choices:[['','Tất cả trạng thái'],...readyStatuses.map(value=>[value,orderStatusLabel(value)])],
        value:orderFilters.status,
    });
    field(filters,'Từ ngày','from',{type:'date',min:'1000-01-01',max:'9999-12-31',value:orderFilters.from});
    field(filters,'Đến ngày','to',{type:'date',min:'1000-01-01',max:'9999-12-31',value:orderFilters.to});
    const message = node('p',null,{class:'admin-filter-message',role:'status',hidden:''});
    const list = node('div',null,{class:'admin-order-list'});
    const showMessage = (text = '', error = false) => {
        message.textContent = text;
        message.hidden = !text;
        message.dataset.error = String(error);
    };
    const render = (rows, filtered = false) => {
        list.replaceChildren();
        if (detail && filtered) detail.hidden = !rows.some(order=>order.code === id);
        showMessage(rows.length === 0 ? 'Chưa có đơn phù hợp.'
            : rows.length === 100 ? 'Hiển thị tối đa 100 đơn gần nhất phù hợp.' : '');
        for (const order of rows) {
            const open = action('',async ()=>{
                await browse('orders',order.code);
                find('#admin-order-detail')?.focus();
            });
            open.className = 'admin-order-row';
            open.setAttribute('aria-expanded',String(id === order.code));
            const identity = node('span',null,{class:'admin-order-identity'});
            identity.append(node('strong',order.code),
                node('time','Đặt lúc ' + formatTime(order.createdAt,'Asia/Ho_Chi_Minh'),{datetime:order.createdAt}));
            open.append(identity,node('span',orderStatusLabel(order.status)),
                node('span',formatMoney(order.total)));
            list.append(open);
        }
    };
    let timer;
    let revision = 0;
    function update(delay) {
        clearTimeout(timer);
        const request = ++revision;
        const values = getFields(filters);
        list.replaceChildren();
        if (detail) detail.hidden = true;
        if (!filters.checkValidity() || (values.from && values.to && values.from > values.to)) {
            showMessage('Chọn khoảng ngày hợp lệ. Từ ngày phải trước hoặc trùng Đến ngày.',true);
            return;
        }
        orderFilters = values;
        showMessage('Đang lọc đơn hàng…');
        timer = setTimeout(async ()=>{
            if (!box.isConnected) return;
            try {
                const rows = await listOrders();
                if (request === revision && box.isConnected) render(rows,true);
            } catch (error) {
                if (request !== revision || !box.isConnected) return;
                if (error.status === 401) loginView();
                else showMessage(error.message,true);
            }
        },delay);
    }
    filters.addEventListener('input',event=>update(event.target.type === 'search' ? 220 : 0));
    filters.addEventListener('submit',event=>{
        event.preventDefault();
        update(0);
    });
    const clear = action('Xóa bộ lọc',()=>{
        for (const input of filters.elements) if (input.name) input.value = '';
        update(0);
    });
    clear.className = 'button button-secondary admin-order-filter-reset';
    filters.append(clear);
    render(orders);
    box.append(filters,message,list);
    return detail ? [box,detail] : [box];
}

async function openOrders(status = '') {
    orderFilters = { status };
    await browse('orders');
    if (!layout.hidden) find('#admin-section-title')?.focus();
}

function renderMenu(active) {
    const groups = [];
    for (const [label, entries] of menuGroups) {
        const group = node('div',null,{class:'admin-nav-group'});
        group.append(node('h2',label));
        for (const section of entries) {
            if (section === 'custom' && !showCustomHistory) continue;
            const button = action(sections[section],async ()=>{
                menuToggle.setAttribute('aria-expanded','false');
                if (section === 'orders') await openOrders();
                else {
                    await browse(section);
                    if (!layout.hidden) find('#admin-section-title')?.focus();
                }
            });
            button.className = 'admin-menu-button';
            if (section === active) button.setAttribute('aria-current','location');
            group.append(button);
        }
        groups.push(group);
    }
    menu.replaceChildren(...groups);
}

async function browse(section,id) {
    const version = ++browseVersion;
    const view = document.createDocumentFragment();
    view.append(node('h1',sections[section],{id:'admin-section-title',class:'admin-section-title',tabindex:'-1'}));
    panel.setAttribute('aria-busy','true');
    try {
        if (section === 'orders') {
            const [rows,detail] = await Promise.all([listOrders(), id ? readyDetail(id) : null]);
            if (version !== browseVersion) return;
            view.append(...ordersView(rows,detail,id));
        } else if (section === 'custom') {
            const rows = await api('/admin/custom');
            const list = node('div',null,{class:'admin-card admin-record-list'});
            for (const item of rows) list.append(action([item.subject,item.kind,labelFor(item.order_status ?? item.status)].join(' · '),()=>browse('custom',item.id)));
            if (!rows.length) list.append(node('p','Chưa có yêu cầu đặt làm.',{class:'admin-empty'}));
            view.append(list);
            if (id) view.append(await customDetail(id));
        } else await manage(section,view);
        if (version !== browseVersion) return;
        panel.replaceChildren(view);
        renderMenu(section);
        login.hidden = true;
        layout.hidden = signout.hidden = false;
    } catch (error) {
        if (version !== browseVersion) return;
        if (error.status === 401) loginView();
        else throw error;
    } finally {
        if (version === browseVersion) panel.removeAttribute('aria-busy');
    }
}

menuToggle.addEventListener('click',()=>{
    menuToggle.setAttribute('aria-expanded',String(menuToggle.getAttribute('aria-expanded') !== 'true'));
});
signout.addEventListener('click',async ()=>{
    signout.disabled = true;
    try {
        await api('/admin/logout',{});
        ++browseVersion;
        layout.hidden = signout.hidden = true;
        panel.replaceChildren();
        location.replace(new URL('../account-m4.html',import.meta.url).href);
    } catch (error) {
        signout.disabled = false;
        notice(error.message,true);
    }
});
api('/custom/config').then(({ acceptsNewRequests })=>{
    onlineCustomEnabled = acceptsNewRequests;
    if (acceptsNewRequests) sections.custom = 'Yêu cầu đặt làm';
    return browse('dashboard');
}).catch(error=>notice(error.message,true));
