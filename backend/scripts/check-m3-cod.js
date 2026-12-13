const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { spawn } = require("node:child_process");
const { createServer } = require("node:net");
const path = require("node:path");
const { setTimeout: delay } = require("node:timers/promises");
const { Pool } = require("pg");
const { createOrdersService } = require("../orders/service");

if (process.env.PGHOST !== "127.0.0.1" || !/^lenly_m3_test_[a-z0-9_]+$/.test(process.env.PGDATABASE ?? "")) {
  throw new Error("Chỉ chạy kiểm thử trên PostgreSQL loopback và database thử lenly_m3_test_*.");
}

const pool = new Pool();
const secret = randomUUID();
const emails = [];
const sockets = new Set();
const smtp = createServer(socket => {
  sockets.add(socket);
  socket.on("close", () => sockets.delete(socket));
  socket.setEncoding("utf8");
  socket.write("220 test.invalid SMTP ready\r\n");
  let buffer = "";
  let readingMessage = false;
  let message = [];
  socket.on("data", chunk => {
    buffer += chunk;
    const lines = buffer.split("\r\n");
    buffer = lines.pop();
    for (const line of lines) {
      if (readingMessage) {
        if (line === ".") {
          emails.push(message.join("\n"));
          readingMessage = false;
          message = [];
          socket.write("250 accepted\r\n");
        } else message.push(line);
      } else if (line.startsWith("EHLO") || line.startsWith("HELO")) {
        socket.write("250 test.invalid\r\n");
      } else if (line === "DATA") {
        readingMessage = true;
        socket.write("354 end with a dot\r\n");
      } else if (line === "QUIT") {
        socket.end("221 goodbye\r\n");
      } else {
        socket.write("250 ok\r\n");
      }
    }
  });
});

function listen(server) {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve(server.address().port));
  });
}

async function waitFor(fn, description) {
  for (let attempt = 0; attempt < 80; attempt++) {
    const value = await fn();
    if (value) return value;
    await delay(200);
  }
  throw new Error(`Quá thời gian chờ ${description}`);
}

