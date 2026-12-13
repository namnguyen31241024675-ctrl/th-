import { categoryLabels } from './products.js';

/*
 * ======================================================
 * LENLY CROCHET - PRODUCT DETAIL
 * ======================================================
 *
 * Chức năng:
 * 1. Đọc mã sản phẩm từ URL.
 * 2. Lấy dữ liệu sản phẩm từ product-utils.js.
 * 3. Hiển thị thông tin sản phẩm tương ứng.
 * 4. Xử lý trường hợp thiếu hoặc sai mã sản phẩm.
 * 5. Hiển thị hình ảnh và thông tin chi tiết sản phẩm.
 * 6. Kiểm tra số lượng trước khi thêm vào giỏ hàng.
 * 7. Hỗ trợ tăng/giảm số lượng bằng nút + và -.
 * 8. Thêm sản phẩm lẻ vào giỏ thông qua addSingle().
 * 9. Điều hướng quay lại theo tham số from.
 *
 * LƯU Ý:
 * - Không chỉnh sửa products.html.
 * - Không chỉnh sửa products-page.js.
 * - Không ghi đè hoặc xóa dữ liệu bộ quà đang soạn.
 * - Không gọi clearGiftDraft() tại trang này.
 * - addSingle() chịu trách nhiệm cập nhật giỏ hàng.
 * - Không gọi updateCartBadge() lần thứ hai sau addSingle().
 */

// ======================================================
// 0. IMPORT MODULE
// ======================================================

import { addSingle } from './cart.js';
import { fetchPurchaseCatalog, getPurchaseItem, usePurchaseCatalog, usesSampleCatalog } from './purchase-catalog.js';
import { initializeDiyPurchase } from './diy-purchase.js';
import { groupRetailYarn, isYarn, yarnRollGrams } from './yarn.js';
import { isGiftPackaging } from './gift-packaging.js';
import { recordProductView, renderRecentlyViewed, renderProductShelf } from './product-shelf.js';
import { showProductReviewLink } from './product-reviews.js';
import { buyNowUrl } from './buy-now.js';
import { renderPrice } from './promotion-price.js';

function setupMaterialPage(data, catalog) {
    const back = new URL('products.html', location.href);
    back.searchParams.set('view','materials');
    if (sampleMode) back.searchParams.set('catalog','static');
    const crumb = document.querySelector('#breadcrumb-product').parentElement.querySelector('a[href="products.html"]');
    if (crumb) {
        crumb.href = back.href;
        crumb.textContent = 'Vật tư và dụng cụ';
    }
    if (fromSource !== 'gift') {
        elements.detailBackLink.href = back.href;
        setText(elements.backLinkLabel, 'Quay lại vật tư và dụng cụ');
    }
    const care = document.querySelector('.detail-care-note p');
    care.textContent = isYarn(data)
        ? 'Giữ cuộn len ở nơi khô thoáng, tránh ánh nắng trực tiếp. Cố định đầu sợi sau khi dùng để len không bị rối.'
        : 'Cất ở nơi khô ráo, tránh nước và nắng trực tiếp. Không đặt vật nặng lên trên.';
    if (!isYarn(data)) {
        const summary = document.createElement('div');
        summary.className = 'material-summary';
        const heading = document.createElement('strong');
        heading.textContent = 'Đơn vị';
        const unit = data.variants[0]?.name?.trim();
        if (unit && unit !== 'Mặc định') {
            const value = document.createElement('span');
            value.textContent = unit;
            summary.append(heading, value);
            elements.productPrice.after(summary);
        }
        return;
    }
    const family = [...groupRetailYarn(catalog).values()].find(group=>group.includes(data)) ?? [];
    const row = document.createElement('div');
    row.className = 'yarn-colors';
    for (const product of family) {
        const link = document.createElement('a');
        const color = product.variants[0].color || product.name;
        link.title = color;
        link.setAttribute('aria-label',color);
        if (product.id === data.id) link.setAttribute('aria-current','page');
        showColorSample(link,color);
        link.dataset.id = product.id;
        row.append(link);
    }
    document.querySelector('.detail-single-color').after(row);
}

function syncRollLinks(product) {
    const grams = yarnRollGrams(product.variantId);
    const url = new URL(location.href);
    url.searchParams.set('id',product.id);
    url.searchParams.set('variant',product.variantId);
    history.replaceState(history.state,'',url);
    for (const link of document.querySelectorAll('.yarn-colors a')) {
        url.searchParams.set('id',link.dataset.id);
        url.searchParams.set('variant',link.dataset.id+'-ROLL-'+grams);
        link.href=url.href;
        if (link.dataset.id === product.id) link.setAttribute('aria-current','page');
        else link.removeAttribute('aria-current');
    }
}

function showRelatedProducts(catalog, product) {
    const material = /^(VT|GQ)-/.test(product.id);
    if (!material && !Object.hasOwn(categoryLabels, product.category)) return;
    const related = catalog.filter(candidate => candidate.id !== product.id &&
        (candidate.category === product.category || (isGiftPackaging(product) && isGiftPackaging(candidate))))
        .slice(0, 3);
    if (related.length < 3) {
        const extras = catalog.filter(item => item.category === (material ? 'phu-lieu' : 'moc-khoa') &&
            item.variants.some(v => v.stockQuantity > 0) &&
            item.id !== product.id && !related.some(other => other.id === item.id));
        related.push(...extras.slice(0, 3 - related.length));
    }
    if (related.length === 0) return;

    const section = document.querySelector('[data-related-products]');
    const list = section.querySelector('[data-related-list]');
    renderProductShelf(list, related);
    section.querySelector('[data-related-category]').href =
        (material ? './products.html?view=materials' : './products.html?category=' + encodeURIComponent(product.category)) + (sampleMode ? '&catalog=static' : '');
    section.hidden = false;
    document.querySelector('[data-catalog-continue]').hidden = true;
}


// ======================================================
// 1. KHAI BÁO CÁC PHẦN TỬ HTML
// ======================================================

