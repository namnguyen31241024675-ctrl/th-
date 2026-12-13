import { getPurchaseVariant } from './purchase-catalog.js';
import { maxYarnUnits } from './yarn.js';

export function buyNowUrl(items) {
    const params = new URLSearchParams();
    for (const { variantId, quantity } of items) params.append('item', variantId + ':' + quantity);
    return './checkout.html?' + params;
}

export function readBuyNowItems(params) {
    const values = params.getAll('item');
    if (!values.length || values.length > 30) return null;
    const items = [];
    for (const value of values) {
        const match = /^([A-Za-z0-9][A-Za-z0-9_-]{0,63}):([1-9][0-9]{0,3})$/.exec(value);
        if (!match) return null;
        const [, variantId, count] = match;
        const quantity = Number(count);
        const variant = getPurchaseVariant(variantId);
        if (!variant || quantity > maxYarnUnits) return null;
        items.push({ productId: variant.id, variantId, quantity });
    }
    return items;
}
