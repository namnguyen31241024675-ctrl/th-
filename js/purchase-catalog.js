import { getItemsTotal, getProductById } from './product-utils.js';
import { saleAmount } from './promotion-price.js';

let catalog;
let variantProducts;

export function usesSampleCatalog() {
  return location.protocol === 'file:' || location.hostname.endsWith('.github.io')
    || new URLSearchParams(location.search).get('catalog') === 'static';
}

export function usePurchaseCatalog(products) {
  catalog = new Map(products.map(product => [product.id, product]));
  variantProducts = new Map(products.flatMap(product => product.variants.map(variant => [variant.id, product.id])));
}

export function getPurchaseVariant(variantId) {
  const productId = catalog ? variantProducts.get(variantId) : variantId.replace(/-DEFAULT$/, '');
  return getPurchaseItem({ productId, variantId });
}

export async function fetchPurchaseData(path) {
  const response = await fetch(path, {
    headers: { Accept: 'application/json' }, cache: 'no-store', signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error('Không tải được dữ liệu mua hàng. Vui lòng thử lại.');
  const payload = await response.json();
  if (!Array.isArray(payload?.data)) throw new Error('Dữ liệu mua hàng không hợp lệ.');
  return payload.data;
}

const packagingUnits = new Map([
  ['goi-qua-hop', '1 hộp'], ['goi-qua-no', '1 chiếc'], ['goi-qua-thiep', '1 tấm'],
]);

function displayProduct(product) {
  if (!/^(VT|GQ)-[0-9]{3}$/.test(product?.id)) return product;
  const image = !product.image || product.image.endsWith('/logo.png')
    ? 'images/product-' + product.id.toLowerCase() + '.png' : product.image;
  const unit = packagingUnits.get(product.category);
  if (!unit) return { ...product, image };
  const variants = product.variants.map(variant =>
    !variant.name?.trim() || variant.name.trim() === 'Mặc định' ? { ...variant, name:unit } : variant);
  return { ...product, image, variants };
}

export async function fetchPurchaseCatalog() {
  const products = usesSampleCatalog()
    ? (await import('./sample-catalog.js')).sampleCatalog
    : await fetchPurchaseData(new URL('../api/products', import.meta.url));
  return products.map(displayProduct);
}

export function getPurchaseItem({ productId, variantId }) {
  if (!catalog) {
    const product = getProductById(productId);
    if (!product || (variantId && variantId !== productId + '-DEFAULT')) return null;
    return { ...product, variantId: productId + '-DEFAULT', variantName: 'Mặc định' };
  }
  const product = catalog.get(productId);
  if (!product) return null;
  const variant = variantId
    ? product.variants.find(candidate => candidate.id === variantId)
    : product.variants.find(candidate => candidate.id === productId + '-DEFAULT') ?? product.variants[0];
  if (!variant) return null;
  const parts = [variant.name, variant.color, variant.size].filter(Boolean);
  return { ...product, price: variant.price, stockDemo: variant.stockQuantity, color:variant.color, size:variant.size,
    variantId: variant.id, variantName: parts.join(' · '), saleUnit: variant.name };
}

export function purchaseItemsTotal(items) {
  const { subtotal, productDiscount } = purchasePricing(items);
  return subtotal - productDiscount;
}

export function purchasePricing(items, resolveItem = getPurchaseItem) {
  const byVariant = new Map();
  const subtotal = getItemsTotal(items, item => {
    const product = resolveItem(item);
    if (product) {
      const variantId = item.variantId ?? product.variantId ?? item.productId;
      const original = (byVariant.get(variantId)?.original ?? 0) + product.price * item.quantity;
      byVariant.set(variantId, { original, percent: product.promotionPercent });
    }
    return product;
  });
  const productDiscount = [...byVariant.values()].reduce((total, { original, percent }) =>
    total + original - saleAmount(original, percent), 0);
  return { subtotal, productDiscount };
}
