const express = require("express");
const { createHash, randomBytes, timingSafeEqual } = require("node:crypto");
const { createOrdersService } = require("./service");
const { giftTemplates } = require("./gifts");
const { OrderError, orderCodePattern } = require("./validation");
const { addM4Routes } = require("./m4-routes");
const { availablePayments } = require("./payments");
const { createFulfillment } = require("./fulfillment");
const { addReviewRoutes } = require("./reviews");

const sessionAge = 8 * 60 * 60 * 1000;
const loginWindow = 15 * 60 * 1000;
const passwordHash = value => createHash("sha256").update(value).digest();

function createOrderRouter(pool, { accounts, sendError, isDatabaseUnavailable }) {
  const router = express.Router();
  const orders = createOrdersService(pool);
  const fulfillment = createFulfillment(pool);
  const sessions = new Map();
  const rejectedLogins = new Map();
  const adminName = process.env.M3_ADMIN_NAME?.trim() || "admin";
  const password = process.env.M3_ADMIN_PASSWORD;
  const expectedPassword = password && password.length >= 12 ? passwordHash(password) : null;

  function sessionFrom(req) {
    const token = req.headers.cookie?.match(/(?:^|;\s*)lenly_admin=([a-f0-9]{64})(?:;|$)/)?.[1];
    return { token, session: sessions.get(token) };
  }

  async function requireAdmin(req, res, next) {
    const { token, session } = sessionFrom(req);
    if (!session || session.expires <= Date.now()) {
      sessions.delete(token);
      try {
        const account = await accounts.current(req);
        if (account?.role === "admin") {
          req.adminName = "account:" + account.id;
          return next();
        }
      } catch (error) {
        return sendError(res, 503, "ADMIN_UNAVAILABLE", "Chưa kiểm tra được quyền quản trị.");
      }
      return sendError(res, 401, "ADMIN_REQUIRED", "Vui lòng đăng nhập quản trị.");
    }
    req.adminName = session.name;
    next();
  }

  function endpoint(handler) {
    return async (req, res) => {
      try {
        await handler(req, res);
      } catch (error) {
        if (error instanceof OrderError) {
          return sendError(res, error.status, error.code, error.message);
        }
        console.error("Lenly COD:", error.code ?? error.name);
        if (isDatabaseUnavailable(error)) {
          return sendError(res, 503, "DATABASE_UNAVAILABLE", "Cơ sở dữ liệu tạm thời chưa sẵn sàng.");
        }
        return sendError(res, 500, "INTERNAL_ERROR", "Đã xảy ra lỗi máy chủ.");
      }
    };
  }

  router.use((req, res, next) => {
    res.set("Cache-Control", "no-store");
    if (req.method !== "POST") return next();
    if (!req.is("application/json")) return sendError(res, 415, "JSON_REQUIRED", "Yêu cầu cần gửi dạng JSON.");
    const origin = req.get("Origin");
    const sameHost = origin === `https://${req.get("Host")}` || origin === `http://${req.get("Host")}`;
    if ((origin && !sameHost) || req.get("Sec-Fetch-Site") === "cross-site") {
      return sendError(res, 403, "ORIGIN_FORBIDDEN", "Yêu cầu phải đến từ trang Lenly.");
    }
    next();
  });

  router.get("/shipping-areas", endpoint(async (req, res) => {
    res.json({ data: await orders.shippingAreas(req.query.method === "sandbox", req.query.level === "province") });
  }));

  router.get("/gift-sets", endpoint(async (_req, res) => {
    res.json({ data: await giftTemplates(pool) });
  }));

  async function requireCheckoutAccount(req) {
    const account = await accounts.current(req);
    if (!account) throw new OrderError(401, "CUSTOMER_REQUIRED", "Vui lòng đăng nhập để thanh toán.");
    if (account.role !== "customer") {
      throw new OrderError(403, "CUSTOMER_REQUIRED", "Vui lòng dùng tài khoản khách hàng để thanh toán.");
    }
    return account;
  }

  router.post("/cod/quote", endpoint(async (req, res) => {
    await requireCheckoutAccount(req);
    res.json({ data: await orders.quote(req.body) });
  }));

  router.post("/cod/orders", endpoint(async (req, res) => {
    const account = await requireCheckoutAccount(req);
    if (req.body?.paymentMethod === "sandbox" && !availablePayments().enabled) {
      throw new OrderError(503, "PAYMENT_UNAVAILABLE", "Thanh toán thử nghiệm chưa có cấu hình.");
    }
    res.status(201).json({ data: await orders.create(req.body, account) });
  }));

  router.post("/cod/lookup", endpoint(async (req, res) => {
    const result = await orders.lookup(req.body, req.ip);
    if (result.locked) {
      return sendError(res, 429, "LOOKUP_LIMITED", "Tra cứu tạm khóa 15 phút sau nhiều lần thử sai.");
    }
    if (!result.order) {
      return sendError(res, 404, "LOOKUP_FAILED", "Không tìm thấy đơn hàng phù hợp.");
    }
    res.json({ data: result.order });
  }));

  router.post("/cod/cancel", endpoint(async (req,res) => {
    const result = await orders.lookup(req.body,req.ip,true);
    if (result.locked) return sendError(res,429,"LOOKUP_LIMITED","Tra cứu tạm khóa 15 phút sau nhiều lần thử sai.");
    if (!result.order) return sendError(res,404,"LOOKUP_FAILED","Không tìm thấy đơn hàng phù hợp.");
    res.json({ data:await fulfillment.update(result.order.code,{ action:"cancelled",reason:req.body.reason },"guest") });
  }));

  router.post("/admin/login", (req, res) => {
    if (!expectedPassword) {
      return sendError(res, 503, "ADMIN_NOT_CONFIGURED", "Chưa cấu hình tài khoản quản trị M3.");
    }
    const now = Date.now();
    let entry = rejectedLogins.get(req.ip);
    if (entry?.expires <= now) {
      rejectedLogins.delete(req.ip);
      entry = undefined;
    }
    if (entry?.count >= 5) {
      return sendError(res, 429, "LOGIN_LIMITED", "Vui lòng đợi trước khi thử đăng nhập lại.");
    }
    const supplied = req.body?.password;
    const valid = typeof supplied === "string" && supplied.length <= 256
      && timingSafeEqual(expectedPassword, passwordHash(supplied));
    if (!valid) {
      rejectedLogins.set(req.ip, { count: (entry?.count ?? 0) + 1, expires: entry?.expires ?? now + loginWindow });
      return sendError(res, 401, "LOGIN_FAILED", "Mật khẩu quản trị không đúng.");
    }
    rejectedLogins.delete(req.ip);
    const { token: previous } = sessionFrom(req);
    sessions.delete(previous);
    const token = randomBytes(32).toString("hex");
    sessions.set(token, { name: adminName, expires: now + sessionAge });
    res.cookie("lenly_admin", token, {
      httpOnly: true, sameSite: "strict", maxAge: sessionAge, path: "/api/order-flow/admin",
      secure: req.secure || process.env.M3_SECURE_COOKIES === "1",
    });
    res.json({ data: { name: adminName } });
  });

  router.post("/admin/logout", requireAdmin, endpoint(async (req, res) => {
    await accounts.clear(req,res);
    sessions.delete(sessionFrom(req).token);
    res.clearCookie("lenly_admin", {
      httpOnly: true, sameSite: "strict", path: "/api/order-flow/admin",
      secure: req.secure || process.env.M3_SECURE_COOKIES === "1",
    });
    res.json({ data: { signedOut: true } });
  }));

  router.get("/admin/orders", requireAdmin, endpoint(async (req, res) => {
    res.json({ data: await orders.list(req.query) });
  }));

  router.get("/admin/orders/:code", requireAdmin, endpoint(async (req, res) => {
    if (!orderCodePattern.test(req.params.code)) {
      return sendError(res, 400, "INVALID_ORDER_CODE", "Mã đơn không đúng định dạng.");
    }
    res.json({ data: await orders.detail(req.params.code) });
  }));

  router.post("/admin/orders/:code/confirm", requireAdmin, endpoint(async (req, res) => {
    if (!orderCodePattern.test(req.params.code)) {
      return sendError(res, 400, "INVALID_ORDER_CODE", "Mã đơn không đúng định dạng.");
    }
    res.json({ data: await orders.confirm(req.params.code, req.adminName) });
  }));

  const maintainCustom = addM4Routes(router, pool, accounts, requireAdmin, endpoint);
  addReviewRoutes(router, pool, orders, accounts, endpoint);
  const maintenanceTimer = setInterval(() => {
    const now = Date.now();
    for (const [key, session] of sessions) {
      if (session.expires <= now) sessions.delete(key);
    }
    for (const [key, attempt] of rejectedLogins) {
      if (attempt.expires <= now) rejectedLogins.delete(key);
    }
    orders.maintain().catch(error => console.error("Bảo trì đơn COD:", error.code ?? error.name));
    maintainCustom().catch(error => console.error("Bảo trì đơn đặt làm:", error.code ?? error.name));
    pool.query("DELETE FROM shop_sessions WHERE expires_at < now()").catch(error => console.error(error.code ?? error.name));
  }, 60_000);
  maintenanceTimer.unref();
  return router;
}

module.exports = { createOrderRouter };