const elements = {

    // Khu vực chính
    productDetail: document.getElementById('product-detail'),
    productError: document.getElementById('product-error'),
    productErrorMessage: document.getElementById('product-error-message'),

    // Breadcrumb
    breadcrumbProduct: document.getElementById('breadcrumb-product'),

    // Hình ảnh
    productImage: document.getElementById('product-image'),
    productImageCaption: document.getElementById('product-image-caption'),

    // Thông tin cơ bản
    productCategory: document.getElementById('product-category'),
    productCode: document.getElementById('product-code'),
    productTitle: document.getElementById('product-title'),
    productPrice: document.getElementById('product-price'),
    productDescription: document.getElementById('product-description'),

    // Thuộc tính sản phẩm
    productCategoryValue: document.getElementById('product-category-value'),
    productColor: document.getElementById('product-color'),
    productSize: document.getElementById('product-size'),
    productMaterial: document.getElementById('product-material'),
    productStock: document.getElementById('product-stock'),

    // Nội dung bổ sung


    // Form thêm vào giỏ
    addToCartForm: document.getElementById('add-to-cart-form'),
    productQuantity: document.getElementById('product-quantity'),
    addToCartButton: document.getElementById('add-to-cart-button'),
    cartActionMessage: document.getElementById('cart-action-message'),

    // Nút tăng/giảm số lượng
    quantityDecrease: document.getElementById('quantity-decrease'),
    quantityIncrease: document.getElementById('quantity-increase'),

    // Đường dẫn quay lại
    detailBackLink: document.getElementById('detail-back-link'),
    backLinkLabel: document.getElementById('back-link-label')
};


// ======================================================
// 2. CẤU HÌNH VÀ BIẾN TOÀN CỤC
// ======================================================


const DEFAULT_PRODUCT_DESCRIPTION =
    'Sản phẩm len handmade được hoàn thiện thủ công tại Lenly Crochet.';

const DEFAULT_COLOR = 'Đang cập nhật';

const DEFAULT_SIZE = 'Đang cập nhật';

const DEFAULT_MATERIAL = 'Đang cập nhật';

let currentProduct = null;


// ======================================================
// 3. ĐỌC THAM SỐ URL
// ======================================================

const currentUrl = new URL(window.location.href);

const urlParams = currentUrl.searchParams;
const sampleMode = usesSampleCatalog();

const productId = urlParams.get('id');

const fromSource = urlParams.get('from');


// ======================================================
// 4. HÀM TIỆN ÍCH
// ======================================================

/**
 * Gán nội dung văn bản cho phần tử HTML.
 *
 * @param {HTMLElement|null} element
 * @param {string|number|null|undefined} value
 * @param {string} fallback
 */
function setText(element, value, fallback = 'Đang cập nhật') {

    if (!element) return;

    const hasValue =
        value !== null &&
        value !== undefined &&
        String(value).trim() !== '';

    element.textContent = hasValue
        ? String(value)
        : fallback;
}


/**
 * Hiển thị hoặc ẩn phần tử HTML.
 *
 * @param {HTMLElement|null} element
 * @param {boolean} shouldShow
 */
function toggleElement(element, shouldShow) {

    if (!element) return;

    element.hidden = !shouldShow;
}


/**
 * Hiển thị thông báo thêm giỏ hàng.
 *
 * @param {string} message
 * @param {'success'|'error'} type
 */
function showMessage(message, type = 'success') {

    if (!elements.cartActionMessage) return;

    elements.cartActionMessage.textContent = message;

    elements.cartActionMessage.classList.remove(
        'success',
        'error'
    );

    elements.cartActionMessage.classList.add(type);

    elements.cartActionMessage.hidden = false;
}


/**
 * Xóa thông báo cũ.
 */
function clearMessage() {

    if (!elements.cartActionMessage) return;

    elements.cartActionMessage.textContent = '';

    elements.cartActionMessage.classList.remove(
        'success',
        'error'
    );

    elements.cartActionMessage.hidden = true;
}


/**
 * Lấy tồn kho minh họa của sản phẩm.
 *
 * @param {object} product
 * @returns {number}
 */
function getProductStock(product) {

    if (
        Number.isSafeInteger(product?.stockDemo) &&
        product.stockDemo >= 0
    ) {
        return product.stockDemo;
    }

    return 0;
}


// ======================================================
// 5. XỬ LÝ ĐƯỜNG DẪN QUAY LẠI
// ======================================================

/**
 * Điều hướng quay lại trang phù hợp.
 *
 * Nếu người dùng đến từ trang tạo bộ quà:
 * gift-builder.html
 *
 * Các trường hợp khác:
 * products.html
 *
 * Không thay đổi dữ liệu bộ quà đang soạn.
 */
function configureBackLink() {

    const giftUrl = new URL('gift-builder.html', location.href);
    if (sampleMode) giftUrl.searchParams.set('catalog','static');
    if (urlParams.has('draft')) giftUrl.searchParams.set('draft',urlParams.get('draft'));
    const errorBackLink = document.querySelector('#product-error a');
    if (errorBackLink) {
        errorBackLink.href = fromSource === 'gift' ? giftUrl.href : 'products.html';
        errorBackLink.textContent = fromSource === 'gift' ? 'Quay lại trang tạo bộ quà' : 'Quay lại danh sách sản phẩm';
    }

    if (!elements.detailBackLink) return;

    if (fromSource === 'gift') {

        elements.detailBackLink.href = giftUrl.href;

        setText(
            elements.backLinkLabel,
            'Quay lại trang tạo bộ quà'
        );

    } else {

        elements.detailBackLink.href = 'products.html';

        setText(
            elements.backLinkLabel,
            'Quay lại danh sách sản phẩm'
        );
    }
}


// ======================================================
// 6. XỬ LÝ SẢN PHẨM KHÔNG HỢP LỆ
// ======================================================

