const { OrderError } = require("./validation");

const shippingFees = { inner: 20_000, outer: 30_000, other: 40_000 };
const activeProductPromotions = `
  SELECT DISTINCT ON (product_id) product_id, percent, combinable
  FROM shop_promotions
  WHERE enabled AND starts_at <= now() AND (ends_at IS NULL OR ends_at > now())
  ORDER BY product_id, percent DESC, id DESC
`;

function shippingFee(area, netSubtotal) {
  return netSubtotal >= 300_000 ? 0 : (area.fee ?? shippingFees[area.zone]);
}

function voucherError(message) {
  return new OrderError(422, "VOUCHER_INVALID", message);
}

async function prices(db, variants, code) {
  const productIds = [...new Set(variants.map(item => item.productId))];
  const promotions = await db.query(
    `SELECT * FROM (${activeProductPromotions}) AS active WHERE product_id = ANY($1::text[])`, [productIds],
  );
  const byProduct = new Map(promotions.rows.map(row => [row.product_id, row]));
  let subtotal = 0;
  let productDiscount = 0;
  const discounted = [];
  for (const item of variants) {
    const original = item.unitPrice * item.quantity;
    const promotion = byProduct.get(item.productId);
    const reduction = promotion ? Math.floor(original * promotion.percent / 100) : 0;
    subtotal += original;
    productDiscount += reduction;
    discounted.push({ ...item, net: original - reduction, combinable: promotion?.combinable !== false });
  }
  if (!code) return { subtotal, productDiscount, voucherDiscount: 0, voucherCode: null };
  const { rows: [voucher] } = await db.query(
    "SELECT v.*, (SELECT count(*)::int FROM cod_orders o WHERE o.voucher_code = v.code "
    + "AND o.voucher_released_at IS NULL "
    + "AND (o.status NOT IN ('pending','awaiting_payment') OR o.expires_at > now())) AS used "
    + "FROM shop_vouchers v WHERE v.code = $1 AND v.enabled AND v.starts_at <= now() AND v.ends_at > now()", [code],
  );
  if (!voucher || voucher.used >= voucher.max_uses) {
    throw voucherError("Voucher không còn hiệu lực hoặc đã hết lượt sử dụng.");
  }
  if (subtotal - productDiscount < voucher.minimum) {
    throw voucherError("Tiền hàng sau khuyến mãi chưa đạt mức tối thiểu của voucher.");
  }
  const eligible = discounted.filter(item =>
    (!voucher.category_id || item.categoryId === voucher.category_id)
    && (!voucher.product_id || item.productId === voucher.product_id));
  if (eligible.some(item => !item.combinable)) {
    throw voucherError("Voucher không thể kết hợp với khuyến mãi của sản phẩm áp dụng.");
  }
  const eligibleTotal = eligible.reduce((sum, item) => sum + item.net, 0);
  if (!eligibleTotal) throw voucherError("Giỏ không có sản phẩm thuộc phạm vi voucher.");
  const requested = voucher.kind === "fixed"
    ? voucher.amount : Math.floor(eligibleTotal * voucher.amount / 100);
  const voucherDiscount = Math.min(requested, eligibleTotal, voucher.max_discount ?? Infinity);
  if (!voucherDiscount || productDiscount + voucherDiscount > Math.floor(subtotal / 2)) {
    throw voucherError("Không áp dụng voucher vì tổng ưu đãi vượt 50% giá gốc hoặc mức giảm bằng 0.");
  }
  return { subtotal, productDiscount, voucherDiscount, voucherCode: code };
}

module.exports = { activeProductPromotions, prices, shippingFee };
