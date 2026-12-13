import { fetchProductCards } from './product-api.js';
import { usesSampleCatalog } from './purchase-catalog.js';
import { renderPrice } from './promotion-price.js';

const grid = document.querySelector('[data-home-featured-products]');
if (grid && !usesSampleCatalog()) {
    fetchProductCards().then(products => {
        const cards = [...grid.querySelectorAll('.product-card')];
        const byId = new Map(products.map(product => [product.id, product]));
        for (const card of cards) {
            const product = byId.get(card.querySelector('.product-code').textContent);
            if (product) renderPrice(card.querySelector('.product-price'), product.price, product.promotionPercent);
            else card.remove();
        }

        const promotions = products.filter(product => product.promotionPercent > 0 && product.hasAvailableVariant).slice(0, 4);
        if (!promotions.length) {
            grid.closest('.home-featured').hidden = !grid.childElementCount;
            return;
        }
        const template = cards[0];
        const featured = promotions.map(product => {
            const card = template.cloneNode(true);
            const image = card.querySelector('img');
            image.src = product.image;
            image.alt = product.name;
            card.querySelector('.product-code').textContent = product.id;
            card.querySelector('h3').textContent = product.name;
            renderPrice(card.querySelector('.product-price'), product.price, product.promotionPercent);
            const link = card.querySelector('.product-link');
            link.href = './product-detail.html?id=' + encodeURIComponent(product.id);
            link.setAttribute('aria-label', 'Xem chi tiết ' + product.name);
            return card;
        });
        document.querySelector('#featured-title').textContent = 'Thành phẩm đang giảm giá';
        grid.replaceChildren(...featured);
    }).catch(() => {});
}