/**
 * Hiển thị thông báo khi không tìm thấy sản phẩm.
 *
 * Các trường hợp:
 * - URL không có mã sản phẩm.
 * - Mã sản phẩm không tồn tại.
 * - Dữ liệu sản phẩm không hợp lệ.
 *
 * @param {string} message
 */
function showProductError(message) {

    setText(elements.breadcrumbProduct, 'Không tìm thấy sản phẩm');

    toggleElement(elements.productDetail, false);



    toggleElement(elements.productError, true);

    setText(
        elements.productErrorMessage,
        message,
        'Không thể tải thông tin sản phẩm.'
    );

    document.title =
        'Không tìm thấy sản phẩm | Lenly Crochet';
}


/**
 * Kiểm tra dữ liệu sản phẩm.
 *
 * @param {object|null} product
 * @returns {boolean}
 */
function isValidProduct(product) {

    if (!product || typeof product !== 'object') {
        return false;
    }

    return (
        typeof product.id === 'string' &&
        product.id.trim() !== '' &&

        typeof product.name === 'string' &&
        product.name.trim() !== '' &&

        typeof product.price === 'number' &&
        Number.isFinite(product.price) &&
        product.price >= 0
    );
}


// ======================================================
// 7. HIỂN THỊ THÔNG TIN SẢN PHẨM
// ======================================================

/**
 * Cập nhật thông tin sản phẩm lên giao diện.
 *
 * @param {object} product
 */
function setupPhotoMotion(image) {
    const frame = image.parentElement;

    const reduce = matchMedia('(prefers-reduced-motion: reduce)');
    const zoom = document.createElement('button');
    zoom.type = 'button';
    zoom.className = 'detail-photo-zoom';
    zoom.innerHTML = '<svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="10" cy="10" r="7"/><path d="m15 15 6 6M7 10h6"/><path class="zoom-plus" d="M10 7v6"/></svg>';
    frame.append(zoom);
    zoom.setAttribute('aria-label', 'Mở ảnh sản phẩm phóng to');
    zoom.setAttribute('aria-haspopup', 'dialog');
    zoom.style.cursor = 'zoom-in';
    frame.style.animation = 'none';
    zoom.querySelector('.zoom-plus').style.display = 'inline';

    function rest() {
        frame.classList.remove('is-zoomed');
        image.style.transformOrigin = '';
    }
    zoom.addEventListener('pointermove', event => {
        if (event.pointerType !== 'mouse' || reduce.matches || image.hidden) return;
        const rect = frame.getBoundingClientRect();
        const x = (event.clientX - rect.left) / rect.width;
        const y = (event.clientY - rect.top) / rect.height;
        frame.classList.add('is-zoomed');
        image.style.transformOrigin = x * 100 + '% ' + y * 100 + '%';
    });
    zoom.addEventListener('pointerleave', rest);
    zoom.addEventListener('pointercancel', rest);
    reduce.addEventListener('change', rest);

    const viewer = document.createElement('dialog');
    viewer.setAttribute('aria-label', 'Xem ảnh sản phẩm');
    viewer.style.cssText = 'width:100vw;height:100dvh;max-width:none;max-height:none;margin:0;padding:0;border:0;background:#25141ce8;overflow:hidden;overscroll-behavior:contain';
    viewer.innerHTML = `
        <div style="position:absolute;inset:16px 12px 142px;display:grid;place-items:center;pointer-events:none">
            <img draggable="false" style="max-height:100%;max-width:100%;width:auto;height:auto;position:absolute;touch-action:none;user-select:none;pointer-events:auto;border-radius:12px">
        </div>
        <div style="position:absolute;bottom:16px;left:50%;transform:translateX(-50%);display:flex;gap:6px;background:#fff7f2;padding:5px;border-radius:32px">
            <button type="button" aria-label="Thu nhỏ">−</button>
            <button type="button" aria-label="Đặt lại kích thước">100%</button>
            <button type="button" aria-label="Phóng to">+</button>
            <button type="button" aria-label="Đóng ảnh" autofocus>×</button>
        </div>`;
    document.body.append(viewer);
    const photo = viewer.querySelector('img');
    const controls = viewer.querySelectorAll('button');
    const [minus, reset, plus, close] = controls;
    controls.forEach(button => {
        button.style.cssText = 'min-width:44px;height:44px;border:none;border-radius:24px;background:#f4dfe5;color:#542638;font-size:22px;cursor:pointer';
    });
    reset.style.cssText += ';width:74px;font-size:15px';
    close.style.cssText += ';background:#542638;color:white';
    let scale = 1, x = 0, y = 0;
    const pointers = new Map();
    const clamp = (v, limit) => Math.max(-limit, Math.min(limit, v));
    function draw() {
        x = clamp(x, photo.offsetWidth * (scale - 1) / 2);
        y = clamp(y, photo.offsetHeight * (scale - 1) / 2);
        photo.style.transform = 'translate(' + x + 'px,' + y + 'px) scale(' + scale + ')';
        photo.style.cursor = pointers.size ? 'grabbing' : scale > 1 ? 'grab' : 'zoom-in';
        reset.textContent = Math.round(scale * 100) + '%';
        minus.disabled = scale <= 1;
        plus.disabled = scale >= 5;
    }
    // Giữ điểm dưới con trỏ hoặc giữa hai ngón tay khi đổi tỉ lệ.
    function magnify(value, point, dx = 0, dy = 0) {
        const rect = photo.parentElement.getBoundingClientRect();
        const px = point ? point.clientX - rect.left - rect.width / 2 : 0;
        const py = point ? point.clientY - rect.top - rect.height / 2 : 0;
        const next = Math.max(1, Math.min(5, value));
        x = px + (x - px) * next / scale + dx;
        y = py + (y - py) * next / scale + dy;
        scale = next;
        draw();
    }
    function gesture() {
        const [a, b = a] = pointers.values();
        return {
            clientX: (a.clientX + b.clientX) / 2,
            clientY: (a.clientY + b.clientY) / 2,
            distance: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)
        };
    }
    photo.onpointerdown = event => {
        if (event.button !== 0 || pointers.size >= 2) return;
        photo.setPointerCapture(event.pointerId);
        pointers.set(event.pointerId, event);
    };
    photo.onpointermove = event => {
        if (!pointers.has(event.pointerId)) return;
        const from = gesture();
        pointers.set(event.pointerId, event);
        const to = gesture();
        const ratio = from.distance ? to.distance / from.distance : 1;
        magnify(scale * ratio, from, to.clientX - from.clientX, to.clientY - from.clientY);
    };
    photo.onlostpointercapture = event => {
        pointers.delete(event.pointerId);
        draw();
    };
    photo.onclick = event => {
        if (scale === 1 && event.pointerType === 'mouse') magnify(2, event);
    };
    viewer.addEventListener('wheel', event => {
        event.preventDefault();
        magnify(scale * (event.deltaY < 0 ? 1.2 : 1 / 1.2), event);
    }, { passive: false });
    plus.onclick = () => magnify(scale + 0.5);
    minus.onclick = () => magnify(scale - 0.5);
    reset.onclick = () => magnify(1);
    close.onclick = () => viewer.close();
    viewer.onclick = event => { if (event.target === viewer) viewer.close(); };
    viewer.className = 'photo-viewer';
    const views = document.querySelector('.detail-views').cloneNode(true);
    views.hidden = false;
    viewer.append(views);
    function selectPhoto(view) {
        scale = view ? 1.85 : 1;
        x = [0, .01, -.12][view] * photo.offsetWidth * (scale - 1);
        y = [0, .12, -.22][view] * photo.offsetHeight * (scale - 1);
        Array.from(views.children).forEach((button, index) => {
            button.setAttribute('aria-pressed', String(index === view));
        });
        draw();
    }
    Array.from(views.children).forEach((button, index) => {
        button.addEventListener('click', () => selectPhoto(index));
    });
    let previousOverflow;
    viewer.addEventListener('keydown', event => {
        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
        event.preventDefault();
        const buttons = [...views.children];
        const current = buttons.findIndex(b => b.getAttribute('aria-pressed') === 'true');
        selectPhoto((current + (event.key === 'ArrowRight' ? 1 : -1) + buttons.length) % buttons.length);
    });
    viewer.onclose = () => {
        pointers.clear();
        document.documentElement.style.overflow = previousOverflow;
        window.removeEventListener('resize', draw);
    };
    zoom.onclick = () => {
        if (!image.naturalWidth || viewer.open) return;
        rest();
        photo.src = image.currentSrc || image.src;
        photo.alt = image.alt;
        previousOverflow = document.documentElement.style.overflow;
        document.documentElement.style.overflow = 'hidden';
        viewer.showModal();
        views.querySelectorAll('img').forEach(thumb => { thumb.src = photo.src; });
        selectPhoto(Number(frame.dataset.view) || 0);
        window.addEventListener('resize', draw);
        if (!reduce.matches) viewer.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 160 });
    };
    return () => {
        rest();
        zoom.hidden = image.hidden;
        frame.classList.toggle('has-photo', !image.hidden);
    };
}

