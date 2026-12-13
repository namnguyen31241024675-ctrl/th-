const { createHash, randomBytes, scrypt, timingSafeEqual } = require("node:crypto");
const { promisify } = require("node:util");
const { OrderError, cleanText, emailValue, phoneValue } = require("./validation");
const { orderItems, publicOrder, transaction } = require("./service");

const passwordHash = promisify(scrypt);
const cookieOptions = req => ({
  httpOnly: true, sameSite: "lax", path: "/", secure: req.secure || process.env.M3_SECURE_COOKIES === "1",
});
const tokenHash = token => createHash("sha256").update(token).digest("hex");
const tokenFrom = req => req.headers.cookie?.match(/(?:^|;\s*)lenly_account=([a-f0-9]{64})(?:;|$)/)?.[1];
const publicAccount = row => ({ id: row.id, email: row.email, name: row.display_name, role: row.role, phone: row.phone });
const adminEmailSuffix = "@admin.lenly.test";

function requirePassword(value) {
  if (typeof value !== "string" || value.length < 10 || value.length > 128) {
    throw new OrderError(400, "INVALID_PASSWORD", "Mật khẩu cần từ 10 đến 128 ký tự.");
  }
}

async function hashForStorage(password) {
  const salt = randomBytes(16).toString("hex");
  const hash = (await passwordHash(password, salt, 64)).toString("hex");
  return salt + ":" + hash;
}

