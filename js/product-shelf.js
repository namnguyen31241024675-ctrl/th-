import { renderPrice } from './promotion-price.js';

const viewedKey = 'lenly.recentlyViewed';
const historyLimit = 8;

export function readViewedProductIds() {
    try {
        const values = JSON.parse(localStorage.getItem(viewedKey) ?? '[]');
        if (Array.isArray(values)) {
            const ids = values.filter(value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(value));
            return [...new Set(ids)].slice(0, historyLimit);
        }
    } catch {
        // Việc mở trang sản phẩm vẫn hoạt động khi trình duyệt chặn lưu trữ.
    }
    return [];
}

export function recordProductView(id) {
    const recent = readViewedProductIds().filter(value => value !== id);
    try {
        localStorage.setItem(viewedKey, JSON.stringify([id, ...recent].slice(0, historyLimit)));
    } catch {
        // Lịch sử là tiện ích trên từng trình duyệt.
    }
}

export function renderProductShelf(list, products) {
    const cards = products.map(({ id, name, image, price, variants, promotionPercent }) => {
        const variant = variants?.find(item => item.id === id + '-DEFAULT') ?? variants?.[0];
        const link = document.createElement('a');
        link.className = 'detail-related-card';
        const detail = new URL('./product-detail.html', location.href);
        detail.searchParams.set('id', id);
        if (new URLSearchParams(location.search).get('catalog') === 'static') detail.searchParams.set('catalog', 'static');
        link.href = detail.href;
        if (image) {
            const photo = document.createElement('img');
            photo.src = image;
            photo.alt = '';
            photo.loading = 'lazy';
            link.append(photo);
        }
        const title = document.createElement('strong');
        title.textContent = name;
        const priceLabel = document.createElement('span');
        renderPrice(priceLabel, price ?? variant.price, promotionPercent);
        link.append(title, priceLabel);
        return link;
    });
    list.replaceChildren(...cards);
}

export function renderRecentlyViewed(catalog, currentId) {
    const section = document.querySelector('[data-recently-viewed]');
    if (!section) return;
    const byId = new Map(catalog.map(product => [product.id, product]));
    const products = readViewedProductIds().filter(id => id !== currentId && byId.has(id))
        .slice(0, 4).map(id => byId.get(id));
    renderProductShelf(section.querySelector('.detail-related-grid'), products);
    section.hidden = products.length === 0;
}