const resetPhotoMotion = setupPhotoMotion(elements.productImage);

// Chỉ khởi tạo một lần, không chạy lại khi chuyển hình thức mua.
function animateProductPage() {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const rise = [{ opacity:0, translate:'0 28px' }, { opacity:1, translate:'0 0' }];
    const pop = [{ opacity:0, scale:.8 }, { opacity:1, scale:1.04, offset:.72 }, { scale:1 }];
    const observer = new IntersectionObserver(entries => {
        for (const entry of entries) {
            if (!entry.isIntersecting) continue;
            const node = entry.target;
            observer.unobserve(node);
            const siblings = [...node.parentElement.children];
            const index = siblings.indexOf(node);
            const thumbnail = node.matches('.detail-views button,.detail-related-card');
            const frames = node.matches('.detail-frame')
                ? [{ clipPath:'inset(8% 47% round 24px)', opacity:0 }, { clipPath:'inset(0% round 24px)', opacity:1 }]
                : thumbnail || node.matches('.detail-price') ? pop : rise;
            const effect = node.matches('.detail-reviews') ? [{opacity:0},{opacity:1}] : frames;
            const anim = node.animate(effect, {
                duration:720, delay:Math.min(index,4)*95, fill:'backwards', easing:'cubic-bezier(.18,.72,.26,1)'
            });
            node.addEventListener('pointerdown', () => anim.cancel(), {once:true});
        }
    });
    document.querySelectorAll('.detail-frame,.detail-views button,.detail-information > :is(h1,.eyebrow,.detail-meta,.detail-price),.detail-overview > div,.detail-reviews,.detail-related-card')
        .forEach(node => observer.observe(node));
    const pulse = node => node.animate([{ opacity:.5, translate:'0 4px' }, { opacity:1, translate:'0 0' }], {duration:230});
    const total = document.querySelector('[data-diy-total]');
    if (total) new MutationObserver(() => pulse(total)).observe(total,{childList:true});
    elements.productQuantity.addEventListener('input', () => pulse(elements.productQuantity));
    document.querySelectorAll('.quantity-btn').forEach(button => {
        button.addEventListener('click', () => pulse(elements.productQuantity));
    });
}

// Màu tham khảo từ ảnh gốc khi danh mục chưa khai báo màu.
const photoColors = {
    'VT-003':'Trắng', 'VT-005':'Hồng đất, bạc', 'VT-006':'Bạc', 'VT-007':'Hồng pastel, tím nhạt',
    'VT-016':'Bạc', 'VT-017':'Xanh rêu', 'VT-018':'Be, kem', 'VT-019':'Hồng đất',
    'VT-020':'Đen', 'VT-021':'Bạc', 'GQ-001':'Nâu kraft', 'GQ-002':'Kem',
    'GQ-003':'Hồng pastel', 'GQ-004':'Kem', 'GQ-005':'Kem', 'GQ-006':'Kem, hồng pastel'
};