async function main() {
  let app;
  const portSelector = createServer();
  const port = await listen(portSelector);
  await new Promise(resolve => portSelector.close(resolve));
  const smtpPort = await listen(smtp);
  const base = `http://127.0.0.1:${port}`;
  const api = "/api/order-flow";
  const guest = { recipient: "Khách kiểm thử", phone: "0912345678", email: "khach@example.test", address: "12 Đường Mẫu", areaId: "demo-inner" };
  let buyerCookie;

  async function request(endpoint, body, cookie) {
    const checkoutRoute = endpoint === api + "/cod/quote" || endpoint === api + "/cod/orders";
    const session = cookie ?? (checkoutRoute ? buyerCookie : undefined);
    const headers = session ? { Cookie: session } : {};
    if (body !== undefined) headers["Content-Type"] = "application/json";
    const response = await fetch(base + endpoint, {
      headers,
      ...(body === undefined ? {} : { method: "POST", body: JSON.stringify(body) }),
    });
    const payload = await response.json();
    return { status: response.status, data: payload.data, error: payload.error,
      cookie: response.headers.getSetCookie().filter(value => !value.includes("Expires=Thu, 01 Jan 1970")).at(-1) };
  }

  async function prepare(items, contact = guest) {
    const quoted = await request(api + "/cod/quote", { items, areaId: contact.areaId });
    assert.equal(quoted.status, 200, JSON.stringify(quoted.error));
    return { ...contact, items, quoteVersion: quoted.data.quoteVersion, requestKey: randomUUID() };
  }

  try {
    app = spawn(process.execPath, ["server.js"], {
      cwd: path.resolve(__dirname, ".."), windowsHide: true,
      env: { ...process.env, HOST: "127.0.0.1", PORT: String(port), M3_ADMIN_NAME: "test-admin",
        M3_ADMIN_PASSWORD: secret, M3_SECURE_COOKIES: "0", M3_SMTP_HOST: "127.0.0.1",
        M3_SMTP_PORT: String(smtpPort), M3_SMTP_FROM: "lenly@example.test", M3_SMTP_SECURE: "0", M3_SMTP_USER: "" },
      stdio: "inherit",
    });
    await waitFor(async () => {
      try {
        const response = await fetch(base + "/health/db");
        return response.ok && (await response.json()).database === process.env.PGDATABASE;
      } catch { return false; }
    }, "Express và PostgreSQL");

    const items = [{ variantId: "KC-001-DEFAULT", quantity: 2 }];
    assert.equal((await request(api + "/cod/quote", { ...guest, items })).status, 401);
    assert.equal((await request(api + "/cod/orders", { ...guest, items })).status, 401);
    const registration = await request(api + "/account/register", {
      name: guest.recipient, email: guest.email, phone: guest.phone, password: randomUUID(),
    });
    assert.equal(registration.status, 201);
    buyerCookie = registration.cookie.split(";")[0];
    const before = (await request("/api/products/KC-001")).data.variants[0].stockQuantity;
    const quote = await request(api + "/cod/quote", { ...guest, items, total: 1 });
    assert.equal(quote.data.subtotal, 90000);
    assert.equal(quote.data.shippingFee, 20000);
    const freeShipping = await request(api + "/cod/quote", {
      areaId: "demo-other", items: [{ variantId: "KC-001-DEFAULT", quantity: 7 }],
    });
    assert.equal(freeShipping.data.shippingFee, 0);
    assert.equal((await request(api + "/cod/quote", { areaId: "unsupported", items })).status, 400);
    console.log("PASS Giá tính từ PostgreSQL, phí giao / miễn phí và vùng COD");

    const body = await prepare(items);
    const placed = await request(api + "/cod/orders", { ...body, subtotal: 1, total: 1 });
    assert.equal(placed.status, 201, JSON.stringify(placed.error));
    const order = placed.data;
    assert.equal(order.total, 110000);
    assert.equal(order.status, "pending");
    assert.equal(order.paymentStatus, "unpaid");
    assert.equal((await request(api + "/cod/orders", body)).data.code, order.code);
    assert.equal((await request(api + "/cod/orders", { ...body, address: "98 Đường Mẫu" })).status, 409);
    assert.equal((await request("/api/products/KC-001")).data.variants[0].stockQuantity, before - 2);
    assert.equal((await request(api + "/cod/lookup", { code: order.code })).status, 404);
    const found = await request(api + "/cod/lookup", { code: order.code, contact: guest.email });
    assert.equal(found.data.status, "pending");
    assert.equal(found.data.phoneSuffix, "678");
    assert.equal(found.data.phone, undefined);
    assert.equal(found.data.address, undefined);
    assert.equal(found.data.email, undefined);
    console.log("PASS Đặt COD, chống tạo trùng, giữ tồn và tra cứu vãng lai che dữ liệu");

    const adminEndpoint = api + "/admin/orders/" + order.code;
    assert.equal((await request(adminEndpoint + "/confirm", {})).status, 401);
    const login = await request(api + "/admin/login", { password: secret });
    assert.equal(login.status, 200);
    assert.match(login.cookie, /HttpOnly; SameSite=Strict/);
    const cookie = login.cookie.split(";")[0];
    assert.equal((await request(adminEndpoint, undefined, cookie)).data.address, guest.address);
    const confirmed = await request(adminEndpoint + "/confirm", {}, cookie);
    assert.equal(confirmed.data.status, "confirmed");
    assert.equal((await request(adminEndpoint + "/confirm", {}, cookie)).data.confirmedAt, confirmed.data.confirmedAt);
    const after = await request(api + "/cod/lookup", { code: order.code, contact: guest.phone });
    assert.equal(after.data.status, "confirmed");
    assert.equal((await request("/api/products/KC-001")).data.variants[0].stockQuantity, before - 2);
    const events = await pool.query(`SELECT event, actor FROM cod_order_events e
      JOIN cod_orders o ON o.id=e.order_id WHERE o.code=$1 ORDER BY e.id`, [order.code]);
    assert.deepEqual(events.rows, [
      { event: "placed", actor: "customer:" + registration.data.id },
      { event: "confirmed", actor: "test-admin" },
    ]);
    console.log("PASS Admin có phiên xác nhận, lưu vết và không trừ tồn lần hai");

    await pool.query("UPDATE product_variants SET stock_quantity = 1 WHERE id = 'KC-002-DEFAULT'");
    const lastPiece = [{ variantId: "KC-002-DEFAULT", quantity: 1 }];
    const both = await Promise.all([prepare(lastPiece), prepare(lastPiece)]);
    const parallel = await Promise.all(both.map(candidate => request(api + "/cod/orders", candidate)));
    assert.deepEqual(parallel.map(x => x.status).sort(), [201, 409]);
    const pending = parallel.find(x => x.status === 201).data;
    await pool.query("UPDATE cod_orders SET created_at = now() - interval '25 hours' WHERE code = $1", [pending.code]);
    const reminder = (await request(api + "/admin/orders", undefined, cookie)).data.find(x => x.code === pending.code);
    assert.equal(reminder.needsReminder, true);
    await pool.query("UPDATE cod_orders SET expires_at = now() - interval '1 second' WHERE code = $1", [pending.code]);
    await createOrdersService(pool).maintain();
    assert.equal((await request(api + "/cod/lookup", { code: pending.code, contact: guest.phone })).data.status, "expired");
    assert.equal((await request("/api/products/KC-002")).data.variants[0].stockQuantity, 1);
    assert.equal((await request(api + "/admin/orders/" + pending.code + "/confirm", {}, cookie)).status, 409);
    console.log("PASS Hai đơn tranh tồn, nhắc 24 giờ, hết hạn và trả tồn");

    await verifyGiftCheckout({ request, api, pool, guest, cookie, available: before - 2 });

    for (let i = 1; i <= 5; i++) {
      const result = await request(api + "/cod/lookup", { code: order.code, contact: "khac@example.test" });
      assert.equal(result.status, i === 5 ? 429 : 404);
    }
    assert.equal((await request(api + "/cod/lookup", { code: order.code, contact: guest.phone })).status, 429);
    await waitFor(async () => {
      const delivery = await pool.query(`SELECT m.sent_at FROM cod_pending_emails m
        JOIN cod_orders o ON o.id=m.order_id WHERE o.code=$1`, [order.code]);
      return delivery.rows[0]?.sent_at && emails.some(email => email.includes(order.code));
    }, "email SMTP loopback");
    console.log("PASS Khoá tra cứu sau lần sai thứ năm và xác nhận email qua SMTP thử");

    if (process.env.LENLY_BROWSER_TEST) {
      // Tách kiểm thử trình duyệt ra khỏi bộ phụ thuộc của ứng dụng.
      await pool.query("DELETE FROM cod_lookup_attempts");
      await require(process.env.LENLY_BROWSER_TEST)(base, secret);
    }
  } finally {
    app?.kill();
    for (const socket of sockets) socket.destroy();
    smtp.close();
    await pool.end();
  }
}

