const assert = require("node:assert/strict");
const { createHmac, randomUUID } = require("node:crypto");
const { spawn } = require("node:child_process");
const { createServer } = require("node:net");
const { setTimeout: delay } = require("node:timers/promises");
const path = require("node:path");
const { Pool } = require("pg");

if (process.env.PGHOST !== "127.0.0.1" || !/^lenly_m4_test_[a-z0-9_]+$/.test(process.env.PGDATABASE ?? "")
  || process.env.DATABASE_URL) throw new Error("Chỉ dùng database PostgreSQL loopback lenly_m4_test_* mới.");

const pool = new Pool();
const password = randomUUID();
const vnKey = randomUUID();
const merchant = "LENLYQA1";
const contact = { recipient:"Khách thử",phone:"0900000102",email:"khach-m4@example.test",address:"Địa chỉ dùng cho kiểm thử" };
const nonce = randomUUID().slice(0,8);
const date = new Intl.DateTimeFormat("sv-SE",{timeZone:"Asia/Ho_Chi_Minh"}).format(new Date(Date.now()+9*86400_000));

async function startApp(mode, customOrders = false) {
  const reservation = createServer();
  await new Promise(resolve=>reservation.listen(0,"127.0.0.1",resolve));
  const port = reservation.address().port;
  await new Promise(resolve=>reservation.close(resolve));
  const child = spawn(process.execPath,["server.js"],{
    cwd:path.join(__dirname,".."),
    env:{...process.env,HOST:"127.0.0.1",PORT:String(port),M3_ADMIN_PASSWORD:password,M3_SECURE_COOKIES:"0",
      M3_SMTP_HOST:"",M4_PAYMENT_MODE:mode,M4_VNPAY_TMN_CODE:merchant,M4_VNPAY_HASH_SECRET:vnKey,
      M4_PUBLIC_ORIGIN:"https://lenly-test.invalid",M4_CUSTOM_ORDERS_ONLINE:customOrders ? "1" : "0"},
    stdio:["ignore","inherit","inherit"],windowsHide:true,
  });
  const base = "http://127.0.0.1:" + port;
  try {
    for (let attempt=0; attempt<80; attempt++) {
      if (child.exitCode !== null) throw new Error("Server M4 thoát trước khi sẵn sàng.");
      const health = await fetch(base + "/health/db").catch(()=>null);
      if (health?.ok) return { child,base };
      await delay(120);
    }
    throw new Error("Server M4 chưa sẵn sàng.");
  } catch (error) {
    child.kill();
    throw error;
  }
}

function client(base, cookies = "") {
  return async function request(route, body, status = 200) {
    const response = await fetch(base + "/api/order-flow" + route, {
      headers:{ ...(cookies ? { Cookie:cookies } : {}), ...(body === undefined ? {} : {"Content-Type":"application/json"}) },
      ...(body === undefined ? {} : { method:"POST",body:JSON.stringify(body) }),
    });
    const json = response.headers.get("content-type")?.includes("json") ? await response.json() : null;
    assert.equal(response.status,status,route + " " + JSON.stringify(json));
    const cookie = response.headers.getSetCookie().filter(value=>!value.includes("Expires=Thu, 01 Jan 1970"))
      .map(value=>value.split(";")[0]).at(-1);
    return { data:json?.data,json,cookie,response };
  };
}

async function order(buyer, body, expected = 201) {
  const amount = (await buyer("/cod/quote",body)).data;
  return (await buyer("/cod/orders",{...contact,...body,requestKey:randomUUID(),quoteVersion:amount.quoteVersion},expected)).data;
}

async function adminState(admin, code, action, body = {}) {
  return (await admin("/admin/orders/" + code + "/status",{action,...body})).data;
}

async function selectPayment(c, body) {
  const attempt = (await c("/payments/start",body)).data;
  const url = new URL(attempt.url,"http://127.0.0.1");
  return { ...attempt, ticket:url.searchParams.get("ticket") };
}