function createAccounts(pool) {
  async function current(req) {
    const token = tokenFrom(req);
    if (!token) return null;
    const { rows: [account] } = await pool.query(
      "SELECT a.* FROM shop_sessions s JOIN shop_accounts a ON a.id = s.account_id "
      + "WHERE s.token_hash = $1 AND s.expires_at > now() AND a.active", [tokenHash(token)],
    );
    return account ? publicAccount(account) : null;
  }

  async function clear(req, res) {
    const token = tokenFrom(req);
    if (token) await pool.query("DELETE FROM shop_sessions WHERE token_hash = $1", [tokenHash(token)]);
    res.clearCookie("lenly_account", cookieOptions(req));
  }

  async function start(req, res, account, remember = false) {
    const token = randomBytes(32).toString("hex");
    const duration = (remember ? 30 * 24 : 8) * 60 * 60 * 1000;
    const created = await pool.query(`
      INSERT INTO shop_sessions(token_hash, account_id, expires_at)
      SELECT $1, id, now() + $4::double precision * interval '1 millisecond' FROM shop_accounts
      WHERE id = $2 AND password_hash = $3 AND active
      FOR SHARE
    `, [tokenHash(token), account.id, account.password_hash, duration]);
    if (!created.rowCount) throw new OrderError(401, "LOGIN_FAILED", "Vui lòng đăng nhập lại.");
    await clear(req, res);
    res.cookie("lenly_account", token, { ...cookieOptions(req), ...(remember ? { maxAge: duration } : {}) });
    return publicAccount(account);
  }

  async function register(req, res) {
    const email = emailValue(req.body?.email);
    const name = cleanText(req.body?.name);
    const password = req.body?.password;
    const inputPhone = cleanText(req.body?.phone);
    const phone = inputPhone ? phoneValue(inputPhone) : null;
    if (!email || email.endsWith(adminEmailSuffix) || name.length < 2 || name.length > 100) {
      throw new OrderError(400, "INVALID_ACCOUNT", "Vui lòng nhập tên và email hợp lệ.");
    }
    if (inputPhone && !phone) throw new OrderError(400, "INVALID_PHONE", "Nhập số điện thoại Việt Nam hợp lệ.");
    requirePassword(password);
    const { rows: [account] } = await pool.query(
      "INSERT INTO shop_accounts(email,display_name,password_hash,phone) VALUES($1,$2,$3,$4) "
      + "ON CONFLICT DO NOTHING RETURNING *", [email, name, await hashForStorage(password), phone],
    );
    if (!account) throw new OrderError(409, "ACCOUNT_EXISTS", "Email hoặc số điện thoại này đã được sử dụng.");
    return start(req, res, account);
  }

  const failed = new Map();
  async function login(req, res) {
    const identifier = req.body?.identifier ?? req.body?.email;
    const email = emailValue(identifier);
    const phone = phoneValue(identifier);
    const username = cleanText(identifier).toLowerCase();
    const adminEmail = /^[a-z][a-z0-9_-]{2,31}$/.test(username) ? username + adminEmailSuffix : null;
    const password = req.body?.password;
    const now = Date.now();
    const source = req.ip ?? "unknown";
    for (const [key, value] of failed) if (value.until <= now) failed.delete(key);
    const entry = failed.get(source);
    if (entry?.count >= 5) throw new OrderError(429, "LOGIN_LIMITED", "Vui lòng thử lại sau 15 phút.");
    const { rows: [account] } = await pool.query(
      "SELECT * FROM shop_accounts WHERE email = $1 OR phone = $2 OR (role = 'admin' AND email = $3)",
      [email, phone, adminEmail],
    );
    const [salt, hex] = account?.password_hash.split(":") ?? ["0".repeat(32), "0".repeat(128)];
    const value = typeof password === "string" && password.length <= 128 ? password : "";
    const actual = await passwordHash(value, salt, 64);
    if (!account?.active || !timingSafeEqual(actual, Buffer.from(hex, "hex"))) {
      failed.set(source, { count: (entry?.count ?? 0) + 1, until: entry?.until ?? now + 900_000 });
      throw new OrderError(401, "LOGIN_FAILED", "Thông tin đăng nhập hoặc mật khẩu chưa đúng.");
    }
    failed.delete(source);
    return start(req, res, account, req.body?.remember === true);
  }

  async function profile(account, body) {
    const name = cleanText(body?.name);
    if (name.length < 2 || name.length > 100) throw new OrderError(400, "INVALID_NAME", "Tên không hợp lệ.");
    const { rows: [row] } = await pool.query(
      "UPDATE shop_accounts SET display_name = $2 WHERE id = $1 RETURNING *", [account.id, name],
    );
    return publicAccount(row);
  }

  async function changePassword(account, req) {
    const { currentPassword, newPassword } = req.body ?? {};
    requirePassword(newPassword);
    if (typeof currentPassword !== "string" || !currentPassword || currentPassword.length > 128) {
      throw new OrderError(400, "INVALID_PASSWORD", "Nhập mật khẩu hiện tại để tiếp tục.");
    }
    const key = "change:" + account.id;
    const now = Date.now();
    const saved = failed.get(key);
    const attempt = saved?.until > now ? saved : null;
    if (attempt?.count >= 5) throw new OrderError(429, "LOGIN_LIMITED", "Vui lòng thử lại sau 15 phút.");
    const { rows: [row] } = await pool.query("SELECT password_hash FROM shop_accounts WHERE id = $1 AND active", [account.id]);
    if (!row) throw new OrderError(401, "CUSTOMER_REQUIRED", "Vui lòng đăng nhập lại.");
    const [salt, hex] = row.password_hash.split(":");
    const digest = await passwordHash(currentPassword, salt, 64);
    if (!timingSafeEqual(digest, Buffer.from(hex, "hex"))) {
      failed.set(key, { count: (attempt?.count ?? 0) + 1, until: attempt?.until ?? now + 900_000 });
      throw new OrderError(401, "PASSWORD_MISMATCH", "Mật khẩu hiện tại chưa đúng.");
    }
    failed.delete(key);
    if (currentPassword === newPassword) {
      throw new OrderError(400, "PASSWORD_UNCHANGED", "Chọn một mật khẩu mới.");
    }
    const hash = await hashForStorage(newPassword);
    await transaction(pool, async db => {
      const updated = await db.query(
        "UPDATE shop_accounts SET password_hash = $2 WHERE id = $1 AND active AND password_hash = $3",
        [account.id, hash, row.password_hash],
      );
      if (!updated.rowCount) throw new OrderError(409, "PASSWORD_CHANGED", "Mật khẩu đã thay đổi. Vui lòng đăng nhập lại.");
      await db.query("DELETE FROM shop_sessions WHERE account_id = $1 AND token_hash <> $2",
        [account.id, tokenHash(tokenFrom(req))]);
    });
    return { changed: true };
  }

  async function addresses(account) {
    return (await pool.query(`
      SELECT a.*, s.province, s.district, s.ward
      FROM shop_addresses a JOIN cod_shipping_areas s ON s.id = a.area_id
      WHERE a.account_id = $1 ORDER BY a.id
    `, [account.id])).rows;
  }

  async function address(account, body) {
    const areaId = cleanText(body?.areaId);
    const recipient = cleanText(body?.recipient);
    const phone = phoneValue(body?.phone);
    const addressText = cleanText(body?.address);
    if (recipient.length < 2 || !phone || addressText.length < 5 || addressText.length > 250 || recipient.length > 100) {
      throw new OrderError(400, "INVALID_ADDRESS", "Vui lòng kiểm tra người nhận và địa chỉ.");
    }
    const { rows: [row] } = await pool.query(
      "INSERT INTO shop_addresses(account_id,area_id,recipient,phone,address) "
      + "SELECT $1,id,$3,$4,$5 FROM cod_shipping_areas WHERE id = $2 AND is_active RETURNING *",
      [account.id, areaId, recipient, phone, addressText],
    );
    if (!row) throw new OrderError(400, "INVALID_AREA", "Khu vực giao không hợp lệ.");
    return row;
  }

  async function deleteAddress(account, body) {
    const id = String(body?.id ?? "");
    if (!/^[1-9][0-9]{0,17}$/.test(id)) throw new OrderError(400, "INVALID_ADDRESS", "Mã địa chỉ không hợp lệ.");
    const result = await pool.query("DELETE FROM shop_addresses WHERE id = $1 AND account_id = $2", [id, account.id]);
    if (!result.rowCount) throw new OrderError(404, "NOT_FOUND", "Không tìm thấy địa chỉ.");
    return { deleted: true };
  }

  async function history(account) {
    const { rows } = await pool.query("SELECT * FROM cod_orders WHERE account_id = $1 ORDER BY id DESC LIMIT 60", [account.id]);
    const completedIds = rows.filter(row => row.status === "completed").map(row => row.id);
    const reviewsByOrder = new Map();
    if (completedIds.length) {
      const { rows: products } = await pool.query(`
        SELECT DISTINCT i.order_id AS "orderId", p.id, p.name, r.order_id IS NOT NULL AS reviewed
        FROM cod_order_items i
        JOIN product_variants v ON v.id = i.variant_id
        JOIN products p ON p.id = v.product_id AND p.is_active
        LEFT JOIN product_reviews r ON r.order_id = i.order_id AND r.product_id = p.id
        WHERE i.order_id = ANY($1::bigint[])
          AND EXISTS (SELECT 1 FROM product_variants live WHERE live.product_id = p.id AND live.is_active)
        ORDER BY p.name, p.id
      `, [completedIds]);
      for (const { orderId, ...product } of products) {
        const list = reviewsByOrder.get(orderId) ?? [];
        list.push(product);
        reviewsByOrder.set(orderId, list);
      }
    }
    return Promise.all(rows.map(async row => ({
      ...publicOrder(row, await orderItems(pool, row.id)),
      deliveryAddress: [row.address, row.ward, row.district, row.province].filter(Boolean).join(", "),
      reviewProducts: reviewsByOrder.get(row.id) ?? [],
    })));
  }

  return { current, register, login, clear, profile, changePassword, addresses, address, deleteAddress, history };
}

module.exports = { createAccounts };
