class OrderError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const orderCodePattern = /^LENLY-[A-F0-9]{16}$/;
const variantIdPattern = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const gramsPerYarnUnit = 5;
const minMeasuredYarnGrams = 10;
const maxYarnUnits = 2000;
const legacyYarnPackSizes = [20, 50, 100];

function invalid(message) {
  return new OrderError(400, "INVALID_ORDER", message);
}

function cleanText(value) {
  return typeof value === "string" ? value.trim().replace(/\s+/g, " ") : "";
}

function emailValue(value) {
  const email = cleanText(value).toLowerCase();
  return email.length <= 254 && /^[a-z0-9._+%'-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(email) ? email : "";
}

function phoneValue(value) {
  const phone = cleanText(value).replace(/[ .-]/g, "").replace(/^\+84/, "0");
  return /^0[35789][0-9]{8}$/.test(phone) ? phone : "";
}

function voucherCode(value) {
  const code = cleanText(value).toUpperCase();
  if (code && !/^[A-Z0-9-]{2,32}$/.test(code)) {
    throw new OrderError(400, "VOUCHER_INVALID", "Mã voucher không hợp lệ.");
  }
  return code;
}

function contactDetails(body) {
  const recipient = cleanText(body?.recipient);
  const email = emailValue(body?.email);
  const phone = phoneValue(body?.phone);
  const address = cleanText(body?.address);
  if (recipient.length < 2 || recipient.length > 100) throw invalid("Vui lòng nhập họ tên người nhận hợp lệ.");
  if (!email || !phone) throw invalid("Vui lòng nhập email và số điện thoại Việt Nam hợp lệ.");
  if (address.length < 5 || address.length > 250) throw invalid("Vui lòng nhập địa chỉ cụ thể để shop giao hàng.");
  return { recipient, email, phone, address };
}

function normalizeItems(items, singleItems = false) {
  if (!Array.isArray(items) || items.length > 30) throw invalid("Danh sách món không hợp lệ.");
  const quantities = new Map();
  const limit = singleItems ? maxYarnUnits : 99;
  for (const item of items) {
    const id = item?.variantId;
    const quantity = item?.quantity;
    const packGrams = item?.packGrams;
    if (typeof id !== "string" || !variantIdPattern.test(id) || !Number.isInteger(quantity) || quantity < 1 || quantity > limit) {
      throw invalid("Biến thể hoặc số lượng sản phẩm không hợp lệ.");
    }
    if (packGrams !== undefined && (!singleItems || !legacyYarnPackSizes.includes(packGrams) ||
      quantity % (packGrams / gramsPerYarnUnit) !== 0)) {
      throw invalid("Quy cách gói len không hợp lệ.");
    }
    const key = packGrams ? id + ":" + packGrams : id;
    const total = (quantities.get(key)?.quantity ?? 0) + quantity;
    if (total > limit) throw invalid("Số lượng vượt giới hạn cho phép.");
    quantities.set(key, { variantId: id, quantity: total, ...(packGrams ? { packGrams } : {}) });
  }
  return [...quantities.values()].sort((a, b) => a.variantId.localeCompare(b.variantId)
    || (a.packGrams ?? 0) - (b.packGrams ?? 0));
}

function aggregateCartItems({ items, gifts = [] }) {
  const quantities = new Map();
  function add(variantId, quantity) {
    const total = (quantities.get(variantId) ?? 0) + quantity;
    if (total > maxYarnUnits) throw invalid(`Số lượng của ${variantId} trong toàn giỏ vượt giới hạn.`);
    quantities.set(variantId, total);
  }
  for (const item of items) add(item.variantId, item.quantity);
  for (const gift of gifts) for (const item of gift.items) add(item.variantId, item.quantity * gift.setQuantity);
  return [...quantities].sort(([a], [b]) => a.localeCompare(b))
    .map(([variantId, quantity]) => ({ variantId, quantity }));
}

function cartInput(body) {
  const areaId = cleanText(body?.areaId);
  if (!areaId || areaId.length > 64) throw invalid("Vui lòng chọn khu vực giao hàng.");
  const items = normalizeItems(body?.items, true);
  const rawGifts = body.gifts === undefined ? [] : body.gifts;
  if (!Array.isArray(rawGifts) || rawGifts.length > 30 || body.items.length + rawGifts.length > 30) {
    throw invalid("Đơn COD hỗ trợ tối đa 30 dòng hàng lẻ và bộ quà.");
  }
  const gifts = rawGifts.map(gift => {
    if (typeof gift?.giftSetId !== "string" || !variantIdPattern.test(gift.giftSetId)
      || !Number.isInteger(gift.setQuantity) || gift.setQuantity < 1 || gift.setQuantity > 99) {
      throw invalid("Mã bộ mẫu hoặc số bộ không hợp lệ.");
    }
    const selection = normalizeItems(gift.items);
    if (!selection.length) throw invalid("Bộ quà phải có ít nhất một món.");
    return { giftSetId: gift.giftSetId, setQuantity: gift.setQuantity, items: selection };
  });
  if (!items.length && !gifts.length) throw invalid("Đơn COD cần ít nhất một dòng hàng hoặc bộ quà.");
  // Giữ hình dạng payload cũ để yêu cầu M3 có thể gửi lại sau migration.
  const cart = { areaId, items, ...(gifts.length ? { gifts } : {}) };
  const paymentMethod = body.paymentMethod ?? "cod";
  if (paymentMethod !== "cod" && paymentMethod !== "sandbox") throw invalid("Phương thức thanh toán không hợp lệ.");
  if (paymentMethod !== "cod") cart.paymentMethod = paymentMethod;
  const code = voucherCode(body.voucherCode);
  if (code) cart.voucherCode = code;
  aggregateCartItems(cart);
  return cart;
}

module.exports = { OrderError, orderCodePattern, cleanText, emailValue, phoneValue, contactDetails, cartInput,
  aggregateCartItems, voucherCode, gramsPerYarnUnit, minMeasuredYarnGrams };
