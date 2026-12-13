const { OrderError, cleanText, voucherCode } = require("./validation");
const { transaction } = require("./service");
const { customGiftSetId } = require("./gifts");
const { settleRefund } = require("./refunds");

const keyPattern = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const money = value => Number.isInteger(value) && value >= 0 && value <= 100_000_000;
const invalid = message => new OrderError(400,"INVALID_ADMIN_DATA",message);

function text(value, max, required = false) {
  const clean = cleanText(value);
  if (clean.length > max || (required && !clean)) throw invalid("Vui lòng kiểm tra độ dài và các trường bắt buộc.");
  return clean;
}

function key(value) {
  if (typeof value !== "string" || !keyPattern.test(value)) throw invalid("Mã dữ liệu không hợp lệ.");
  return value;
}

function when(value, required = false) {
  if (!value && !required) return null;
  if (typeof value !== "string" || value.length > 30 || !Number.isFinite(Date.parse(value))) {
    throw invalid("Ngày giờ không hợp lệ.");
  }
  return new Date(value);
}

function createAdmin(pool) {
  async function list(section, query = "") {
    if (section === "shipping") {
      const { rows } = await pool.query("SELECT region,fee FROM shop_shipping_rates");
      return Object.fromEntries(rows.map(({region,fee})=>[region,fee]));
    }
    const sql = {
      categories:"SELECT * FROM categories ORDER BY id",
      products:"SELECT * FROM products WHERE deleted_at IS NULL ORDER BY display_order,id",
      variants:"SELECT v.* FROM product_variants v JOIN products p ON p.id=v.product_id "
        + "WHERE p.deleted_at IS NULL ORDER BY v.product_id,v.id",
      gifts:"SELECT g.*,coalesce(jsonb_agg(jsonb_build_object('variantId',v.variant_id,'quantity',v.default_quantity)) "
        + "FILTER (WHERE v.variant_id IS NOT NULL),'[]') AS items FROM gift_sets g LEFT JOIN gift_set_variants v "
        + "ON v.gift_set_id=g.id GROUP BY g.id ORDER BY g.id",
      users:"SELECT id,email,display_name,role,active FROM shop_accounts "
        + "WHERE position(lower($1) IN lower(email || ' ' || display_name))>0 ORDER BY id DESC LIMIT 100",
      vouchers:"SELECT * FROM shop_vouchers ORDER BY code",
      promotions:"SELECT * FROM shop_promotions ORDER BY id DESC",
      refunds:"SELECT r.*,o.code FROM shop_refunds r LEFT JOIN cod_orders o ON o.id=r.cod_order_id ORDER BY r.id DESC LIMIT 100",
    }[section];
    if (section === "dashboard") {
      const result = await pool.query(
        "WITH totals AS (SELECT (SELECT coalesce(sum(paid_amount),0) FROM cod_orders WHERE status IN ('pending','confirmed','preparing','shipping','completed')) AS ready_revenue, "
        + "(SELECT coalesce(sum(paid_amount),0) FROM custom_orders WHERE status IN ('queued','crafting','packed','shipping','completed')) AS custom_revenue, "
        + "(SELECT count(*) FROM cod_orders) AS ready_orders, (SELECT count(*) FROM custom_orders) AS custom_orders, "
        + "EXISTS (SELECT 1 FROM custom_requests) AS has_custom_requests, "
        + "(SELECT count(*) FROM shop_accounts WHERE role='customer') AS customers, "
        + "(SELECT coalesce(sum(i.quantity),0) FROM cod_order_items i JOIN cod_orders o ON o.id=i.order_id WHERE o.status IN ('confirmed','preparing')) AS waiting_ready, "
        + "(SELECT coalesce(sum(r.quantity),0) FROM custom_requests r JOIN custom_orders o ON o.request_id=r.id WHERE o.status='packed') AS waiting_custom) "
        + "SELECT *,ready_revenue+custom_revenue AS revenue, ready_orders+custom_orders AS orders, "
        + "coalesce((SELECT json_agg(p) FROM (SELECT i.product_name,sum(i.quantity)::int AS quantity FROM cod_order_items i "
        + "JOIN cod_orders o ON o.id=i.order_id WHERE o.status='completed' GROUP BY i.product_name ORDER BY quantity DESC LIMIT 5) p),'[]') AS best_sellers, "
        + "coalesce((SELECT json_object_agg(status, quantity) FROM "
        + "(SELECT status, count(*) AS quantity FROM cod_orders GROUP BY status) ready),'{}') AS ready_status_counts, "
        + "coalesce((SELECT json_object_agg(status, quantity) FROM "
        + "(SELECT status, count(*) AS quantity FROM custom_orders GROUP BY status) custom),'{}') AS custom_status_counts "
        + "FROM totals");
      return result.rows[0];
    }
    if (!sql || typeof sql !== "string") throw new OrderError(404,"ADMIN_SECTION_NOT_FOUND","Không tìm thấy khu vực quản lý.");
    return (await pool.query(sql, section === "users" ? [text(query,100)] : [])).rows;
  }

  async function save(section, body, actor) {
    const id = body?.id;
    const active = body?.isActive !== false;
    return transaction(pool, async db => {
      let result;
      if (section === "categories") {
        result = await db.query("INSERT INTO categories(id,name) VALUES($1,$2) ON CONFLICT(id) DO UPDATE SET name=excluded.name RETURNING *",
          [key(id),text(body.name,100,true)]);
      } else if (section === "products") {
        const image = text(body.image,200,true);
        if (!/^[A-Z]{2}-[0-9]{3}$/.test(id ?? "") || !/^images\/[A-Za-z0-9_/-]+\.(webp|png|jpe?g|avif)$/i.test(image)
          || !Number.isInteger(body.displayOrder) || body.displayOrder < 1 || body.displayOrder > 10000) throw invalid("Kiểm tra mã, ảnh và thứ tự của sản phẩm.");
        result = await db.query(
          "INSERT INTO products(id,category_id,name,description,image,material,is_active,display_order,custom_enabled) "
          + "VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT(id) DO UPDATE SET category_id=excluded.category_id,name=excluded.name,"
          + "description=excluded.description,image=excluded.image,material=excluded.material,is_active=excluded.is_active,"
          + "display_order=excluded.display_order,custom_enabled=excluded.custom_enabled "
          + "WHERE products.deleted_at IS NULL RETURNING *",
          [id,key(body.categoryId),text(body.name,100,true),text(body.description,1500),image,
            text(body.material,200),active,body.displayOrder,body.customEnabled === true]);
      } else if (section === "variants") {
        if (!money(body.price) || !Number.isInteger(body.stock) || body.stock < 0 || body.stock > 100000) {
          throw invalid("Giá và tồn phải là số nguyên không âm.");
        }
        result = await db.query(
          "INSERT INTO product_variants(id,product_id,name,color,size,price,stock_quantity,is_active) "
          + "SELECT $1,p.id,$3,$4,$5,$6,$7,$8 FROM products p WHERE p.id=$2 AND p.deleted_at IS NULL "
          + "ON CONFLICT(id) DO UPDATE SET name=excluded.name,color=excluded.color,size=excluded.size,price=excluded.price,"
          + "stock_quantity=excluded.stock_quantity,is_active=excluded.is_active WHERE product_variants.product_id=excluded.product_id RETURNING *",
          [key(id),key(body.productId),text(body.name,100,true),text(body.color,120),text(body.size,120),body.price,body.stock,active]);
      } else if (section === "gifts") {
        key(id);
        if (id === customGiftSetId) throw invalid("Mã này dành cho bộ quà tự chọn.");
        const items = body.items;
        if (!Array.isArray(items) || items.length > 30 || !items.some(i=>i?.quantity > 0)
          || new Set(items.map(i=>i?.variantId)).size !== items.length) throw invalid("Bộ mẫu cần có ít nhất một món và không trùng mã biến thể.");
        result = await db.query(
          "INSERT INTO gift_sets(id,name,is_active) VALUES($1,$2,$3) ON CONFLICT(id) DO UPDATE SET name=excluded.name,is_active=excluded.is_active RETURNING *",
          [id,text(body.name,100,true),active]);
        await db.query("DELETE FROM gift_set_variants WHERE gift_set_id=$1",[id]);
        for (const item of items) {
          if (!Number.isInteger(item?.quantity) || item.quantity < 0 || item.quantity > 99) throw invalid("Số món trong mẫu không hợp lệ.");
          const saved = await db.query("INSERT INTO gift_set_variants(gift_set_id,variant_id,default_quantity) "
            + "SELECT $1,v.id,$3 FROM product_variants v JOIN products p ON p.id=v.product_id WHERE v.id=$2 AND (NOT $4 OR v.is_active AND p.is_active)",
          [id,key(item.variantId),item.quantity,active]);
          if (!saved.rowCount) throw invalid("Mẫu có biến thể không tồn tại hoặc đã dừng bán.");
        }
      } else if (section === "users") {
        if (!/^[1-9][0-9]{0,17}$/.test(String(id)) || !["admin","customer"].includes(body.role)) throw invalid("Quyền người dùng không hợp lệ.");
        if (actor === "account:" + id && (body.role !== "admin" || !active)) throw invalid("Dùng tài khoản quản trị khác để thay quyền của chính mình.");
        result = await db.query("UPDATE shop_accounts SET role=$2,active=$3 WHERE id=$1 RETURNING id,email,display_name,role,active",
          [id,body.role,active]);
        if (!active) await db.query("DELETE FROM shop_sessions WHERE account_id=$1",[id]);
      } else if (section === "vouchers") {
        const code = voucherCode(body.code);
        const starts = when(body.startsAt);
        const end = when(body.endsAt,true);
        if (!code || !["fixed","percent"].includes(body.kind) || !money(body.amount) || !body.amount
          || (body.kind === "percent" && body.amount > 100) || !money(body.minimum ?? 0)
          || (body.maxDiscount != null && (!money(body.maxDiscount) || !body.maxDiscount))
          || !Number.isInteger(body.maxUses) || body.maxUses <= 0 || end <= (starts ?? new Date())
          || (body.categoryId && body.productId)) throw invalid("Kiểm tra loại, thời hạn, phạm vi và hạn mức voucher.");
        result = await db.query(
          "INSERT INTO shop_vouchers(code,kind,amount,minimum,max_discount,max_uses,category_id,product_id,return_on_customer_cancel,starts_at,ends_at,enabled) "
          + "VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,coalesce($10,now()),$11,$12) ON CONFLICT(code) DO UPDATE SET "
          + "kind=excluded.kind,amount=excluded.amount,minimum=excluded.minimum,max_discount=excluded.max_discount,max_uses=excluded.max_uses,"
          + "category_id=excluded.category_id,product_id=excluded.product_id,return_on_customer_cancel=excluded.return_on_customer_cancel,"
          + "starts_at=excluded.starts_at,ends_at=excluded.ends_at,enabled=excluded.enabled RETURNING *",
          [code,body.kind,body.amount,body.minimum ?? 0,body.maxDiscount ?? null,body.maxUses,
            body.categoryId ? key(body.categoryId) : null,body.productId ? key(body.productId) : null,body.returnOnCustomerCancel === true,
            starts,end,active]);
      } else if (section === "promotions") {
        const starts = when(body.startsAt);
        const end = when(body.endsAt);
        if (!Number.isInteger(body.percent) || body.percent < 1 || body.percent > 50 || (end && end <= (starts ?? new Date()))
          || (id != null && !/^[1-9][0-9]{0,17}$/.test(String(id)))) throw invalid("Khuyến mãi sản phẩm từ 1% đến 50% và cần có thời hạn hợp lệ.");
        const args=[key(body.productId),body.percent,body.combinable !== false,active,starts,end];
        result = id == null
          ? await db.query("INSERT INTO shop_promotions(product_id,percent,combinable,enabled,starts_at,ends_at) "
            + "VALUES($1,$2,$3,$4,coalesce($5,now()),$6) RETURNING *", args)
          : await db.query("UPDATE shop_promotions SET product_id=$1,percent=$2,combinable=$3,enabled=$4,starts_at=coalesce($5,now()),ends_at=$6 WHERE id=$7 RETURNING *", [...args,id]);
      } else if (section === "shipping") {
        const { hcm, other } = body ?? {};
        if (!money(hcm) || !money(other)) throw invalid("Nhập phí giao hợp lệ cho cả hai khu vực.");
        await db.query(
          "INSERT INTO shop_shipping_rates(region,fee) VALUES('hcm',$1),('other',$2) "
          + "ON CONFLICT(region) DO UPDATE SET fee=excluded.fee", [hcm,other]);
        await db.query("INSERT INTO shop_admin_events(actor,subject,event) VALUES($1,'shipping:rates','saved')",[actor]);
        return { hcm, other };
      } else if (section === "refunds") {
        const row = await settleRefund(db,id,body.action,body.reference,actor);
        result = { rows:[row] };
      } else throw new OrderError(404,"ADMIN_SECTION_NOT_FOUND","Không tìm thấy khu vực quản lý.");
      if (!result.rows?.length) throw new OrderError(409,"ADMIN_UPDATE_CONFLICT","Bản ghi không tồn tại hoặc không thể thay đổi.");
      const row = result.rows[0];
      await db.query("INSERT INTO shop_admin_events(actor,subject,event) VALUES($1,$2,$3)",
        [actor,section + ":" + (row.id ?? row.code ?? ""), "saved"]);
      return row;
    }).catch(error => {
      if (["23503","23514","23505","22P02"].includes(error.code)) throw invalid("Dữ liệu tham chiếu sai hoặc đã tồn tại.");
      throw error;
    });
  }
  async function removeCategory(body, actor) {
    const id = key(body?.id);
    try {
      return await transaction(pool, async db => {
        const { rows: [category] } = await db.query(
          "DELETE FROM categories WHERE id=$1 RETURNING id, name", [id]);
        if (!category) throw new OrderError(404, "CATEGORY_NOT_FOUND", "Danh mục đã bị xóa hoặc không tồn tại.");
        await db.query("INSERT INTO shop_admin_events(actor,subject,event) VALUES($1,$2,$3)",
          [actor, "categories:" + id, "removed"]);
        return category;
      });
    } catch (error) {
      if (["23001", "23503"].includes(error.code)) {
        throw new OrderError(409, "CATEGORY_IN_USE", "Danh mục đang được sản phẩm hoặc voucher sử dụng. Hãy chuyển các liên kết trước khi xóa.");
      }
      throw error;
    }
  }

  async function removeProduct(body, actor) {
    const id = key(body?.id);
    return transaction(pool, async db => {
      // Dùng cùng thứ tự khóa biến thể với checkout và xử lý giao hàng.
      const variants = await db.query("SELECT id FROM product_variants WHERE product_id=$1 ORDER BY id FOR UPDATE", [id]);
      const { rows: [product] } = await db.query(
        "SELECT id,name FROM products WHERE id=$1 AND deleted_at IS NULL FOR UPDATE", [id]);
      if (!product) throw new OrderError(404, "PRODUCT_NOT_FOUND", "Sản phẩm đã bị xóa hoặc không tồn tại.");

      const { rows: [{ used }] } = await db.query(
        "SELECT EXISTS (SELECT 1 FROM custom_requests WHERE details #>> '{variant,id}' = ANY($1::text[])) AS used",
        [variants.rows.map(variant => variant.id)]);
      let softDeleted = used;
      if (!softDeleted) {
        await db.query("SAVEPOINT remove_product");
        try {
          await db.query("DELETE FROM product_variants WHERE product_id=$1", [id]);
          await db.query("DELETE FROM products WHERE id=$1", [id]);
        } catch (error) {
          if (!["23001", "23503"].includes(error.code)) throw error;
          await db.query("ROLLBACK TO SAVEPOINT remove_product");
          softDeleted = true;
        }
        await db.query("RELEASE SAVEPOINT remove_product");
      }
      if (softDeleted) {
        await db.query("UPDATE products SET is_active=false,deleted_at=now() WHERE id=$1", [id]);
      }
      await db.query("INSERT INTO shop_admin_events(actor,subject,event) VALUES($1,$2,$3)",
        [actor, "products:" + id, softDeleted ? "archived" : "removed"]);
      return { ...product, softDeleted };
    });
  }

  async function removePromotion(body, actor) {
    const id = String(body?.id ?? "");
    if (!/^[1-9][0-9]{0,17}$/.test(id)) throw invalid("Mã khuyến mãi không hợp lệ.");
    return transaction(pool, async db => {
      const { rows: [promotion] } = await db.query(
        "DELETE FROM shop_promotions WHERE id=$1 RETURNING id", [id]);
      if (!promotion) throw new OrderError(404, "PROMOTION_NOT_FOUND", "Khuyến mãi đã bị xóa hoặc không tồn tại.");
      await db.query("INSERT INTO shop_admin_events(actor,subject,event) VALUES($1,$2,$3)",
        [actor, "promotions:" + id, "removed"]);
      return promotion;
    });
  }

  return { list,save,removeCategory,removeProduct,removePromotion };
}

module.exports = { createAdmin };
