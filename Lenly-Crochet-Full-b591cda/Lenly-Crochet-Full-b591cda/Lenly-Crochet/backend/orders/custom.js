const { randomUUID } = require("node:crypto");
const { OrderError, cleanText, contactDetails } = require("./validation");
const { transaction } = require("./service");
const { shippingFee } = require("./pricing");
const { requestRefund, queueMail } = require("./refunds");

const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const dateFormat = /^\d{4}-\d{2}-\d{2}$/;
const dayInVietnam = value => new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Ho_Chi_Minh" }).format(value);
const missing = () => new OrderError(404, "CUSTOM_NOT_FOUND", "Không tìm thấy yêu cầu đặt làm.");

function requireDate(value, minimum) {
  const date = typeof value === "string" && dateFormat.test(value) ? new Date(value + "T00:00:00Z") : null;
  if (!date || !Number.isFinite(+date) || date.toISOString().slice(0, 10) !== value || value < minimum) {
    throw new OrderError(400, "INVALID_DATE", "Ngày nhận hoặc ngày cam kết không hợp lệ.");
  }
  return value;
}

function imagesFrom(body, kind) {
  const images = body?.images ?? [];
  if (!Array.isArray(images) || images.length > (kind === "F13" ? 3 : 0)) {
    throw new OrderError(400, "INVALID_ATTACHMENTS", "F13 cho phép tối đa 3 ảnh tham khảo.");
  }
  return images.map(image => {
    const encoded = image?.data;
    const mime = image?.mime;
    const max = 5 * 1024 * 1024;
    if (typeof encoded !== "string" || encoded.length > 4 * Math.ceil(max / 3)
      || !["image/jpeg", "image/png", "image/webp"].includes(mime)) {
      throw new OrderError(400, "INVALID_ATTACHMENT", "Chỉ nhận JPG, PNG hoặc WebP, tối đa 5 MB mỗi ảnh.");
    }
    const content = Buffer.from(encoded, "base64");
    const header = content.subarray(0, 12);
    const valid = mime === "image/jpeg" ? header.subarray(0, 3).equals(Buffer.from([255,216,255]))
      : mime === "image/png" ? header.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]))
        : header.toString("ascii", 0, 4) === "RIFF" && header.toString("ascii", 8, 12) === "WEBP";
    if (!valid || content.length > max || content.toString("base64") !== encoded) {
      throw new OrderError(400, "INVALID_ATTACHMENT", "Nội dung ảnh không hợp lệ.");
    }
    return { mime, content };
  });
}

async function fields(db, body, kind, account, requestedMinimum) {
  const contact = contactDetails({ ...body, email: account.email });
  const color = cleanText(body.color);
  const size = cleanText(body.size);
  const subject = cleanText(body.subject);
  const note = cleanText(body.note);
  const variantId = cleanText(body.variantId);
  const quantity = body.quantity;
  const areaId = cleanText(body.areaId);
  const date = requireDate(body.requestedDate, requestedMinimum);
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 10 || note.length > 1000
    || (kind === "F13" && (!subject || !color || !size)) || Math.max(subject.length, color.length, size.length) > 120) {
    throw new OrderError(400, "INVALID_CUSTOM_REQUEST", "Kiểm tra tên, màu, kích thước và số lượng 1–10.");
  }
  const area = await db.query("SELECT id FROM cod_shipping_areas WHERE id=$1 AND is_active", [areaId]);
  if (!area.rowCount) throw new OrderError(400, "INVALID_AREA", "Khu vực giao không hợp lệ.");
  let variant = null;
  if (variantId || kind === "F12") {
    const { rows: [row] } = await db.query(
      "SELECT v.id, v.color, v.size, v.price, p.name FROM product_variants v JOIN products p ON p.id=v.product_id "
      + "WHERE v.id=$1 AND v.is_active AND p.is_active AND ($2='F13' OR p.custom_enabled) FOR SHARE OF v, p", [variantId, kind],
    );
    if (!row) throw new OrderError(400, "INVALID_CUSTOM_VARIANT", "Chọn biến thể của mẫu đang nhận đặt làm.");
    variant = row;
  }
  return { quantity, areaId, date, details: { contact, subject: subject || variant?.name,
    color: color || variant?.color, size: size || variant?.size, note, variant } };
}

async function event(db, id, key, actor, details = {}) {
  await db.query("INSERT INTO custom_events(request_id,event,actor,details) VALUES($1,$2,$3,$4)", [id,key,actor,details]);
}

async function authorized(db, id, account, lock = false) {
  if (!uuid.test(id ?? "")) throw missing();
  const { rows: [request] } = await db.query(
    "SELECT *,requested_date::text AS requested_date FROM custom_requests WHERE id=$1 AND ($2::bigint IS NULL OR account_id=$2)" + (lock ? " FOR UPDATE" : ""),
    [id, account?.id ?? null],
  );
  if (!request) throw missing();
  return request;
}

