const express = require("express");
const { createAdmin } = require("./admin");
const { createCustom } = require("./custom");
const { createFulfillment } = require("./fulfillment");
const { createPayments, availablePayments } = require("./payments");
const { OrderError, orderCodePattern } = require("./validation");

function addM4Routes(router, pool, accounts, requireAdmin, endpoint) {
  const admin = createAdmin(pool);
  const custom = createCustom(pool);
  const fulfillment = createFulfillment(pool);
  const payments = createPayments(pool);
  const acceptsNewRequests = process.env.M4_CUSTOM_ORDERS_ONLINE === "1";
  const parseAttachments = express.json({ limit:"21mb" });
  const response = (handler, status = 200) => endpoint(async (req,res) => {
    const data = await handler(req,res);
    res.status(status).json({ data });
  });
  const requireCustomer = (req,res,next) => endpoint(async () => {
    req.account = await accounts.current(req);
    if (!req.account) throw new OrderError(401,"CUSTOMER_REQUIRED","Vui lòng đăng nhập.");
    next();
  })(req,res);
  function attachment(allowAdmin = false) {
    return endpoint(async (req,res) => {
      const image = await custom.attachment(req.params.id, req.params.imageId, allowAdmin ? null : req.account);
      res.set("X-Content-Type-Options","nosniff").type(image.mime).send(image.content);
    });
  }
  function readyCode(req) {
    if (!orderCodePattern.test(req.params.code)) throw new OrderError(404,"ORDER_NOT_FOUND","Không tìm thấy đơn.");
    return req.params.code;
  }

  router.post("/account/register", response(accounts.register,201));
  router.post("/account/login", response(accounts.login));
  router.post("/account/logout",response(async (req,res) => { await accounts.clear(req,res); return { signedOut:true }; }));
  router.get("/account",requireCustomer,response(req=>req.account));
  router.post("/account/profile",requireCustomer,response(req=>accounts.profile(req.account,req.body)));
  router.post("/account/password",requireCustomer,response(req=>accounts.changePassword(req.account,req)));
  router.get("/account/addresses",requireCustomer,response(req=>accounts.addresses(req.account)));
  router.post("/account/addresses",requireCustomer,response(req=>accounts.address(req.account,req.body),201));
  router.post("/account/addresses/remove",requireCustomer,response(req=>accounts.deleteAddress(req.account,req.body)));
  router.get("/account/orders",requireCustomer,response(req=>accounts.history(req.account)));
  router.post("/account/orders/:code/cancel",requireCustomer,response(req=>fulfillment.update(
    readyCode(req),{ action:"cancelled", reason:req.body.reason },"customer:" + req.account.id,req.account.id)));

  router.get("/custom/config",response(()=>({ acceptsNewRequests })));
  router.get("/custom/templates",response(()=>custom.templates()));
  router.get("/custom/requests",requireCustomer,response(req=>custom.list(req.account)));
  router.post("/custom/requests",requireCustomer,parseAttachments,response(req=>{
    if (!acceptsNewRequests) {
      throw new OrderError(403,"CUSTOM_ORDER_CONTACT_ONLY","Lenly nhận yêu cầu đặt làm qua Zalo.");
    }
    return custom.create(req.account,req.body);
  },201));
  router.get("/custom/requests/:id",requireCustomer,response(req=>custom.detail(req.params.id,req.account)));
  router.get("/custom/requests/:id/images/:imageId",requireCustomer,attachment());
  router.post("/custom/requests/:id/revise",requireCustomer,parseAttachments,response(req=>custom.revise(req.account,req.params.id,req.body)));
  router.post("/custom/requests/:id/decision",requireCustomer,response(req=>custom.decide(req.account,req.params.id,req.body)));
  router.post("/custom/requests/:id/cancel",requireCustomer,response(req=>custom.progress(
    req.params.id,{ action:"cancelled",note:req.body.note },"customer:" + req.account.id,req.account)));

  router.get("/payments/config",response(availablePayments));
  router.get("/payments/result",requireCustomer,response((req,res)=>{
    res.set("Cache-Control","no-store");
    return payments.result(req.query.id,req.account);
  }));
  router.post("/payments/start",response(async req=>payments.start(req.body,await accounts.current(req),req.ip)));
  router.post("/payments/demo",response(req=>payments.demo(req.body)));
  router.get("/payments/vnpay/ipn",endpoint(async (req,res)=>res.json(await payments.ipn(req.query))));

  router.get("/admin/custom",requireAdmin,response(()=>custom.list()));
  router.get("/admin/custom/:id",requireAdmin,response(req=>custom.detail(req.params.id)));
  router.get("/admin/custom/:id/images/:imageId",requireAdmin,attachment(true));
  router.post("/admin/custom/:id/review",requireAdmin,response(req=>custom.review(req.params.id,req.body,req.adminName)));
  router.post("/admin/custom/:id/progress",requireAdmin,response(req=>custom.progress(req.params.id,req.body,req.adminName)));
  router.post("/admin/orders/:code/status",requireAdmin,response(req=>fulfillment.update(readyCode(req),req.body,req.adminName)));
  router.get("/admin/manage/:section",requireAdmin,response(req=>admin.list(req.params.section,req.query.q)));
  router.post("/admin/manage/categories/remove",requireAdmin,response(req=>admin.removeCategory(req.body,req.adminName)));
  router.post("/admin/manage/products/remove",requireAdmin,response(req=>admin.removeProduct(req.body,req.adminName)));
  router.post("/admin/manage/promotions/remove",requireAdmin,response(req=>admin.removePromotion(req.body,req.adminName)));
  router.post("/admin/manage/:section",requireAdmin,response(req=>admin.save(req.params.section,req.body,req.adminName)));
  return custom.maintain;
}

module.exports = { addM4Routes };
