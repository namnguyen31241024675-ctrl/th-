const nodemailer = require("nodemailer");

function confirmationText(order) {
  const money = amount => `${new Intl.NumberFormat("vi-VN").format(amount)} đ`;
  return [
    `Lenly đã nhận đơn ${order.code}.`,
    order.payment_method === "sandbox" ? "Trạng thái lúc đặt: Chờ thanh toán." : "Trạng thái lúc đặt: Chờ xác nhận.",
    order.payment_method === "sandbox" ? "Phương thức: Thanh toán thử nghiệm." : "Thanh toán: COD khi nhận hàng.",
    "",
    ...order.lines.map(line => `${line.product_name} · ${line.variant_name} × ${line.quantity} · ${money(line.unit_price)} / món`),
    ...order.gift_sets.flatMap(gift => [
      `Cấu hình gói: ${gift.name} × ${gift.setQuantity} bộ · ${money(gift.unitPrice)}/bộ${gift.hasPackaging ? '.' : ', gói cơ bản miễn phí.'}`,
      ...gift.items.map(item => `  ${item.productName} × ${item.quantity}/bộ`),
    ]),
    `Tiền hàng: ${money(order.subtotal)}`,
    ...(order.product_discount ? [`Khuyến mãi: -${money(order.product_discount)}`] : []),
    ...(order.voucher_discount ? [`Voucher: -${money(order.voucher_discount)}`] : []),
    `Phí giao: ${money(order.shipping_fee)}`,
    `Tổng thanh toán: ${money(order.subtotal + order.shipping_fee - order.product_discount - order.voucher_discount)}`,
    "",
    "Dùng mã đơn và email hoặc số điện thoại đã đặt để tra cứu trên Lenly.",
  ].join("\n");
}

function startOrderMail(pool) {
  const host = process.env.M3_SMTP_HOST;
  const from = process.env.M3_SMTP_FROM;
  if (!host || !from) return;
  const user = process.env.M3_SMTP_USER;
  const secure = process.env.M3_SMTP_SECURE === "1";
  const transport = nodemailer.createTransport({
    host,
    port: Number(process.env.M3_SMTP_PORT || (secure ? 465 : 587)),
    secure,
    requireTLS: !secure && !["127.0.0.1", "localhost", "::1"].includes(host),
    auth: user ? { user, pass: process.env.M3_SMTP_PASSWORD || "" } : undefined,
    connectionTimeout: 10_000,
    socketTimeout: 20_000,
  });

  // Giữ lượt gửi trong một lease để các tiến trình không gửi song song.
  async function sendNext() {
    const { rows: [job] } = await pool.query(`
      UPDATE cod_pending_emails SET next_attempt_at = now() + interval '5 minutes'
      WHERE order_id = (
        SELECT order_id FROM cod_pending_emails
        WHERE sent_at IS NULL AND next_attempt_at <= now()
        ORDER BY created_at LIMIT 1 FOR UPDATE SKIP LOCKED
      )
      RETURNING order_id, recipient_email
    `);
    if (!job) {
      const { rows:[notice] } = await pool.query(
        "UPDATE shop_outbox SET next_attempt_at=now()+interval '5 minutes' WHERE id=("
        + "SELECT id FROM shop_outbox WHERE sent_at IS NULL AND next_attempt_at<=now() "
        + "ORDER BY id LIMIT 1 FOR UPDATE SKIP LOCKED) RETURNING id,recipient,subject,message");
      if (notice) {
        await transport.sendMail({from,to:{address:notice.recipient},subject:notice.subject,text:notice.message});
        await pool.query("UPDATE shop_outbox SET sent_at=now() WHERE id=$1",[notice.id]);
      }
      return;
    }
    const { rows: [order] } = await pool.query(`
      SELECT o.code, o.subtotal, o.shipping_fee, o.gift_sets, o.product_discount, o.voucher_discount, o.payment_method, json_agg(
        json_build_object('product_name', i.product_name, 'variant_name', i.variant_name,
          'quantity', i.quantity, 'unit_price', i.unit_price) ORDER BY i.variant_id
        ) AS lines
      FROM cod_orders o JOIN cod_order_items i ON i.order_id = o.id
      WHERE o.id = $1 GROUP BY o.id
    `, [job.order_id]);
    await transport.sendMail({
      from,
      to: { address: job.recipient_email },
      subject: `Lenly nhận đơn ${order.code}`,
      text: confirmationText(order),
    });
    await pool.query("UPDATE cod_pending_emails SET sent_at = now() WHERE order_id = $1", [job.order_id]);
  }

  let sending = false;
  async function run() {
    if (sending) return;
    sending = true;
    try {
      await sendNext();
    } catch (error) {
      console.error("Email xác nhận COD:", error.code ?? error.name);
    } finally {
      sending = false;
    }
  }
  const timer = setInterval(run, 5_000);
  timer.unref();
}

module.exports = { startOrderMail };