function showColorSample(row, label) {
    const palette = {
        'bạc':'#c7c7c7', 'hồng đất':'#c78382', 'xanh rêu':'#626432', 'be':'#dbbe96', 'nâu kraft':'#bf9061',
        'nâu nhạt':'#bf8965', 'kem':'#f6e7c9', 'trắng kem':'#fff7e7', 'trắng':'#fff',
        'hồng pastel':'#f4adbf', 'đỏ dâu':'#cf3546', 'xanh lá':'#779651',
        'tím nhạt':'#c0a1d6', 'cam':'#ed9144', 'đen':'#242021',
        'vàng nhạt':'#ffe092', 'vàng nghệ':'#e8a218', 'vàng':'#ffc740'
    };
    const colors = [...new Set(label.toLowerCase().split(/,|\s+phối\s+/).map(part=>palette[part.trim()]).filter(Boolean))];
    const stops = colors.map((value,i)=>value+' '+i*100/colors.length+'% '+(i+1)*100/colors.length+'%');
    row.classList.toggle('has-sample', colors.length > 0);
    row.style.setProperty('--color-sample', colors.length > 1 ? 'linear-gradient(115deg,'+stops.join(',')+')' : colors[0] || '');
}

function renderProduct(product) {

    const stock = getProductStock(product);

    const description =
        product.description || DEFAULT_PRODUCT_DESCRIPTION;

    const color =
        (product.color && !product.color.startsWith('Chưa') ? product.color : photoColors[product.id]) || DEFAULT_COLOR;

    const size =
        isYarn(product) ? yarnRollGrams(product.variantId)+' g / cuộn' : product.size || DEFAULT_SIZE;

    const material =
        product.material || DEFAULT_MATERIAL;


    // --------------------------------------------------
    // 7.1. Thông tin cơ bản
    // --------------------------------------------------

    setText(
        elements.breadcrumbProduct,
        product.name
    );

    setText(
        elements.productCategory,
        `LENLY CROCHET · ${categoryLabels[product.category] || product.categoryLabel?.toUpperCase() || 'SẢN PHẨM LEN'}`
    );

    setText(
        elements.productCode,
        `Mã sản phẩm: ${product.id}`
    );

    setText(
        elements.productTitle,
        product.name
    );

    const colorRow = document.querySelector('.detail-single-color');
    colorRow.hidden = (!isYarn(product) && !document.querySelector('.detail-choices').hidden) || color === DEFAULT_COLOR;
    colorRow.querySelector('span').textContent = color ?? '';
    const care = document.querySelector('.detail-care-note p');
    if (product.category === 'dung-cu') {
        care.textContent = 'Lau sạch sau khi dùng và cất trong hộp khô ráo. Để kim và các chi tiết nhỏ ngoài tầm tay trẻ em.';
    } else if (product.category === 'phu-lieu' || product.category === 'hoa-len') {
        care.textContent = 'Để ở nơi khô ráo, tránh nắng trực tiếp. Giữ dáng sản phẩm, tránh đè nặng và lau bụi nhẹ bằng khăn mềm.';
    }
    showColorSample(colorRow, color);
    elements.productStock.classList.toggle('sold-out', stock <= 0);
    renderPrice(elements.productPrice, product.price, product.promotionPercent);

    setText(
        elements.productDescription,
        description,
        DEFAULT_PRODUCT_DESCRIPTION
    );


    // --------------------------------------------------
    // 7.2. Thuộc tính sản phẩm
    // --------------------------------------------------

    setText(
        elements.productCategoryValue,
        product.categoryLabel ?? categoryLabels[product.category] ?? product.category
    );

    setText(
        elements.productColor,
        color
    );

    setText(
        elements.productSize,
        size
    );

    setText(
        elements.productMaterial,
        material
    );


    // --------------------------------------------------
    // 7.3. Hình ảnh sản phẩm
    // --------------------------------------------------

    const image = elements.productImage;
    if (image) {
        const placeholder = document.querySelector('[data-detail-image-placeholder]');
        const imagePath = typeof product.image === 'string' ? product.image.trim() : '';
        const views = document.querySelector('.detail-views');
        const frame = image.parentElement;
        const selectView = index => {
            frame.dataset.view = index;
            resetPhotoMotion();
            [...views.children].forEach((button, i) => button.setAttribute('aria-pressed', String(i === index)));
        };
        selectView(isYarn(product) ? Number(frame.dataset.view || 0) : 0);
        views.hidden = !imagePath;
        if (imagePath) [...views.children].forEach((button, i) => {
            button.querySelector('img').src = imagePath;
            button.onclick = () => selectView(i);
        });
        const showMissingImage = () => {
            views.hidden = true;
            image.hidden = true;
            resetPhotoMotion();
            if (placeholder) placeholder.hidden = false;
        };
        image.hidden = false;
        resetPhotoMotion();
        if (placeholder) placeholder.hidden = true;
        image.onerror = showMissingImage;
        image.alt = product.name;
        if (imagePath) {
            image.src = imagePath;
        } else {
            image.removeAttribute('src');
            showMissingImage();
        }
    }
    setText(elements.productImageCaption, product.name + ' · ' + product.id);


    // --------------------------------------------------
    // 7.4. Tồn kho minh họa
    // --------------------------------------------------

    setText(
        elements.productStock,
        stock > 0
            ? `Còn ${stock} sản phẩm`
            : 'Tạm hết hàng'
    );


    // --------------------------------------------------
    // 7.6. Tiêu đề trang
    // --------------------------------------------------

    document.title =
        `${product.name} - Chi tiết sản phẩm | Lenly Crochet`;


    // --------------------------------------------------
    // 7.7. Thiết lập trường số lượng
    // --------------------------------------------------

    if (elements.productQuantity) {

        elements.productQuantity.min = '1';

        elements.productQuantity.step = '1';

        elements.productQuantity.max = String(stock);

        elements.productQuantity.value = '1';

        elements.productQuantity.disabled = stock <= 0;
    }


    // --------------------------------------------------
    // 7.8. Thiết lập nút thêm vào giỏ
    // --------------------------------------------------

    if (elements.addToCartButton) {

        elements.addToCartButton.disabled = stock <= 0;

        elements.addToCartButton.textContent =
            stock > 0
                ? 'Thêm vào giỏ hàng'
                : 'Tạm hết hàng';
    }


    // --------------------------------------------------
    // 7.9. Thiết lập nút tăng/giảm
    // --------------------------------------------------

    if (stock <= 0) {

        if (elements.quantityDecrease) {
            elements.quantityDecrease.disabled = true;
        }

        if (elements.quantityIncrease) {
            elements.quantityIncrease.disabled = true;
        }
    }


    // --------------------------------------------------
    // 7.10. Hiển thị nội dung
    // --------------------------------------------------

    toggleElement(elements.productDetail, true);



    toggleElement(elements.productError, false);

    updateQuantityButtons();
}


