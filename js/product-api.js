import { fetchPurchaseCatalog, usePurchaseCatalog } from './purchase-catalog.js';
import { saleAmount } from './promotion-price.js';

const validProductId = /^[A-Z]{2}-[0-9]{3}$/;
const validCategory = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const validImage = /^images\/(?:[a-z0-9_-]+\/)*[a-z0-9_.-]+\.(?:webp|png|jpe?g|avif)$/i;

function isNonNegativeInteger(value) {
  return Number.isSafeInteger(value) && value >= 0;
}

function toProductCard(product) {
  if (!product || typeof product.id !== 'string' || !validProductId.test(product.id)
    || typeof product.name !== 'string' || !product.name.trim()
    || typeof product.category !== 'string' || !validCategory.test(product.category)
    || typeof product.categoryLabel !== 'string' || !product.categoryLabel.trim()
    || typeof product.image !== 'string' || !validImage.test(product.image)
    || !Array.isArray(product.variants) || product.variants.length === 0) {
    throw new Error('Sản phẩm API không đúng định dạng.');
  }

  // DA05.2 hiển thị một biến thể, ưu tiên biến thể mặc định từ dữ liệu mẫu.
  const defaultId = product.id + '-DEFAULT';
  const variant = product.variants.find(item => item?.id === defaultId) ?? product.variants[0];
  if (!variant || typeof variant.id !== 'string' || !variant.id
    || !isNonNegativeInteger(variant.price) || !isNonNegativeInteger(variant.stockQuantity)) {
    throw new Error('Biến thể API không đúng định dạng.');
  }

  const purchaseVariant = variant.stockQuantity ? variant : product.variants.find(item => item.stockQuantity > 0) ?? variant;
  return {
    id: product.id,
    name: product.name,
    category: product.category,
    categoryLabel: product.categoryLabel,
    image: product.image,
    price: variant.price,
    salePrice: saleAmount(purchaseVariant.price, product.promotionPercent),
    promotionPercent: product.promotionPercent,
    stockDemo: variant.stockQuantity,
    detailFromApi: true,
    material: product.material,
    variants: product.variants,
    color: variant.color,
    saleUnit: variant.name,
    customEnabled: product.customEnabled,
    hasAvailableVariant: product.variants.some(item => item?.stockQuantity > 0),
    cartAvailable: true,
    variantId: variant.id,
  };
}

export async function fetchProductCards() {
  const products = await fetchPurchaseCatalog();
  const cards = products.map(toProductCard);
  if (new Set(cards.map(card => card.id)).size !== cards.length) {
    throw new Error('Danh sách API có mã sản phẩm trùng.');
  }
  usePurchaseCatalog(products);
  return cards;
}
