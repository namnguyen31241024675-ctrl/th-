import { formatPrice } from './product-utils.js';

export function saleAmount(original, percent = 0) {
    return original - Math.floor(original * percent / 100);
}

export function renderPrice(container, original, percent = 0) {
    if (!percent) {
        container.textContent = formatPrice(original);
        return;
    }
    const display = document.createElement('span');
    display.className = 'price-promotion';
    const current = document.createElement('strong');
    current.textContent = formatPrice(saleAmount(original, percent));
    const previous = document.createElement('del');
    previous.textContent = formatPrice(original);
    const badge = document.createElement('span');
    badge.className = 'price-discount';
    badge.textContent = `-${percent}%`;
    display.append(current, previous, badge);
    container.replaceChildren(display);
}