// ======================================================
// 8. XỬ LÝ BỘ CHỌN SỐ LƯỢNG
// ======================================================

/**
 * Kiểm tra giá trị số lượng hiện tại.
 *
 * @returns {boolean}
 */
function isQuantityInputValid() {

    const input = elements.productQuantity;

    if (!input || input.disabled) return false;

    const quantity = Number(input.value);

    const min = Number(input.min) || 1;

    const max = Number(input.max);

    return (
        Number.isSafeInteger(quantity) &&
        quantity >= min &&
        Number.isSafeInteger(max) &&
        quantity <= max
    );
}


/**
 * Cập nhật trạng thái hai nút tăng/giảm.
 */
function updateQuantityButtons() {

    const input = elements.productQuantity;

    if (!input) return;

    const quantity = Number(input.value);

    const min = Number(input.min) || 1;

    const max = Number(input.max);

    const isValid = isQuantityInputValid();

    if (elements.quantityDecrease) {

        elements.quantityDecrease.disabled =
            !isValid || quantity <= min;
    }

    if (elements.quantityIncrease) {

        elements.quantityIncrease.disabled =
            !isValid || quantity >= max;
    }
}


/**
 * Giảm số lượng sản phẩm đi 1.
 */
function decreaseQuantity() {

    const input = elements.productQuantity;

    if (!input || input.disabled) return;

    const currentQuantity = Number(input.value);

    const min = Number(input.min) || 1;

    if (!Number.isSafeInteger(currentQuantity)) {

        input.value = String(min);

    } else {

        input.value = String(
            Math.max(min, currentQuantity - 1)
        );
    }

    clearMessage();

    updateQuantityButtons();
}


/**
 * Tăng số lượng sản phẩm lên 1.
 */
function increaseQuantity() {

    const input = elements.productQuantity;

    if (!input || input.disabled) return;

    const currentQuantity = Number(input.value);

    const min = Number(input.min) || 1;

    const max = Number(input.max);

    if (!Number.isSafeInteger(currentQuantity)) {

        input.value = String(min);

    } else if (Number.isSafeInteger(max)) {

        input.value = String(
            Math.min(max, currentQuantity + 1)
        );
    }

    clearMessage();

    updateQuantityButtons();
}


/**
 * Khởi tạo bộ chọn số lượng.
 */
function initializeQuantityControls() {

    const input = elements.productQuantity;

    if (!input) return;


    // Nút giảm số lượng
    if (elements.quantityDecrease) {

        elements.quantityDecrease.addEventListener(
            'click',
            decreaseQuantity
        );
    }


    // Nút tăng số lượng
    if (elements.quantityIncrease) {

        elements.quantityIncrease.addEventListener(
            'click',
            increaseQuantity
        );
    }


    // Người dùng nhập trực tiếp số lượng
    input.addEventListener('input', function () {

        clearMessage();

        updateQuantityButtons();
    });


    // Kiểm tra khi người dùng rời khỏi trường nhập
    input.addEventListener('change', function () {

        updateQuantityButtons();
    });


    updateQuantityButtons();
}


// ======================================================
// 9. KIỂM TRA SỐ LƯỢNG
// ======================================================

/**
 * Kiểm tra số lượng trước khi thêm vào giỏ.
 *
 * @returns {{
 *   ok: boolean,
 *   quantity?: number,
 *   message?: string
 * }}
 */
function validateQuantity() {

    const input = elements.productQuantity;

    if (!input) {

        return {
            ok: false,
            message: 'Không tìm thấy trường nhập số lượng.'
        };
    }


    if (input.disabled) {

        return {
            ok: false,
            message: 'Sản phẩm hiện không có sẵn.'
        };
    }


    const rawQuantity = input.value.trim();

    if (rawQuantity === '') {

        return {
            ok: false,
            message: 'Vui lòng nhập số lượng sản phẩm.'
        };
    }


    const quantity = Number(rawQuantity);

    if (
        !Number.isSafeInteger(quantity) ||
        quantity <= 0
    ) {

        return {
            ok: false,
            message: 'Số lượng phải là số nguyên dương.'
        };
    }


    const minQuantity = Number(input.min) || 1;

    const maxQuantity = Number(input.max);


    if (quantity < minQuantity) {

        return {
            ok: false,
            message:
                `Số lượng tối thiểu là ${minQuantity} sản phẩm.`
        };
    }


    if (
        !Number.isSafeInteger(maxQuantity) ||
        quantity > maxQuantity
    ) {

        return {
            ok: false,
            message:
                `Số lượng vượt quá giới hạn có thể chọn. ` +
                `Vui lòng chọn tối đa ${maxQuantity} sản phẩm.`
        };
    }


    return {
        ok: true,
        quantity
    };
}


// ======================================================
// 10. THÊM SẢN PHẨM LẺ VÀO GIỎ HÀNG
// ======================================================

