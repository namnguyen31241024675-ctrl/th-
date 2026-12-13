const { OrderError, cleanText } = require("./validation");
const { transaction } = require("./service");
const { requestRefund } = require("./refunds");

const transitions = {
  awaiting_payment: ["cancelled"],
  pending: ["cancelled"],
  confirmed: ["preparing","cancelled"],
  preparing: ["shipping","cancelled"],
  shipping: ["completed","delivery_failed"],
  delivery_failed: ["shipping","cancelled"],
};

async function releaseVoucher(db, order, customerCancelled) {
  if (!order.voucher_code) return;
  await db.query(
    "UPDATE cod_orders o SET voucher_released_at=now() FROM shop_vouchers v "
    + "WHERE o.id=$1 AND o.voucher_released_at IS NULL AND o.voucher_code=v.code "
    + "AND v.ends_at > now() AND (NOT $2 OR v.return_on_customer_cancel)",
    [order.id, customerCancelled],
  );
}

function createFulfillment(pool) {
  async function update(code, body, actor, customerId = null) {
    return transaction(pool, async db => {
      const { rows: [order] } = await db.query(
        "SELECT *,subtotal-product_discount-voucher_discount+shipping_fee+redelivery_fee AS total "
        + "FROM cod_orders WHERE code=$1 AND ($2::bigint IS NULL OR account_id=$2) FOR UPDATE",
        [code,customerId],
      );
      if (!order) throw new OrderError(404,"ORDER_NOT_FOUND","Không tìm thấy đơn hàng.");
      const next = body?.action;
      const reason = cleanText(body?.reason);
      if (reason.length > 500) throw new OrderError(400,"INVALID_REASON","Lý do tối đa 500 ký tự.");
      const customer = Boolean(customerId) || actor === "guest";
      if (customer && (next !== "cancelled" || !["awaiting_payment","pending"].includes(order.status))) {
        throw new OrderError(403,"ACTION_FORBIDDEN","Đơn đang ở bước không cho khách tự hủy.");
      }
      let redeliveryFee = order.redelivery_fee;
      let paid = order.paid_amount;
      let paymentStatus = order.payment_status;
      if (next === "return_stock" && ["cancelled","delivery_failed"].includes(order.status)
        && order.stock_issued_at && !order.stock_returned_at && body.checked === true) {
        await db.query(
          "UPDATE product_variants v SET stock_quantity=v.stock_quantity+i.quantity "
          + "FROM cod_order_items i WHERE i.order_id=$1 AND i.variant_id=v.id", [order.id]);
        await db.query("UPDATE cod_orders SET stock_returned_at=now() WHERE id=$1", [order.id]);
      } else {
        if (!transitions[order.status]?.includes(next) || (["cancelled","delivery_failed"].includes(next) && !reason)) {
          throw new OrderError(409,"INVALID_TRANSITION","Trạng thái hiện tại hoặc lý do chưa phù hợp.");
        }
        if (next === "shipping" && order.status === "delivery_failed") {
          const fee = body.redeliveryFee ?? 0;
          const agreed = new Date(body.agreedAt);
          if (order.delivery_failures !== 1 || body.customerAgreed !== true || order.stock_returned_at
            || !Number.isInteger(fee) || fee < 0 || fee > 1_000_000
            || !Number.isFinite(+agreed) || agreed > new Date() || Date.now() - +agreed > 86400_000) {
            throw new OrderError(409,"REDELIVERY_INVALID","Chỉ giao lại một lần trong 24 giờ sau khi khách đồng ý.");
          }
          redeliveryFee = fee;
        }
        if (next === "shipping" && !order.stock_issued_at) {
          const { rows } = await db.query(
            "SELECT v.id,v.stock_quantity,i.quantity FROM cod_order_items i JOIN product_variants v ON v.id=i.variant_id "
            + "WHERE i.order_id=$1 ORDER BY v.id FOR UPDATE OF v", [order.id]);
          if (rows.some(row => row.stock_quantity < row.quantity)) {
            throw new OrderError(409,"PHYSICAL_STOCK_SHORT","Tồn thực tế không đủ. Ghi nhận thiếu hàng và xử lý hủy/hoàn.");
          }
          await db.query(
            "UPDATE product_variants v SET stock_quantity=v.stock_quantity-i.quantity "
            + "FROM cod_order_items i WHERE i.order_id=$1 AND i.variant_id=v.id", [order.id]);
          await db.query("UPDATE cod_orders SET stock_issued_at=now() WHERE id=$1", [order.id]);
        }
        if (next === "completed") {
          if (order.payment_method === "cod" && body.collected !== true) {
            throw new OrderError(409,"PAYMENT_REQUIRED","Cần xác nhận giao thành công và đã thu tiền COD.");
          }
          if (order.payment_method === "sandbox" && paid !== order.total
            && !(body.collected === true && order.redelivery_fee > 0 && paid === order.total - order.redelivery_fee)) {
            throw new OrderError(409,"PAYMENT_REQUIRED","Đơn online cần đã được thanh toán đủ.");
          }
          paid = order.total;
          paymentStatus = "paid";
        }
        if (next === "cancelled") {
          await releaseVoucher(db, order, customer || body.customerCancelled === true);
          if (paid) {
            const fee = body.returnCost ?? 0;
            if (!Number.isInteger(fee) || fee < 0 || fee > paid
              || (fee && (order.status !== "delivery_failed" || body.customerFault !== true || body.customerNotified !== true))) {
              throw new OrderError(400,"INVALID_RETURN_COST","Chỉ trừ chi phí thực tế đã báo khách khi giao thất bại do lỗi khách.");
            }
            const refundable = paid - fee;
            if (refundable) paymentStatus = "refund_pending";
            await requestRefund(db,{ readyId:order.id, amount:refundable, reason, method:order.payment_method === "sandbox"
              ? "Thanh toán online" : "Theo thỏa thuận với khách", email:order.email, code });
          }
        }
        await db.query(
          "UPDATE cod_orders SET status=$2,payment_status=$3,paid_amount=$4,redelivery_fee=$5,"
          + "delivery_failures=delivery_failures+CASE WHEN $2='delivery_failed' THEN 1 ELSE 0 END WHERE id=$1",
          [order.id,next,paymentStatus,paid,redeliveryFee]);
      }
      await db.query("INSERT INTO cod_order_events(order_id,event,actor,details) VALUES($1,$2,$3,$4)",
        [order.id,next,actor,{ reason, redeliveryFee, returnCost:body.returnCost ?? 0 }]);
      return { code,status:next === "return_stock" ? order.status : next,paymentStatus };
    });
  }
  return { update };
}

module.exports = { createFulfillment };