async function tests(base) {
  const guest = client(base);
  assert.deepEqual((await guest("/payments/config")).data, { enabled:true, provider:"demo" });
  const login = await guest("/admin/login",{password});
  const admin = client(base,login.cookie);
  const a = await guest("/account/register",{name:"Kiểm thử mẫu A",email:"lenly-a-"+nonce+"@example.test",password},201);
  const b = await guest("/account/register",{name:"Kiểm thử mẫu B",email:"lenly-b-"+nonce+"@example.test",password},201);
  const buyer = client(base,a.cookie);
  const other = client(base,b.cookie);
  await buyer("/admin/manage/dashboard",undefined,401);
  await guest("/custom/requests",undefined,401);
  const areaId = (await guest("/shipping-areas")).data.find(area=>area.id.includes("inner"))?.id
    ?? (await guest("/shipping-areas")).data[0].id;
  const items = [{ variantId:"KC-001-DEFAULT",quantity:1 }];
  const body = { areaId,items };
  const buyNowPath = "/checkout.html?item=KC-001-DEFAULT%3A1&item=HL-001-DEFAULT%3A2";
  const signIn = await fetch(base + buyNowPath, { redirect:"manual" });
  assert.equal(signIn.status,302);
  const redirect = new URL(signIn.headers.get("location"),base);
  assert.equal(redirect.pathname,"/account-m4.html");
  assert.equal(redirect.searchParams.get("returnTo"),buyNowPath.slice(1));
  const checkout = await fetch(base + buyNowPath, { headers:{ Cookie:a.cookie }, redirect:"manual" });
  assert.equal(checkout.status,200);
  await guest("/cod/quote",body,401);
  await guest("/cod/orders",{...contact,...body},401);
  const ready = await order(buyer,body);
  const reviewsPath = "/products/KC-001/reviews";
  const ownReviewPath = reviewsPath + "/mine?order=" + ready.code;
  assert.equal(ready.status,"pending");
  assert.deepEqual((await buyer(ownReviewPath)).data,{signedIn:true,canReview:false,review:null});
  await guest("/cod/lookup",{code:ready.code,contact:"bad@example.test"},404);
  assert.equal((await buyer("/account/orders")).data.find(item=>item.code===ready.code).status,"pending");
  await admin("/admin/orders/" + ready.code + "/status",{action:"shipping"},409);
  await admin("/admin/orders/" + ready.code + "/confirm",{});
  assert.equal((await guest("/cod/lookup",{code:ready.code,contact:contact.phone})).data.status,"confirmed");
  const stock = async ()=>Number((await pool.query("select stock_quantity from product_variants where id='KC-001-DEFAULT'")).rows[0].stock_quantity);
  const before = await stock();
  await adminState(admin,ready.code,"preparing");
  await adminState(admin,ready.code,"shipping");
  assert.equal(await stock(),before-1);
  await admin("/admin/orders/" + ready.code + "/status",{action:"completed"},409);
  await adminState(admin,ready.code,"completed",{collected:true});
  assert.equal(await stock(),before-1);
  assert.equal((await buyer(ownReviewPath)).data.canReview,true);
  const rated = (await buyer(reviewsPath,{orderCode:ready.code,rating:5,comment:"Đánh giá thử từ chủ đơn."},201)).data.review;
  assert.deepEqual((await buyer(ownReviewPath)).data,{signedIn:true,canReview:false,review:rated});
  assert.deepEqual((await other(ownReviewPath)).data,{signedIn:true,canReview:false,review:null});
  assert.deepEqual((await guest(ownReviewPath)).data,{signedIn:false,canReview:false,review:null});
  assert.deepEqual((await guest(reviewsPath)).data.reviews,[rated]);
  console.log("PASS 1 · Đăng nhập giữ lựa chọn Mua ngay → đặt COD → Admin xác nhận → giao → thu tiền");
  console.log("PASS · Chủ đơn xem đánh giá của mình, nhận xét công khai dùng API riêng");

  const code = "QA-" + nonce.toUpperCase();
  await admin("/admin/manage/promotions",{productId:"KC-001",percent:10});
  await admin("/admin/manage/vouchers",{code,kind:"fixed",amount:10_000,minimum:100_000,maxUses:1,
    categoryId:"moc-khoa",endsAt:new Date(Date.now()+86400_000).toISOString()});
  const packs = { ...body, voucherCode:code, gifts:[{giftSetId:"GIFT-01",setQuantity:1,items:[
    {variantId:"KC-001-DEFAULT",quantity:1},{variantId:"HL-001-DEFAULT",quantity:1},
  ]}] };
  const quote = (await buyer("/cod/quote",packs)).data;
  assert.equal(quote.subtotal,125_000);
  assert.equal(quote.productDiscount,9_000);
  assert.equal(quote.voucherDiscount,10_000);
  assert.equal(quote.netSubtotal,106_000);
  const bundled = await order(buyer,packs);
  assert.equal(bundled.giftSets[0].name, "Món quà nhỏ");
  assert.equal(bundled.items.find(i=>i.variantId==="KC-001-DEFAULT").quantity,2);
  await buyer("/cod/quote",packs,422);
  await adminState(admin,bundled.code,"cancelled",{ reason:"Thiếu hàng thực tế" });
  assert.equal((await buyer("/cod/quote",packs)).data.voucherDiscount,10_000);
  const newBundle = await order(buyer,packs);
  await admin("/admin/orders/" + newBundle.code + "/confirm",{});
  assert.equal((await buyer("/account/orders")).data.find(item=>item.code===newBundle.code).giftSets[0].unitPrice,80_000);
  console.log("PASS 2 · Bộ quà + hàng lẻ → tồn gộp → giảm giá/voucher → đơn COD → tra cứu, Admin");

  const readyOnline = await order(buyer,{...body,paymentMethod:"sandbox"});
  assert.equal(readyOnline.status,"awaiting_payment");
  await guest("/payments/start",{kind:"ready",code:readyOnline.code,contact:contact.email},404);
  const first = await selectPayment(buyer,{kind:"ready",code:readyOnline.code});
  const paymentResult = id => "/payments/result?id=" + id;
  await guest(paymentResult(first.id),undefined,401);
  await other(paymentResult(first.id),undefined,404);
  assert.equal((await buyer(paymentResult(first.id))).data.status,"pending");
  await guest("/payments/demo",{id:first.id,ticket:first.ticket,outcome:"failed"});
  assert.equal((await buyer(paymentResult(first.id))).data.status,"failed");
  assert.equal((await buyer(paymentResult(first.id))).data.canRetry,true);
  const retry = await selectPayment(buyer,{kind:"ready",code:readyOnline.code});
  assert.notEqual(retry.id,first.id);
  assert.equal(retry.expiresAt,readyOnline.expiresAt);
  await guest("/payments/demo",{id:retry.id,ticket:retry.ticket,outcome:"paid"});
  const paidResult = (await buyer(paymentResult(retry.id))).data;
  assert.equal(paidResult.code,readyOnline.code);
  assert.equal(paidResult.status,"paid");
  assert.equal(paidResult.orderStatus,"pending");
  assert.equal(paidResult.canRetry,false);
  assert.equal((await guest("/payments/demo",{id:retry.id,ticket:retry.ticket,outcome:"paid"})).data.duplicate,true);
  assert.equal((await buyer("/account/orders")).data.find(x=>x.code===readyOnline.code).paymentStatus,"paid");
  assert.equal((await other("/account/orders")).data.some(x=>x.code===readyOnline.code),false);
  console.log("PASS · Thanh toán đơn mua sẵn: lỗi, thử lại trong hạn, nhận tiền đúng một lần");

  const common = {...contact,requestedDate:date,areaId,quantity:2};
  const f12 = (await buyer("/custom/requests",{...common,kind:"F12",variantId:"TL-001-DEFAULT"},201)).data;
  const endpoint = "/custom/requests/" + f12.id;
  const adminPath = "/admin/custom/" + f12.id;
  await other(endpoint,undefined,404);
  const q1 = (await admin(adminPath + "/review",{action:"quote",promisedDate:date,unitPrice:1_000})).data;
  const q2 = (await admin(adminPath + "/review",{action:"quote",promisedDate:date,unitPrice:1_000})).data;
  assert.equal(q2.subtotal,250_000);
  assert.equal(q2.deposit,125_000);
  await buyer(endpoint + "/decision",{action:"accept",version:q1.version},409);
  const custom = (await buyer(endpoint + "/decision",{action:"accept",version:q2.version})).data;
  assert.equal(custom.expires_at,q2.expires_at);
  assert.equal((await buyer(endpoint + "/decision",{action:"accept",version:q2.version})).data.request_id,f12.id);
  await admin(adminPath + "/progress",{action:"crafting"},409);
  const deposit = await selectPayment(buyer,{kind:"deposit",requestId:f12.id});
  await guest("/payments/demo",{id:deposit.id,ticket:deposit.ticket,outcome:"paid"});
  assert.equal((await buyer(endpoint)).data.order.status,"queued");
  await admin(adminPath + "/progress",{action:"crafting"});
  await admin(adminPath + "/progress",{action:"packed"});
  const balance = await selectPayment(buyer,{kind:"balance",requestId:f12.id});
  await guest("/payments/demo",{id:balance.id,ticket:balance.ticket,outcome:"paid"});
  await admin(adminPath + "/progress",{action:"shipping"});
  await admin(adminPath + "/progress",{action:"completed"});
  const finished = (await buyer(endpoint)).data;
  assert.equal(finished.order.status,"completed");
  assert.equal(finished.order.remaining,0);
  console.log("PASS 3A · F12 → báo giá 2 phiên bản → cọc 50% → sản xuất → thanh toán còn lại → hoàn thành");

  const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aXMsAAAAASUVORK5CYII=";
  const f13 = (await buyer("/custom/requests",{...common,quantity:1,kind:"F13",subject:"Thỏ theo yêu cầu",color:"Xanh",size:"10 cm",
    images:[{mime:"image/png",data:png}]},201)).data;
  const clientF13 = "/custom/requests/" + f13.id;
  const adminF13 = "/admin/custom/" + f13.id;
  const attachments = (await buyer(clientF13)).data.attachments;
  assert.equal(attachments.length,1);
  await other(clientF13 + "/images/" + attachments[0].id,undefined,404);
  await buyer(clientF13 + "/images/" + attachments[0].id);
  await admin(adminF13 + "/review",{action:"needs_info",note:"Xác nhận lại màu."});
  await buyer(clientF13 + "/revise",{...common,quantity:1,subject:"Thỏ theo yêu cầu",color:"Xanh nhạt",size:"10 cm"});
  const expired = (await admin(adminF13 + "/review",{action:"quote",promisedDate:date,unitPrice:99_999})).data;
  await pool.query("UPDATE custom_quotes SET expires_at=now()-interval '1 second' WHERE request_id=$1 AND version=$2",[f13.id,expired.version]);
  await buyer(clientF13 + "/decision",{action:"accept",version:expired.version},409);
  const renewed = (await admin(adminF13 + "/review",{action:"quote",promisedDate:date,unitPrice:99_999})).data;
  assert.equal(renewed.deposit,50_000);
  await buyer(clientF13 + "/decision",{action:"accept",version:renewed.version});
  const late = await selectPayment(buyer,{kind:"deposit",requestId:f13.id});
  await pool.query("UPDATE custom_orders SET expires_at=now()-interval '1 second' WHERE request_id=$1",[f13.id]);
  assert.equal((await guest("/payments/demo",{id:late.id,ticket:late.ticket,outcome:"paid"})).data.refundPending,true);
  await guest("/payments/demo",{id:late.id,ticket:late.ticket,outcome:"paid"});
  assert.equal((await buyer(clientF13)).data.order.status,"cancelled");
  const refunds = (await admin("/admin/manage/refunds")).data.filter(row=>row.custom_request_id===f13.id);
  assert.equal(refunds.length,1);
  assert.equal(refunds[0].amount,50_000);
  assert.equal((await pool.query("SELECT count(*)::int AS count FROM shop_outbox WHERE subject LIKE $1",["%"+f13.id])).rows[0].count,1);
  await admin("/admin/manage/refunds",{id:refunds[0].id,action:"refunding",reference:"Đã gửi yêu cầu thử"});
  await admin("/admin/manage/refunds",{id:refunds[0].id,action:"refunded",reference:"Xác nhận thử"});
  assert.equal((await buyer(clientF13)).data.order.payment_status,"refunded");
  console.log("PASS 3B · F13 → ảnh và quyền → bổ sung → báo giá hết hạn → cọc muộn, hoàn một lần");

  await admin("/admin/manage/categories",{id:"qa-"+nonce,name:"Nhóm kiểm thử"});
  await admin("/admin/manage/products",{id:"QA-001",categoryId:"qa-"+nonce,name:"Mẫu quản trị",
    description:"Mẫu",material:"Len",image:"images/product-1.webp",displayOrder:99,customEnabled:true});
  await admin("/admin/manage/variants",{id:"QA-001-DEFAULT",productId:"QA-001",name:"Mặc định",price:30_000,stock:5});
  const home = await fetch(base + "/api/products/QA-001");
  assert.equal((await home.json()).data.name,"Mẫu quản trị");
  await admin("/admin/manage/gifts",{id:"QA-"+nonce,name:"Bộ quản trị",items:[{variantId:"QA-001-DEFAULT",quantity:1}]});
  assert.ok((await guest("/gift-sets")).data.some(g=>g.name==="Bộ quản trị"));
  await admin("/admin/manage/users",{id:b.data.id,role:"customer",isActive:false});
  await other("/account",undefined,401);
  const dashboard = (await admin("/admin/manage/dashboard")).data;
  assert.ok(Number(dashboard.revenue)>0 && Number(dashboard.orders)>=5);
  assert.equal(dashboard.has_custom_requests,true);
  assert.ok(Number(dashboard.ready_revenue) < Number(dashboard.revenue));
  assert.equal(Object.values(dashboard.ready_status_counts).reduce((total,count)=>total+count,0),Number(dashboard.ready_orders));
  assert.equal(dashboard.ready_status_counts.completed,1);
  assert.equal(dashboard.ready_status_counts.cancelled,1);
  assert.equal(dashboard.custom_status_counts.completed,1);
  assert.equal(dashboard.custom_status_counts.cancelled,1);
  const countedOrders = [...Object.values(dashboard.ready_status_counts), ...Object.values(dashboard.custom_status_counts)];
  assert.equal(countedOrders.reduce((total, count)=>total+count,0),Number(dashboard.orders));
  console.log("PASS · Admin danh mục, sản phẩm, biến thể, mẫu bộ, quyền, voucher, hoàn tiền và thống kê");

  const remove = "/admin/manage/categories/remove";
  await buyer(remove,{ id:"qa-" + nonce },401);
  const used = await admin(remove,{ id:"qa-" + nonce },409);
  assert.equal(used.json.error.code,"CATEGORY_IN_USE");
  const categoryId = "qa-empty-" + nonce;
  await admin("/admin/manage/categories",{ id:categoryId,name:"Danh mục thử xóa" });
  const voucher = await admin("/admin/manage/vouchers",{
    code:"TEST-CAT-" + nonce.toUpperCase(), kind:"fixed", amount:1000, maxUses:1,
    categoryId, endsAt:new Date(Date.now()+86400_000).toISOString(),
  });
  assert.ok(voucher.data.enabled);
  await admin(remove,{ id:categoryId },409);
  await pool.query("UPDATE shop_vouchers SET category_id=NULL WHERE code=$1",[voucher.data.code]);
  assert.equal((await admin(remove,{ id:categoryId })).data.id,categoryId);
  await admin(remove,{ id:categoryId },404);
  assert.ok(!(await admin("/admin/manage/categories")).data.some(category=>category.id===categoryId));
  assert.equal((await pool.query(
    "SELECT event FROM shop_admin_events WHERE subject=$1 ORDER BY id DESC LIMIT 1",
    ["categories:" + categoryId])).rows[0].event,"removed");
  console.log("PASS · Xóa danh mục trống, giữ danh mục có sản phẩm/voucher và lưu vết");

  const shipping = "/admin/manage/shipping";
  assert.deepEqual((await admin(shipping)).data,{hcm:20000,other:40000});
  await buyer(shipping,{hcm:21000,other:41000},401);
  await admin(shipping,{hcm:21000,other:-1},400);
  assert.deepEqual((await admin(shipping)).data,{hcm:20000,other:40000});
  await admin(shipping,{hcm:21000,other:41000});
  const provinces = (await guest("/shipping-areas?level=province")).data;
  assert.ok(provinces.length > 2 && provinces.some(area=>area.id === "province-79"));
  for (const area of provinces) assert.equal(area.baseFee,area.id === "province-79" ? 21000 : 41000);
  for (const [areaId, fee] of [["province-79",21000],["demo-outer",21000],["province-01",41000]]) {
    assert.equal((await buyer("/cod/quote",{areaId,items})).data.shippingFee,fee);
  }
  assert.equal((await buyer("/cod/quote",{
    areaId:"province-01",items:[{variantId:"KC-001-DEFAULT",quantity:8}],
  })).data.shippingFee,0);
  const shippedOutside = await order(buyer,{areaId:"province-01",items});
  assert.equal((await admin("/admin/orders/" + shippedOutside.code)).data.shippingFee,41000);
  assert.equal((await admin("/admin/orders/" + ready.code)).data.shippingFee,ready.shippingFee);
  console.log("PASS · Hai mức phí áp dụng cho checkout, miễn phí đạt ngưỡng và giữ phí đơn đã đặt");

  await pool.query("UPDATE cod_orders SET created_at=$1 WHERE code=$2",["2026-02-08T16:59:59.999Z",ready.code]);
  await pool.query("UPDATE cod_orders SET created_at=$1 WHERE code=$2",["2026-02-08T17:00:00.000Z",shippedOutside.code]);
  const orderSearch = "/admin/orders?";
  const oneDay = "from=2026-02-08&to=2026-02-08";
  await buyer(orderSearch + oneDay,undefined,401);
  assert.deepEqual((await admin(orderSearch + oneDay)).data.map(row=>row.code),[ready.code]);
  assert.deepEqual((await admin(orderSearch + "to=2026-02-09&status=pending&q=" + shippedOutside.code.slice(-8).toLowerCase()))
    .data.map(row=>row.code),[shippedOutside.code]);
  assert.deepEqual((await admin(orderSearch + "from=2026-02-09&q=" + ready.code)).data,[]);
  await admin(orderSearch + "from=2026-02-09&to=2026-02-08",undefined,400);
  await admin(orderSearch + "from=2026-02-30",undefined,400);
  console.log("PASS · Lọc ngày đặt theo giờ Việt Nam, gồm cả ngày cuối và kết hợp trạng thái/mã đơn");

  const productPath = "/admin/manage/products";
  const promotionPath = "/admin/manage/promotions";
  const product = { id:"QA-002",categoryId:"qa-"+nonce,name:"Mẫu thử xóa",
    description:"Mẫu",image:"images/product-1.webp",displayOrder:100 };
  const variant = { id:"QA-002-DEFAULT",productId:product.id,name:"Mặc định",price:30_000,stock:5 };
  const purchase = { areaId,items:[{ variantId:variant.id,quantity:1 }] };
  await admin(productPath,product);
  await admin("/admin/manage/variants",variant);
  await buyer(productPath + "/remove",{id:product.id},401);
  assert.equal((await admin(productPath + "/remove",{id:product.id})).data.softDeleted,false);
  assert.equal((await pool.query("SELECT id FROM products WHERE id=$1",[product.id])).rowCount,0);
  assert.equal((await pool.query("SELECT id FROM product_variants WHERE id=$1",[variant.id])).rowCount,0);

  await admin(productPath,product);
  await admin("/admin/manage/variants",variant);
  const discount = (await admin(promotionPath,{productId:product.id,percent:10})).data;
  const savedOrder = await order(buyer,purchase);
  assert.equal(savedOrder.productDiscount,3_000);
  await buyer(promotionPath + "/remove",{id:discount.id},401);
  await admin(promotionPath + "/remove",{id:discount.id});
  await admin(promotionPath + "/remove",{id:discount.id},404);
  assert.ok(!(await admin(promotionPath)).data.some(row=>row.id===discount.id));
  assert.equal((await buyer("/cod/quote",purchase)).data.productDiscount,0);

  assert.equal((await admin(productPath + "/remove",{id:product.id})).data.softDeleted,true);
  await admin(productPath + "/remove",{id:product.id},404);
  assert.ok(!(await admin(productPath)).data.some(row=>row.id===product.id));
  assert.ok(!(await admin("/admin/manage/variants")).data.some(row=>row.id===variant.id));
  await admin(productPath,product,409);
  await admin("/admin/manage/variants",variant,409);
  assert.equal((await fetch(base + "/api/products/" + product.id)).status,404);
  await admin("/admin/orders/" + savedOrder.code + "/confirm",{});
  await adminState(admin,savedOrder.code,"preparing");
  await adminState(admin,savedOrder.code,"shipping");
  await adminState(admin,savedOrder.code,"completed",{collected:true});
  const history = (await buyer("/account/orders")).data.find(row=>row.code===savedOrder.code);
  assert.equal(history.status,"completed");
  assert.equal(history.total,savedOrder.total);
  assert.equal(history.productDiscount,savedOrder.productDiscount);
  assert.equal(history.items[0].productName,product.name);
  assert.equal(history.items[0].unitPrice,variant.price);
  console.log("PASS · Xóa sản phẩm chưa dùng, xóa mềm sản phẩm đã bán, xóa khuyến mãi và giữ lịch sử đơn");
}