async function verifyGiftCheckout({ request, api, pool, guest, cookie, available }) {
  const templates = await request(api + "/gift-sets");
  assert.equal(templates.status, 200);
  assert.equal(templates.data.length, 3);
  const items = [{ variantId: "KC-001-DEFAULT", quantity: 1 }];
  const gifts = [{ giftSetId: "GIFT-01", setQuantity: 2, items: [
    { variantId: "KC-001-DEFAULT", quantity: 1 },
    { variantId: "HL-001-DEFAULT", quantity: 1 },
  ] }];
  const selection = { areaId: guest.areaId, items, gifts };
  const tooMany = await request(api + "/cod/quote", {
    ...selection, items: [{ ...items[0], quantity: available - 1 }],
  });
  assert.equal(tooMany.status, 409);
  assert.match(tooMany.error.message, /KC-001-DEFAULT.*hàng lẻ, Món quà nhỏ.*thiếu 1/);
  const disallowed = await request(api + "/cod/quote", {
    ...selection, gifts: [{ ...gifts[0], items: [{ variantId: "TL-001-DEFAULT", quantity: 1 }] }],
  });
  assert.equal(disallowed.error.code, "GIFT_ITEM_UNAVAILABLE");

  const quote = await request(api + "/cod/quote", selection);
  assert.equal(quote.data.subtotal, 205_000);
  assert.equal(quote.data.total, 225_000);
  assert.equal(quote.data.items.find(item => item.variantId === items[0].variantId).quantity, 3);
  const checkout = { ...guest, ...selection, quoteVersion: quote.data.quoteVersion, requestKey: randomUUID() };
  const placed = await request(api + "/cod/orders", checkout);
  assert.equal(placed.status, 201);
  const order = placed.data;
  assert.equal(order.status, "pending");
  assert.equal(order.singleItems[0].quantity, 1);
  assert.equal(order.giftSets[0].setQuantity, 2);
  assert.equal(order.giftSets[0].unitPrice, 80_000);
  assert.equal((await request(api + "/cod/orders", checkout)).data.code, order.code);
  assert.equal((await request("/api/products/KC-001")).data.variants[0].stockQuantity, available - 3);
  const confirmed = await request(api + "/admin/orders/" + order.code + "/confirm", {}, cookie);
  assert.equal(confirmed.data.status, "confirmed");
  assert.equal((await request("/api/products/KC-001")).data.variants[0].stockQuantity, available - 3);

  await pool.query("UPDATE product_variants SET price = price + 1000 WHERE id = 'KC-001-DEFAULT'");
  try {
    const found = await request(api + "/cod/lookup", { code: order.code, contact: guest.email });
    assert.equal(found.data.total, 225_000);
    assert.deepEqual(found.data.giftSets, order.giftSets);
  } finally {
    await pool.query("UPDATE product_variants SET price = price - 1000 WHERE id = 'KC-001-DEFAULT'");
  }
  await pool.query("UPDATE product_variants SET stock_quantity = 1 WHERE id = 'PK-002-DEFAULT'");
  const giftOnly = { areaId: guest.areaId, items: [], gifts: [{
    giftSetId: "GIFT-02", setQuantity: 1, items: [{ variantId: "PK-002-DEFAULT", quantity: 1 }],
  }] };
  const last = await request(api + "/cod/quote", giftOnly);
  assert.equal(last.status, 200);
  const sameStock = await Promise.all([1, 2].map(() => request(api + "/cod/orders", {
    ...guest, ...giftOnly, quoteVersion: last.data.quoteVersion, requestKey: randomUUID(),
  })));
  assert.deepEqual(sameStock.map(result => result.status).sort(), [201, 409]);
  console.log("PASS M4.2: đơn chung đủ/thiếu tồn, món ngoài mẫu, giá chốt, gửi lặp và Admin xác nhận");
  console.log("PASS M4.2: hai đơn chỉ có bộ quà tranh cùng biến thể cuối, một đơn được tạo");
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
