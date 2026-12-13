const { OrderError } = require("./validation");
const packagingCategories = new Set(["goi-qua-hop", "goi-qua-no", "goi-qua-thiep"]);
const isGiftPackaging = category => packagingCategories.has(category);
const craftingCategories = new Set(["len-soi", "phu-lieu", "dung-cu"]);
const customGiftSetId = "GIFT-TU-CHON";

async function giftTemplates(db) {
  const { rows } = await db.query(`
    SELECT g.id, g.name,
      COALESCE(json_agg(json_build_object('productId', p.id, 'variantId', v.id, 'quantity', i.default_quantity)
        ORDER BY v.id) FILTER (WHERE i.default_quantity > 0), '[]'::json) AS items,
      COALESCE(array_agg(v.id ORDER BY v.id) FILTER (WHERE v.id IS NOT NULL), '{}') AS "allowedVariantIds"
    FROM gift_sets g
    LEFT JOIN gift_set_variants i ON i.gift_set_id = g.id
    LEFT JOIN product_variants v ON v.id = i.variant_id
    LEFT JOIN products p ON p.id = v.product_id
    WHERE g.is_active
    GROUP BY g.id, g.name ORDER BY g.id
  `);
  return rows;
}

async function resolveGifts(db, gifts, variants) {
  if (!gifts?.length) return [];
  const templates = new Map((await giftTemplates(db)).map(gift => [gift.id, gift]));
  return gifts.map(gift => {
    const custom = gift.giftSetId === customGiftSetId;
    const template = templates.get(gift.giftSetId);
    if (!custom && !template) throw new OrderError(409, "GIFT_UNAVAILABLE", `Bộ quà ${gift.giftSetId} đã ngừng bán hoặc không tồn tại.`);
    const packaging = new Set();
    let hasProduct = false;
    for (const item of gift.items) {
      const category = variants.get(item.variantId)?.categoryId;
      if (isGiftPackaging(category)) {
        if (item.quantity !== 1 || packaging.has(category)) {
          throw new OrderError(400, "INVALID_GIFT_PACKAGING", "Mỗi bộ chỉ chọn tối đa một hộp, một nơ và một thiệp.");
        }
        packaging.add(category);
        continue;
      }
      if (custom && (!category || craftingCategories.has(category))) {
        throw new OrderError(409, "GIFT_ITEM_UNAVAILABLE", "Bộ quà tự chọn chỉ nhận thành phẩm và phụ kiện gói quà.");
      }
      if (!custom && !template.allowedVariantIds.includes(item.variantId)) {
        throw new OrderError(409, "GIFT_ITEM_UNAVAILABLE", `Biến thể ${item.variantId} không còn được chọn trong bộ ${template.name}. Hãy chỉnh lại bộ trong giỏ.`);
      }
      hasProduct = true;
    }
    if (!hasProduct) throw new OrderError(400, "INVALID_GIFT_PACKAGING", "Bộ quà cần ít nhất một sản phẩm bên trong.");
    return { ...gift, name: custom ? "Bộ quà tự chọn" : template.name };
  });
}

function splitOrderItems(items, gifts) {
  if (!gifts?.length) return {};
  const giftQuantities = new Map();
  for (const gift of gifts) for (const item of gift.items) {
    giftQuantities.set(item.variantId, (giftQuantities.get(item.variantId) ?? 0) + item.quantity * gift.setQuantity);
  }
  const singleItems = items.map(item => ({
    ...item, quantity: item.quantity - (giftQuantities.get(item.variantId) ?? 0),
  })).filter(item => item.quantity > 0);
  return { singleItems, giftSets: gifts };
}

module.exports = { giftTemplates, resolveGifts, splitOrderItems, isGiftPackaging, customGiftSetId };