async function verifyVnpay(base) {
  const guest = client(base);
  assert.deepEqual((await guest("/payments/config")).data, { enabled:true, provider:"vnpay" });
  const account = await guest("/account/login",{ identifier:"lenly-a-"+nonce+"@example.test",password });
  const buyer = client(base,account.cookie);
  assert.deepEqual((await guest("/custom/config")).data, { acceptsNewRequests:false });
  assert.equal((await buyer("/custom/requests",{},403)).json.error.code,"CUSTOM_ORDER_CONTACT_ONLY");
  assert.ok((await buyer("/custom/requests")).data.length > 0);
  console.log("PASS · Bản mặc định nhận đặt làm qua Zalo và giữ lịch sử yêu cầu cũ");
  const areaId = (await guest("/shipping-areas")).data[0].id;
  const sample = await order(buyer,{areaId,items:[{variantId:"PK-001-DEFAULT",quantity:1}],paymentMethod:"sandbox"});
  const payment = await selectPayment(buyer,{kind:"ready",code:sample.code});
  const uri = new URL(payment.url);
  assert.equal(uri.origin,"https://sandbox.vnpaytest.vn");
  assert.equal(uri.searchParams.get("vnp_Amount"),String(payment.amount*100));
  const baseFields = {
    vnp_Amount:String(payment.amount*100),vnp_ResponseCode:"00",vnp_TransactionStatus:"00",
    vnp_TmnCode:merchant,vnp_TransactionNo:"610901",vnp_TxnRef:payment.id.replaceAll("-",""),
  };
  const resultPath = "/payments/result?id=" + baseFields.vnp_TxnRef;
  assert.equal((await buyer(resultPath)).data.status,"pending");
  function sign(fields) {
    return createHmac("sha512",vnKey).update(new URLSearchParams(Object.entries(fields).sort()).toString()).digest("hex");
  }
  async function notify(fields, hash = sign(fields)) {
    const query = new URLSearchParams({...fields,vnp_SecureHash:hash});
    return (await guest("/payments/vnpay/ipn?" + query.toString())).json.RspCode;
  }
  assert.equal(await notify(baseFields,"0".repeat(128)),"97");
  assert.equal(await notify({...baseFields,vnp_Amount:String(payment.amount*100+100)}),"04");
  assert.equal(await notify(baseFields),"00");
  assert.equal((await buyer(resultPath)).data.status,"paid");
  assert.equal(await notify(baseFields),"02");
  assert.equal((await buyer("/account/orders")).data.find(item=>item.code===sample.code).paidAmount,payment.amount);
  console.log("PASS · Hợp đồng VNPay Sandbox qua IPN giả lập ký hợp lệ trong kiểm thử cục bộ");
}

async function main() {
  const apps = [];
  try {
    apps.push(await startApp("demo",true));
    await tests(apps[0].base);
    apps.push(await startApp("vnpay"));
    await verifyVnpay(apps[1].base);
  } finally {
    for (const app of apps) app.child.kill();
    await pool.end();
  }
}
main().catch(error=>{ console.error(error); process.exitCode=1; });