/**
 * Xử lý thêm sản phẩm lẻ vào giỏ hàng.
 *
 * Sử dụng addSingle() từ cart.js.
 *
 * Không thay đổi dữ liệu bộ quà đang soạn.
 *
 * @returns {void}
 */
function handleAddToCart(buyNow) {

    clearMessage();


    // --------------------------------------------------
    // 10.1. Kiểm tra sản phẩm hiện tại
    // --------------------------------------------------

    if (!currentProduct || !productId) {

        showMessage(
            'Không xác định được sản phẩm cần thêm vào giỏ.',
            'error'
        );

        return;
    }


    // --------------------------------------------------
    // 10.2. Kiểm tra số lượng
    // --------------------------------------------------

    const quantityResult = validateQuantity();

    if (!quantityResult.ok) {

        showMessage(
            quantityResult.message,
            'error'
        );

        elements.productQuantity?.focus();

        updateQuantityButtons();

        return;
    }


    const quantity = quantityResult.quantity;
    if (buyNow) {
        location.assign(buyNowUrl([{ variantId: currentProduct.variantId, quantity }]));
        return;
    }


    // --------------------------------------------------
    // 10.3. Khóa nút trong lúc xử lý
    // --------------------------------------------------

    if (elements.addToCartButton) {

        elements.addToCartButton.disabled = true;

        elements.addToCartButton.textContent =
            'Đang xử lý...';
    }


    try {

        // --------------------------------------------------
        // 10.4. Gọi hàm addSingle() từ cart.js
        // --------------------------------------------------

        /*
         * addSingle() chịu trách nhiệm:
         * - Kiểm tra mã sản phẩm.
         * - Kiểm tra số lượng.
         * - Kiểm tra tồn kho.
         * - Cập nhật dữ liệu giỏ hàng.
         * - Lưu giỏ hàng.
         * - Cập nhật biểu tượng số lượng giỏ hàng.
         *
         * Không gọi updateCartBadge() lần nữa.
         *
         * Không gọi clearGiftDraft().
         *
         * Không ghi đè dữ liệu bộ quà đang soạn.
         */

        const result = addSingle(
            currentProduct.id,
            quantity,
            currentProduct.variantId
        );


        // --------------------------------------------------
        // 10.5. Kiểm tra kết quả
        // --------------------------------------------------

        if (result && result.ok === true) {

            showMessage(
                result.message ||
                `Đã thêm ${quantity} ${currentProduct.name} vào giỏ hàng.`,
                'success'
            );

        } else {

            showMessage(
                result?.message ||
                'Không thể thêm sản phẩm vào giỏ hàng. Vui lòng thử lại.',
                'error'
            );
        }

    } catch (error) {

        console.error(
            '[Lenly product detail] Lỗi khi thêm sản phẩm:',
            error
        );

        showMessage(
            'Đã xảy ra lỗi khi thêm sản phẩm. Vui lòng thử lại.',
            'error'
        );

    } finally {

        // --------------------------------------------------
        // 10.6. Khôi phục trạng thái nút
        // --------------------------------------------------

        const stock = getProductStock(currentProduct);

        if (elements.addToCartButton) {

            elements.addToCartButton.disabled =
                stock <= 0;

            elements.addToCartButton.textContent =
                stock > 0
                    ? 'Thêm vào giỏ hàng'
                    : 'Tạm hết hàng';
        }

        updateQuantityButtons();
    }
}


// ======================================================
// 11. KHỞI TẠO TRANG CHI TIẾT
// ======================================================

/**
 * Khởi tạo trang chi tiết sản phẩm.
 */
