const { createHmac, randomBytes, randomUUID, timingSafeEqual } = require("node:crypto");
const { OrderError, cleanText, emailValue, phoneValue, orderCodePattern } = require("./validation");
const { transaction } = require("./service");
const { customEvent } = require("./custom");
const { requestRefund } = require("./refunds");

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const compactRef = /^([0-9a-f]{8})([0-9a-f]{4})([0-9a-f]{4})([0-9a-f]{4})([0-9a-f]{12})$/i;
const noPayment = () => new OrderError(404, "PAYMENT_NOT_FOUND", "Không tìm thấy giao dịch phù hợp.");
const checkedSignature = (actual, expected) => typeof actual === "string"
  && actual.length === expected.length && timingSafeEqual(Buffer.from(actual), Buffer.from(expected));
const demoSecret = randomBytes(32);
const demoToken = id => createHmac("sha256", demoSecret).update(id).digest("hex");
const vietnamTime = value => new Date(+new Date(value) + 7 * 3600_000).toISOString().slice(0,19).replace(/\D/g,"");

function vnpSettings() {
  const merchant = process.env.M4_VNPAY_TMN_CODE?.trim();
  const secret = process.env.M4_VNPAY_HASH_SECRET?.trim();
  const url = process.env.M4_PUBLIC_ORIGIN;
  if (!/^[a-z0-9]{8}$/i.test(merchant ?? "") || !secret || /^(vnp_HashSecret|M4_VNPAY_HASH_SECRET)$/i.test(secret)
    || !url || !/^https:\/\/[^/]+\/?$/.test(url)) {
    throw new OrderError(503, "VNPAY_NOT_CONFIGURED", "Chưa cấu hình tài khoản VNPay Sandbox và URL HTTPS.");
  }
  return { merchant, secret, url: url.replace(/\/$/, "") };
}

function canonical(params) {
  return new URLSearchParams(Object.keys(params).sort().map(key => [key, params[key]])).toString();
}

function vnpHash(params, secret) {
  return createHmac("sha512", secret).update(canonical(params)).digest("hex");
}

function paymentLink(payment, ip) {
  if (payment.provider === "demo") {
    return "/payment-m4.html?id=" + payment.id + "&ticket=" + demoToken(payment.id);
  }
  const config = vnpSettings();
  const params = {
    vnp_Version:"2.1.0", vnp_Command:"pay", vnp_TmnCode:config.merchant,
    vnp_Amount:payment.amount * 100, vnp_CurrCode:"VND", vnp_TxnRef:payment.id.replaceAll("-",""),
    vnp_OrderInfo:"Thanh toan don Lenly " + payment.id.replaceAll("-",""),
    vnp_OrderType:"other", vnp_Locale:"vn", vnp_ReturnUrl:config.url + "/payment-m4.html",
    vnp_IpAddr:(ip ?? "127.0.0.1").replace(/^::ffff:/,""),
    vnp_CreateDate:vietnamTime(payment.created_at), vnp_ExpireDate:vietnamTime(payment.expires_at),
  };
  return "https://sandbox.vnpaytest.vn/paymentv2/vpcpay.html?" + canonical(params) + "&vnp_SecureHash=" + vnpHash(params, config.secret);
}

function availablePayments() {
  if (process.env.M4_PAYMENT_MODE === "demo") return { enabled:true, provider:"demo" };
  try { vnpSettings(); return { enabled:true, provider:"vnpay" }; }
  catch { return { enabled:false, provider:null }; }
}

async function orderLock(db, readyId, customId) {
  if (readyId) {
    return (await db.query(
      "SELECT *, subtotal-product_discount-voucher_discount+shipping_fee+redelivery_fee AS total "
      + "FROM cod_orders WHERE id=$1 FOR UPDATE", [readyId])).rows[0];
  }
  return (await db.query(
    "SELECT o.*,q.deposit,q.subtotal+q.shipping_fee AS total,r.account_id,r.details->'contact'->>'email' AS email "
    + "FROM custom_orders o JOIN custom_quotes q ON q.request_id=o.request_id AND q.version=o.quote_version "
    + "JOIN custom_requests r ON r.id=o.request_id WHERE o.request_id=$1 FOR UPDATE OF o", [customId])).rows[0];
}

