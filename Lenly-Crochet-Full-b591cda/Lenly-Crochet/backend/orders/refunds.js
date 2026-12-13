const { OrderError } = require("./validation");

async function queueMail(db, to, subject, text) {
  await db.query("INSERT INTO shop_outbox(recipient,subject,message) VALUES($1,$2,$3)", [to, subject, text]);
}

function businessDays(value, count) {
  const day = new Date(+value + 7 * 3600_000);
  while (count > 0) {
    day.setUTCDate(day.getUTCDate() + 1);
    if (day.getUTCDay() !== 0 && day.getUTCDay() !== 6) count -= 1;
  }
  return new Date(+day - 7 * 3600_000);
}

async function requestRefund(db, { readyId, customId, paymentId, amount, reason, method, email, code }) {
  if (!amount) return;
  const { rows: [refund] } = await db.query(
    "INSERT INTO shop_refunds(cod_order_id,custom_request_id,payment_id,amount,reason,method,submit_by,due_at) "
    + "VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT (payment_id) DO NOTHING RETURNING *",
    [readyId ?? null, customId ?? null, paymentId ?? null, amount, reason, method,
      businessDays(new Date(),1), businessDays(new Date(),6)],
  );
  if (refund) {
    await queueMail(db, email, "Lenly tiếp nhận hoàn tiền " + code, [
      "Mã đơn: " + code, "Lý do: " + reason, "Số tiền dự kiến: " + amount + " đồng",
      "Phương thức: " + method, "Dự kiến 3–5 ngày làm việc tính từ khi đơn vị thanh toán tiếp nhận.",
    ].join("\n"));
  }
}

async function settleRefund(db, id, action, reference, actor) {
  if (!/^[1-9][0-9]{0,17}$/.test(String(id)) || !["refunding","refunded","refund_failed"].includes(action)
    || typeof reference !== "string" || reference.trim().length < 3 || reference.length > 250) {
    throw new OrderError(400, "INVALID_REFUND", "Cần ghi kết quả và mã tham chiếu/lý do xử lý hoàn tiền.");
  }
  const { rows: [refund] } = await db.query(
    "UPDATE shop_refunds SET status=$2, reference=$3, handled_at=now(), handled_by=$4,"
    + "submitted_at=CASE WHEN $2='refunding' THEN now() ELSE submitted_at END,"
    + "due_at=CASE WHEN $2='refunding' THEN $5 ELSE due_at END WHERE id=$1 AND "
    + "(($2='refunding' AND status IN ('refund_pending','refund_failed')) OR ($2<>'refunding' AND status='refunding')) RETURNING *",
    [id, action, reference.trim(), actor, businessDays(new Date(),5)],
  );
  if (!refund) throw new OrderError(409, "REFUND_ALREADY_HANDLED", "Yêu cầu hoàn đã đóng hoặc không tồn tại.");
  const table = refund.cod_order_id ? "cod_orders" : "custom_orders";
  const key = refund.cod_order_id ? "id" : "request_id";
  const link = refund.cod_order_id ? "cod_order_id" : "custom_request_id";
  const order = refund.cod_order_id ?? refund.custom_request_id;
  await db.query(
    "UPDATE " + table + " SET payment_status = CASE "
    + "WHEN EXISTS (SELECT 1 FROM shop_refunds WHERE " + link + "=$1 AND status='refund_pending') THEN 'refund_pending' "
    + "WHEN EXISTS (SELECT 1 FROM shop_refunds WHERE " + link + "=$1 AND status='refunding') THEN 'refunding' "
    + "WHEN EXISTS (SELECT 1 FROM shop_refunds WHERE " + link + "=$1 AND status='refund_failed') THEN 'refund_failed' "
    + "ELSE 'refunded' END WHERE " + key + "=$1 AND payment_status LIKE 'refund%'",
    [order],
  );
  return refund;
}

module.exports = { queueMail, requestRefund, settleRefund };