async function putImages(db, id, images) {
  for (const image of images) {
    await db.query("INSERT INTO custom_attachments(id,request_id,mime,content) VALUES($1,$2,$3,$4)",
      [randomUUID(), id, image.mime, image.content]);
  }
}

function createCustom(pool) {
  async function templates() {
    return (await pool.query(
      'SELECT v.id,p.name,v.color,v.size,v.price,p.custom_enabled AS "customEnabled" '
      + "FROM product_variants v JOIN products p ON p.id=v.product_id WHERE p.is_active AND v.is_active ORDER BY p.display_order,v.name"
    )).rows;
  }
  async function create(account, body) {
    const kind = body?.kind;
    if (!["F12","F13"].includes(kind)) throw new OrderError(400, "INVALID_CUSTOM_KIND", "Chọn đặt theo mẫu hoặc gửi yêu cầu riêng.");
    const images = imagesFrom(body, kind);
    return transaction(pool, async db => {
      const data = await fields(db, body, kind, account, dayInVietnam(new Date(Date.now() + 5 * 86400_000)));
      const id = randomUUID();
      const { rows: [request] } = await db.query(
        "INSERT INTO custom_requests(id,account_id,kind,details,requested_date,area_id,quantity) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *",
        [id, account.id, kind, data.details, data.date, data.areaId, data.quantity],
      );
      await putImages(db, id, images);
      await event(db, id, "submitted", "customer:" + account.id);
      return request;
    });
  }

  async function revise(account, id, body) {
    return transaction(pool, async db => {
      const old = await authorized(db, id, account, true);
      if (!["review","needs_info","quoted"].includes(old.status)) {
        throw new OrderError(409, "CUSTOM_LOCKED", "Yêu cầu đã chốt hoặc đã kết thúc.");
      }
      const minimum = dayInVietnam(new Date(+new Date(old.created_at) + 5 * 86400_000));
      const data = await fields(db, body, old.kind, account, minimum);
      await db.query("UPDATE custom_quotes SET status='superseded' WHERE request_id=$1 AND status='open'", [id]);
      const { rows: [row] } = await db.query(
        "UPDATE custom_requests SET status='review',details=$2,requested_date=$3,area_id=$4,quantity=$5 WHERE id=$1 RETURNING *",
        [id, data.details, data.date, data.areaId, data.quantity]);
      if (body.images !== undefined) {
        const images = imagesFrom(body, old.kind);
        const count = (await db.query("SELECT count(*)::int AS count FROM custom_attachments WHERE request_id=$1", [id])).rows[0].count;
        if (images.length + count > 3) throw new OrderError(400, "INVALID_ATTACHMENTS", "Yêu cầu chứa tối đa 3 ảnh.");
        await putImages(db, id, images);
      }
      await event(db, id, "revised", "customer:" + account.id);
      return row;
    });
  }

  async function list(account) {
    return (await pool.query(
      "SELECT r.id,r.kind,r.status,r.details->>'subject' AS subject,r.requested_date::text,r.created_at,o.status AS order_status "
      + "FROM custom_requests r LEFT JOIN custom_orders o ON o.request_id=r.id "
      + "WHERE ($1::bigint IS NULL OR r.account_id=$1) ORDER BY r.created_at DESC LIMIT 100", [account?.id ?? null],
    )).rows;
  }

  async function detail(id, account) {
    const request = await authorized(pool, id, account);
    const [quote, order, events, attachments, refunds] = await Promise.all([
      pool.query("SELECT *,promised_date::text FROM custom_quotes WHERE request_id=$1 ORDER BY version DESC", [id]),
      pool.query("SELECT o.*,o.promised_date::text,q.deposit,q.subtotal,q.shipping_fee,q.subtotal+q.shipping_fee AS total,"
        + " greatest(q.subtotal+q.shipping_fee-o.paid_amount,0) AS remaining FROM custom_orders o JOIN custom_quotes q "
        + "ON q.request_id=o.request_id AND q.version=o.quote_version WHERE o.request_id=$1", [id]),
      pool.query("SELECT event,details,occurred_at FROM custom_events WHERE request_id=$1 ORDER BY id", [id]),
      pool.query("SELECT id,mime FROM custom_attachments WHERE request_id=$1", [id]),
      pool.query("SELECT amount,status,method,due_at AS at FROM shop_refunds WHERE custom_request_id=$1 ORDER BY id", [id]),
    ]);
    return { request, quotes: quote.rows, order: order.rows[0] ?? null, events: events.rows, attachments: attachments.rows, refunds:refunds.rows };
  }

  async function attachment(id, imageId, account) {
    await authorized(pool, id, account);
    if (!uuid.test(imageId ?? "")) throw missing();
    const { rows: [image] } = await pool.query("SELECT mime,content FROM custom_attachments WHERE request_id=$1 AND id=$2", [id,imageId]);
    if (!image) throw missing();
    return image;
  }

  async function review(id, body, actor) {
    return transaction(pool, async db => {
      const request = await authorized(db, id, null, true);
      if (!["review","needs_info","quoted"].includes(request.status)) throw new OrderError(409, "CUSTOM_LOCKED", "Yêu cầu đã chốt.");
      const action = body?.action;
      const note = cleanText(body?.note);
      if (note.length > 1000) throw new OrderError(400, "INVALID_NOTE", "Ghi chú tối đa 1.000 ký tự.");
      await db.query("UPDATE custom_quotes SET status='superseded' WHERE request_id=$1 AND status='open'", [id]);
      if (["needs_info","rejected"].includes(action)) {
        if (!note) throw new OrderError(400, "REASON_REQUIRED", "Vui lòng ghi lý do.");
        await db.query("UPDATE custom_requests SET status=$2 WHERE id=$1", [id, action]);
        await event(db, id, action, actor, { note });
        return { id, status: action };
      }
      if (action !== "quote") throw new OrderError(400, "INVALID_REVIEW", "Thao tác báo giá không hợp lệ.");
      const date = requireDate(body.promisedDate, dayInVietnam(new Date()));
      const price = request.kind === "F12" ? request.details.variant.price : body.unitPrice;
      if (!Number.isSafeInteger(price) || price < 1000 || price > 100_000_000) {
        throw new OrderError(400, "INVALID_QUOTE_PRICE", "Đơn giá báo giá không hợp lệ.");
      }
      const subtotal = price * request.quantity;
      const { rows: [area] } = await db.query("SELECT * FROM cod_shipping_areas WHERE id=$1 AND is_active", [request.area_id]);
      if (!area) throw new OrderError(409, "DELIVERY_UNAVAILABLE", "Vùng giao đã ngừng hỗ trợ.");
      const { rows: [quote] } = await db.query(
        "INSERT INTO custom_quotes(request_id,version,snapshot,promised_date,subtotal,shipping_fee,deposit) "
        + "VALUES($1,(SELECT coalesce(max(version),0)+1 FROM custom_quotes WHERE request_id=$1),$2,$3,$4,$5,$6) RETURNING *",
        [id, { ...request.details, note: request.details.note, shopNote: note, unitPrice: price,
          quantity: request.quantity, requestedDate: request.requested_date, areaId: request.area_id,
          area: { province: area.province, district: area.district, ward: area.ward } },
          date, subtotal, shippingFee(area, subtotal), Math.round(subtotal / 2)],
      );
      await db.query("UPDATE custom_requests SET status='quoted' WHERE id=$1", [id]);
      await event(db, id, "quoted", actor, { version: quote.version });
      return quote;
    });
  }

  async function decide(account, id, body) {
    return transaction(pool, async db => {
      const request = await authorized(db, id, account, true);
      const { rows: [quote] } = await db.query(
        "SELECT *,expires_at > now() AS valid FROM custom_quotes WHERE request_id=$1 ORDER BY version DESC LIMIT 1", [id]);
      if (!quote || quote.version !== body?.version) throw new OrderError(409, "QUOTE_STALE", "Vui lòng xem báo giá hiện hành.");
      if (quote.status === "accepted" && body.action === "accept") {
        return (await db.query("SELECT * FROM custom_orders WHERE request_id=$1", [id])).rows[0];
      }
      if (request.status !== "quoted" || quote.status !== "open" || !quote.valid) {
        throw new OrderError(409, "QUOTE_EXPIRED", "Báo giá đã hết hạn hoặc đã xử lý.");
      }
      const status = body.action === "accept" ? "accepted" : body.action === "decline" ? "declined" : null;
      if (!status) throw new OrderError(400, "INVALID_DECISION", "Chọn đồng ý hoặc từ chối báo giá.");
      await db.query("UPDATE custom_quotes SET status=$3 WHERE request_id=$1 AND version=$2", [id,quote.version,status]);
      await db.query("UPDATE custom_requests SET status=$2 WHERE id=$1", [id,status]);
      await event(db, id, status, "customer:" + account.id, { version: quote.version });
      if (status === "declined") return { id, status };
      return (await db.query(
        "INSERT INTO custom_orders(request_id,quote_version,promised_date,expires_at) VALUES($1,$2,$3,$4) RETURNING *",
        [id,quote.version,quote.promised_date,quote.expires_at],
      )).rows[0];
    });
  }

  async function progress(id, body, actor, account) {
    return transaction(pool, async db => {
      const request = await authorized(db, id, account, true);
      const { rows: [order] } = await db.query(
        "SELECT o.*, q.deposit, q.subtotal+q.shipping_fee AS total, o.expires_at > now() AS valid "
        + "FROM custom_orders o JOIN custom_quotes q ON q.request_id=o.request_id AND q.version=o.quote_version "
        + "WHERE o.request_id=$1 FOR UPDATE OF o", [id]);
      const next = body?.action;
      const note = cleanText(body?.note);
      if (note.length > 1000 || (account && next !== "cancelled")) {
        throw new OrderError(403, "CUSTOM_ACTION_FORBIDDEN", "Thao tác chưa được phép.");
      }
      if (!order) {
        if (!account || !note || !["review","needs_info","quoted"].includes(request.status)) throw missing();
        await db.query("UPDATE custom_requests SET status='cancelled' WHERE id=$1", [id]);
        await db.query("UPDATE custom_quotes SET status='declined' WHERE request_id=$1 AND status='open'", [id]);
        await event(db, id, "cancelled", actor, { note });
        return { id, status:"cancelled" };
      }
      const transitions = { awaiting_deposit: ["cancelled"], queued: ["crafting","cancelled"],
        crafting: ["packed","cancelled"], packed: ["shipping","cancelled"],
        shipping: ["completed","delivery_failed"], delivery_failed: ["shipping","cancelled"] };
      if (next === "reschedule" && !account && ["queued","crafting","packed"].includes(order.status)) {
        const date = requireDate(body.promisedDate, dayInVietnam(new Date()));
        await db.query("UPDATE custom_orders SET promised_date=$2 WHERE request_id=$1", [id,date]);
        await event(db, id, "rescheduled", actor, { date, note });
        await queueMail(db, request.details.contact.email, "Lenly cập nhật ngày giao " + id, "Ngày shop dự kiến: " + date + "\n" + note);
        return { id, status: order.status };
      }
      if (!transitions[order.status]?.includes(next) || (next === "crafting" && order.paid_amount < order.deposit)
        || (account && order.status !== "awaiting_deposit")
        || (next === "completed" && order.paid_amount !== order.total && body.collected !== true)
        || (["cancelled","delivery_failed"].includes(next) && !note)) {
        throw new OrderError(409, "INVALID_TRANSITION", "Trạng thái hoặc điều kiện chuyển bước chưa hợp lệ.");
      }
      if (next === "shipping" && order.status === "delivery_failed") {
        const retry = await db.query("SELECT id FROM custom_events WHERE request_id=$1 AND event='redelivery'", [id]);
        if (retry.rowCount || body.customerAgreed !== true) {
          throw new OrderError(409, "REDELIVERY_INVALID", "Chỉ giao lại một lần sau khi khách đồng ý.");
        }
        await event(db, id, "redelivery", actor, { note });
      }
      let refund = 0;
      let status = order.payment_status;
      if (next === "cancelled" && order.paid_amount) {
        if (order.status !== "queued" && !["shop","customer","carrier"].includes(body.cause)) {
          throw new OrderError(400,"CAUSE_REQUIRED","Xác minh và chọn bên gây ra việc hủy trước khi xử lý tiền cọc.");
        }
        refund = body.cause !== "customer" || order.status === "queued" ? order.paid_amount
          : Math.max(0, order.paid_amount - order.deposit);
        if (refund) {
          status = "refund_pending";
          await requestRefund(db, { customId:id, amount:refund, reason:note, method:"Thanh toán online",
            email:request.details.contact.email,code:id });
        }
      }
      const { rows: [updated] } = await db.query(
        "UPDATE custom_orders SET status=$2,paid_amount=CASE WHEN $2='completed' THEN $3 ELSE paid_amount END,"
        + "payment_status=CASE WHEN $2='completed' THEN 'paid' ELSE $4 END WHERE request_id=$1 RETURNING *",
        [id,next,order.total,status]);
      await event(db, id, next, actor, { note, refund, cause:body.cause ?? null,
        retained:next === "cancelled" ? order.paid_amount - refund : 0 });
      return updated;
    });
  }

  async function maintain() {
    await pool.query(
      "WITH expired AS (UPDATE custom_orders SET status='cancelled' WHERE status='awaiting_deposit' "
      + "AND expires_at <= now() RETURNING request_id) INSERT INTO custom_events(request_id,event,actor) "
      + "SELECT request_id,'expired','system' FROM expired");
  }

  return { create, revise, list, detail, attachment, review, decide, progress, maintain, templates };
}

module.exports = { createCustom, customEvent: event };