function createPayments(pool) {
  async function result(ref, account) {
    const compact = typeof ref === "string" && ref.match(compactRef);
    const id = compact ? compact.slice(1).join("-") : ref;
    if (typeof id !== "string" || !uuid.test(id)) throw noPayment();
    const { rows:[payment] } = await pool.query(
      "SELECT o.code, p.amount, p.provider, o.status AS \"orderStatus\", o.payment_status AS \"orderPaymentStatus\", "
      + "CASE WHEN p.status='pending' AND p.expires_at<=now() THEN 'expired' ELSE p.status END AS status, "
      + "r.status AS \"refundStatus\", "
      + "(o.status='awaiting_payment' AND o.expires_at>now() "
      + "AND (p.status IN ('failed','cancelled') OR p.status='pending' AND p.expires_at<=now())) AS \"canRetry\" "
      + "FROM shop_payments p JOIN cod_orders o ON o.id=p.cod_order_id "
      + "LEFT JOIN shop_refunds r ON r.payment_id=p.id WHERE p.id=$1 AND o.account_id=$2",
      [id,account.id],
    );
    if (!payment) throw noPayment();
    return payment;
  }

  async function start(body, account, ip) {
    const kind = body?.kind;
    if (!["ready","deposit","balance"].includes(kind)) throw noPayment();
    const provider = process.env.M4_PAYMENT_MODE === "demo" ? "demo" : "vnpay";
    if (provider === "vnpay") vnpSettings();
    return transaction(pool, async db => {
      let readyId;
      let customId;
      if (kind === "ready") {
        const code = cleanText(body.code).toUpperCase();
        const contact = cleanText(body.contact);
        if (!orderCodePattern.test(code)) throw noPayment();
        const found = await db.query(
          "SELECT id FROM cod_orders WHERE code=$1 AND (account_id=$2 OR (account_id IS NULL AND (email=$3 OR phone=$4)))",
          [code, account?.id ?? null, emailValue(contact), phoneValue(contact)]);
        readyId = found.rows[0]?.id;
        if (!readyId) throw noPayment();
      } else {
        customId = body.requestId;
        if (!account || !uuid.test(customId ?? "")) throw noPayment();
      }
      const order = await orderLock(db, readyId, customId);
      if (!order || (customId && account.id !== order.account_id)) throw noPayment();
      const allowed = kind === "ready" ? order.status === "awaiting_payment" && order.payment_method === "sandbox"
        : kind === "deposit" ? order.status === "awaiting_deposit" : order.status === "packed";
      const deadline = kind === "balance" ? Infinity : +new Date(order.expires_at);
      const end = new Date(Math.min(deadline, Date.now() + 25 * 60_000));
      const amount = kind === "deposit" ? order.deposit : order.total - order.paid_amount;
      if (!allowed || end <= new Date() || amount <= 0) {
        throw new OrderError(409, "PAYMENT_CLOSED", "Đơn đã hết hạn hoặc chưa ở bước thanh toán.");
      }
      const { rows: [pending] } = await db.query(
        "SELECT * FROM shop_payments WHERE kind=$1 AND provider=$2 AND status='pending' AND expires_at>now() "
        + "AND (cod_order_id=$3 OR custom_request_id=$4) ORDER BY created_at DESC LIMIT 1",
        [kind,provider,readyId ?? null,customId ?? null]);
      const payment = pending ?? (await db.query(
        "INSERT INTO shop_payments(id,cod_order_id,custom_request_id,kind,amount,provider,expires_at) "
        + "VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *",
        [randomUUID(),readyId ?? null,customId ?? null,kind,amount,provider,end])).rows[0];
      if (readyId) await db.query("UPDATE cod_orders SET payment_status='processing' WHERE id=$1", [readyId]);
      return { id: payment.id, provider, amount: payment.amount, expiresAt: payment.expires_at, url: paymentLink(payment, ip) };
    });
  }

  async function record({ id, provider, amount, outcome, gatewayReference }) {
    if (!uuid.test(id ?? "")) throw noPayment();
    return transaction(pool, async db => {
      const { rows: [previous] } = await db.query("SELECT * FROM shop_payments WHERE id=$1 AND provider=$2", [id,provider]);
      if (!previous) throw noPayment();
      const readyId = previous.cod_order_id;
      const customId = previous.custom_request_id;
      const order = await orderLock(db, readyId, customId);
      const { rows: [payment] } = await db.query("SELECT * FROM shop_payments WHERE id=$1 FOR UPDATE", [id]);
      if (amount !== payment.amount) throw new OrderError(400, "AMOUNT_MISMATCH", "Số tiền giao dịch không khớp.");
      if (payment.status === "paid" || (payment.status !== "pending" && outcome !== "paid")) {
        return { duplicate:true, status:payment.status };
      }
      if (outcome === "paid") {
        await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1,1))", [provider + ":" + gatewayReference]);
        const duplicate = await db.query("SELECT id FROM shop_payments WHERE provider=$1 AND gateway_reference=$2", [provider,gatewayReference]);
        if (duplicate.rowCount) {
          throw new OrderError(409, "DUPLICATE_REFERENCE", "Mã giao dịch đã được ghi nhận cho một phiên khác.");
        }
      }
      await db.query("UPDATE shop_payments SET status=$2,gateway_reference=$3 WHERE id=$1", [id,outcome,outcome === "paid" ? gatewayReference : null]);
      if (outcome !== "paid") {
        if (readyId && order.status === "awaiting_payment") {
          await db.query("UPDATE cod_orders SET payment_status='payment_failed' WHERE id=$1", [readyId]);
        }
        return { status:outcome };
      }
      const target = payment.kind === "ready" ? "awaiting_payment" : payment.kind === "deposit" ? "awaiting_deposit" : "packed";
      const expired = payment.kind !== "balance" && +new Date(order.expires_at) <= Date.now();
      const expected = payment.kind === "deposit" ? order.deposit : order.total - order.paid_amount;
      const timely = order.status === target && !expired && amount === expected;
      if (!timely) {
        if (readyId && (order.status === "awaiting_payment" || ["cancelled","expired"].includes(order.status))) {
          await db.query("UPDATE cod_orders SET status='cancelled',payment_status='refund_pending',paid_amount=paid_amount+$2,"
            + "voucher_released_at=CASE WHEN EXISTS (SELECT 1 FROM shop_vouchers v WHERE v.code=cod_orders.voucher_code AND v.ends_at>now()) "
            + "THEN coalesce(voucher_released_at,now()) ELSE voucher_released_at END WHERE id=$1", [readyId,amount]);
        } else if (customId && (order.status === "awaiting_deposit" || order.status === "cancelled")) {
          await db.query("UPDATE custom_orders SET status='cancelled',payment_status='refund_pending',paid_amount=paid_amount+$2 WHERE request_id=$1", [customId,amount]);
        }
        await requestRefund(db, { readyId, customId, paymentId:id, amount, reason:"Tiền đến sau hạn hoặc giao dịch không còn áp dụng.",
          method:provider === "vnpay" ? "VNPay Sandbox" : "Thanh toán thử nghiệm", email:order.email, code:order.code ?? customId });
      } else if (readyId) {
        await db.query("UPDATE cod_orders SET status='pending',payment_status='paid',paid_amount=$2,expires_at='infinity' WHERE id=$1", [readyId,amount]);
      } else if (payment.kind === "deposit") {
        await db.query("UPDATE custom_orders SET status='queued',payment_status='deposited',paid_amount=$2 WHERE request_id=$1", [customId,amount]);
      } else {
        await db.query("UPDATE custom_orders SET payment_status='paid',paid_amount=paid_amount+$2 WHERE request_id=$1", [customId,amount]);
      }
      const action = timely ? payment.kind + "_paid" : "late_payment";
      if (readyId) await db.query(
        "INSERT INTO cod_order_events(order_id,event,actor,details) VALUES($1,$2,'payment',$3)", [readyId,action,{ amount, id }]);
      else await customEvent(db, customId, action, "payment", { amount, id });
      return { status:outcome, refundPending:!timely };
    });
  }

  async function demo(body) {
    if (process.env.M4_PAYMENT_MODE !== "demo" || !uuid.test(body?.id ?? "")
      || !/^[a-f0-9]{64}$/.test(body.ticket ?? "") || !checkedSignature(body.ticket, demoToken(body.id))
      || !["paid","failed","cancelled"].includes(body.outcome)) {
      throw noPayment();
    }
    const { rows:[payment] } = await pool.query("SELECT amount FROM shop_payments WHERE id=$1 AND provider='demo'", [body.id]);
    if (!payment) throw noPayment();
    return record({ id:body.id, provider:"demo", amount:payment.amount, outcome:body.outcome, gatewayReference:"demo:" + body.id });
  }

  async function ipn(query) {
    const config = vnpSettings();
    const hash = query.vnp_SecureHash;
    const params = Object.fromEntries(Object.entries(query).filter(([key,value]) =>
      key.startsWith("vnp_") && !["vnp_SecureHash","vnp_SecureHashType"].includes(key) && typeof value === "string"));
    if (!/^[a-f0-9]{128}$/i.test(hash ?? "") || !checkedSignature(hash.toLowerCase(), vnpHash(params,config.secret))
      || params.vnp_TmnCode !== config.merchant) return { RspCode:"97", Message:"Invalid checksum" };
    const ref = params.vnp_TxnRef?.match(compactRef);
    if (!ref) return { RspCode:"01", Message:"Order not found" };
    if (!/^\d{3,14}$/.test(params.vnp_Amount ?? "") || Number(params.vnp_Amount) % 100 !== 0) {
      return { RspCode:"04", Message:"Invalid amount" };
    }
    const paid = params.vnp_ResponseCode === "00" && params.vnp_TransactionStatus === "00";
    if (paid && !/^\d{1,20}$/.test(params.vnp_TransactionNo ?? "")) return { RspCode:"99", Message:"Invalid transaction" };
    try {
      const result = await record({ id:ref.slice(1).join("-"), provider:"vnpay", amount:Number(params.vnp_Amount)/100,
        outcome:paid ? "paid" : params.vnp_ResponseCode === "24" ? "cancelled" : "failed",
        gatewayReference:params.vnp_TransactionNo });
      return result.duplicate ? { RspCode:"02", Message:"Already confirmed" } : { RspCode:"00", Message:"Confirm success" };
    } catch (error) {
      const code = { PAYMENT_NOT_FOUND:"01", AMOUNT_MISMATCH:"04", DUPLICATE_REFERENCE:"02" }[error.code] ?? "99";
      return { RspCode:code, Message:"Payment reconciliation rejected" };
    }
  }

  return { start, demo, ipn, result };
}

module.exports = { createPayments, availablePayments };
