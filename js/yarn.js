// Len trong công thức dùng đơn vị 5 g. Cuộn mua lẻ có mã và tồn riêng.
export const gramsPerYarnUnit = 5;
export const yarnPackSizes = [10, 20, 50, 100];
export const minMeasuredYarnGrams = 10;
export const maxYarnUnits = 2000;
export const yarnUnits = grams => grams / gramsPerYarnUnit;
export const minMeasuredYarnUnits = yarnUnits(minMeasuredYarnGrams);
export const isYarn = product => product?.category === 'len-soi';
export const isYarnPackSize = grams => yarnPackSizes.includes(grams);
export const isMeasuredYarn = product => isYarn(product) && product.saleUnit === 'Phần 5 g';
export function yarnRollGrams(variantId) {
  const grams = Number(/-ROLL-(\d+)$/.exec(variantId)?.[1]);
  return isYarnPackSize(grams) ? grams : 0;
}

export function groupRetailYarn(products) {
  const groups = new Map();
  for (const product of products.filter(isYarn)) {
    if (!product.variants.some(variant => yarnRollGrams(variant.id))) continue;
    const name = product.material?.split(',')[0].trim() || 'sợi';
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name).push(product);
  }
  return groups;
}

export function formatOrderYarn(item) {
  const unit = 'Phần 5 g';
  const grams = yarnRollGrams(item.variantId);
  if (grams) {
    return `${item.productName} · ${item.quantity} cuộn ${grams} g`;
  }
  if (!item.variantName?.startsWith(unit)) return null;
  const contents = item.variantName.slice(unit.length).replace(/^ · /, '');
  return [`${item.productName} · ${item.quantity * gramsPerYarnUnit} g`, contents]
    .filter(Boolean).join(' · ');
}