async function initializeProductDetail() {

    // --------------------------------------------------
    // 11.1. Cấu hình đường dẫn quay lại
    // --------------------------------------------------

    configureBackLink();


    // --------------------------------------------------
    // 11.2. Kiểm tra mã sản phẩm trên URL
    // --------------------------------------------------

    if (!productId || productId.trim() === '') {

        showProductError(
            'Đường dẫn chưa có mã sản phẩm. ' +
            'Vui lòng quay lại danh sách sản phẩm ' +
            'và chọn sản phẩm muốn xem.'
        );

        return;
    }


    // --------------------------------------------------
    // 11.3. Lấy dữ liệu sản phẩm
    // --------------------------------------------------

    let liveCatalog = [];
    try {

        // Các thao tác trên giỏ cần đối chiếu cả những món đã có từ trang khác.
        liveCatalog = await fetchPurchaseCatalog();
        let data = liveCatalog.find(product => product.id === productId.trim());
        if (!data) {
            showProductError('Không tìm thấy sản phẩm đang bán.');
            return;
        }
        // Giữ đủ biến thể 5 g cho công thức và giỏ. Chỉ bán lẻ theo cuộn.
        usePurchaseCatalog(liveCatalog);
        const material = isYarn(data) || isGiftPackaging(data) || ['phu-lieu','dung-cu'].includes(data.category);
        if (material) setupMaterialPage(data,liveCatalog);
        const retailVariants = data => isYarn(data)
            ? data.variants.filter(v=>yarnRollGrams(v.id)).sort((a,b)=>yarnRollGrams(a.id)-yarnRollGrams(b.id))
            : data.variants;
        let variants = retailVariants(data);
        if (!variants.length) {
            showProductError('Sản phẩm chưa có quy cách bán lẻ.');
            return;
        }
        const initial = variants.find(v=>v.id===urlParams.get('variant')) ??
            variants.find(v=>v.stockQuantity>0) ?? variants[0];
        currentProduct = getPurchaseItem({productId:data.id,variantId:initial.id});
        if (isYarn(data)) syncRollLinks(currentProduct);
        const picker = document.getElementById('detail-variant-picker');
        const custom = document.getElementById('detail-order-custom');
        const offerCustom = () => {
            custom.hidden = !currentProduct.customEnabled;
            const page = sampleMode ? './pages/custom-m4.html' : './custom-m4.html';
            custom.href = page + '?variant=' + encodeURIComponent(currentProduct.variantId);
        };
        if (variants.length > 1) {
            const select = picker.querySelector('select');
            function fillOptions() {
                select.replaceChildren();
                for (const variant of variants) {
                    const label = [variant.name,variant.color,variant.size,variant.stockQuantity > 0 ? '' : 'Hết hàng'].filter(Boolean).join(' · ');
                    select.add(new Option(label,variant.id));
                }
            }
            fillOptions();
            select.value = currentProduct.variantId;
            select.addEventListener('change',()=>{
                currentProduct = getPurchaseItem({ productId:data.id,variantId:select.value });
                elements.productQuantity.value = 1;
                clearMessage();
                renderProduct(currentProduct);
                updateQuantityButtons();
                offerCustom();
            });
            const choices = document.querySelector('.detail-choices');
            if (isYarn(data)) {
                choices.querySelector('strong').textContent='Cỡ cuộn';
                choices.querySelector('[data-choice-list]').setAttribute('aria-label','Cỡ cuộn');
                select.addEventListener('change',()=>syncRollLinks(currentProduct));
            }
            const list = choices.querySelector('[data-choice-list]');
            const sync = () => {
                [...list.children].forEach((button, index) => {
                    button.setAttribute('aria-pressed', String(index === select.selectedIndex));
                });
                choices.querySelector('[data-current-choice]').textContent = list.children[select.selectedIndex]?.textContent ?? '';
            };
            function fillButtons() {
                list.replaceChildren();
                variants.forEach((variant, index) => {
                    const button = document.createElement('button');
                    button.type = 'button';
                    const uniqueColor = variant.color && data.variants.filter(v => v.color === variant.color).length === 1;
                    button.textContent = isYarn(data) ? yarnRollGrams(variant.id)+' g' : uniqueColor ? variant.color : [variant.name, variant.size, variant.color].filter(Boolean).join(' · ') || variant.id;
                    if (!variant.stockQuantity) button.textContent += ' · Hết hàng';
                    button.onclick = () => {
                        if (select.selectedIndex === index) return;
                        select.selectedIndex = index;
                        select.dispatchEvent(new Event('change', { bubbles: true }));
                    };
                    list.append(button);
                });
            }
            fillButtons();
            select.addEventListener('change', sync);
            if (isYarn(data)) {
                document.querySelector('.yarn-colors').addEventListener('click', event => {
                    const link = event.target.closest('a[data-id]');
                    if (!link || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
                    event.preventDefault();
                    if (link.dataset.id === data.id) return;
                    const next = liveCatalog.find(item => item.id === link.dataset.id);
                    const rolls = retailVariants(next);
                    const grams = yarnRollGrams(currentProduct.variantId);
                    const roll = rolls.find(v => yarnRollGrams(v.id) === grams) ?? rolls.find(v => v.stockQuantity) ?? rolls[0];
                    data = next;
                    variants = rolls;
                    fillOptions();
                    fillButtons();
                    select.value = roll.id;
                    select.dispatchEvent(new Event('change', { bubbles:true }));
                    showRelatedProducts(liveCatalog, currentProduct);
                    recordProductView(currentProduct.id);
                    renderRecentlyViewed(liveCatalog, currentProduct.id);
                    if (!sampleMode) showProductReviewLink(currentProduct.id);
                });
            }
            sync();
            choices.hidden = false;
        }
        offerCustom();

    } catch (error) {

        console.error(
            '[Lenly product detail] Không thể đọc dữ liệu sản phẩm:',
            error
        );

        showProductError(
            'Không thể tải dữ liệu sản phẩm. ' +
            'Vui lòng thử lại sau.'
        );

        return;
    }


    // --------------------------------------------------
    // 11.4. Kiểm tra dữ liệu sản phẩm
    // --------------------------------------------------

    if (!isValidProduct(currentProduct)) {

        showProductError(
            `Không tìm thấy sản phẩm có mã "${productId}". ` +
            'Vui lòng kiểm tra lại đường dẫn hoặc chọn sản phẩm khác.'
        );

        return;
    }


    // --------------------------------------------------
    // 11.5. Hiển thị thông tin sản phẩm
    // --------------------------------------------------

    renderProduct(currentProduct);
    const purchaseHash = currentUrl.hash;
    if (!isYarn(currentProduct) && !isGiftPackaging(currentProduct) && !['dung-cu','phu-lieu'].includes(currentProduct.category)) initializeDiyPurchase(currentProduct, purchaseHash === '#diy-materials-form' ? 'materials' : 'finished');
    showRelatedProducts(liveCatalog, currentProduct);
    recordProductView(currentProduct.id);
    renderRecentlyViewed(liveCatalog, currentProduct.id);
    if (!sampleMode) showProductReviewLink(currentProduct.id);


    // --------------------------------------------------
    // 11.6. Khởi tạo bộ chọn số lượng
    // --------------------------------------------------

    initializeQuantityControls();
    animateProductPage();


    // --------------------------------------------------
    // 11.7. Đăng ký sự kiện thêm vào giỏ hàng
    // --------------------------------------------------

    if (elements.addToCartForm) {
        const buyNowButton = document.getElementById('buy-now-button');
        buyNowButton.hidden = sampleMode;
        buyNowButton.disabled = buyNowButton.hidden;

        elements.addToCartForm.addEventListener(
            'submit',
            function (event) {

                event.preventDefault();

                handleAddToCart(event.submitter === buyNowButton);
            }
        );
    }
    if (purchaseHash === '#add-to-cart-form' || purchaseHash === '#diy-materials-form') {
        const purchaseForm = document.getElementById(purchaseHash.slice(1));
        if (purchaseForm && !purchaseForm.hidden) {
            purchaseForm.focus({ preventScroll: true });
            purchaseForm.closest('.detail-purchase').scrollIntoView({ block: 'start' });
        }
    }
}


// ======================================================
// 12. CHẠY CHƯƠNG TRÌNH
// ======================================================

initializeProductDetail();
