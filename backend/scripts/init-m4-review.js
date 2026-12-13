const { readFile } = require("node:fs/promises");
const path = require("node:path");
const pool = require("../db");

const files = [
  "001_schema.sql", "002_seed.sql", "003_guest_cod_orders.sql",
  "004_demo_shipping.sql", "005_gift_checkout.sql", "006_m4_functions.sql",
];
const fullDiyCatalog = process.argv.includes("--catalog-diy");
if (fullDiyCatalog || process.argv.includes("--rabbit-diy")) files.push("007_demo_rabbit_materials.sql");
if (fullDiyCatalog) files.push(
  "008_demo_diy_catalog.sql", "009_demo_diy_product_images.sql", "010_demo_yarn_rolls.sql", "011_demo_yarn_10g_rolls.sql",
  "012_demo_gift_packaging.sql",
);
files.push("013_product_reviews.sql", "014_shipping_provinces.sql", "015_account_phone.sql");
if (fullDiyCatalog) files.push("016_demo_product_promotions.sql");
files.push("017_shipping_rates.sql", "018_admin_product_removal.sql");

async function main() {
  const db = await pool.connect();
  try {
    const { rows: [current] } = await db.query("SELECT current_database() AS name");
    if (current.name !== "lenly_m4_review") throw new Error("Chỉ khởi tạo database riêng lenly_m4_review.");
    await db.query("SELECT pg_advisory_lock(770006)");
    await db.query("CREATE TABLE IF NOT EXISTS lenly_review_migrations(name text PRIMARY KEY)");
    const { rows } = await db.query("SELECT name FROM lenly_review_migrations");
    if (!rows.length && (await db.query("SELECT to_regclass('public.categories') AS existing")).rows[0].existing) {
      throw new Error("Database đã có dữ liệu chưa được quản lý bằng migration của bản thử.");
    }
    const executed = new Set(rows.map(row=>row.name));
    for (const name of files) {
      if (executed.has(name)) continue;
      const sql = await readFile(path.join(__dirname, "..", "sql", name), "utf8");
      await db.query("BEGIN");
      try {
        await db.query(sql.replace(/^\s*BEGIN;\s*/i,"").replace(/\s*COMMIT;\s*$/i,""));
        await db.query("INSERT INTO lenly_review_migrations(name) VALUES($1)",[name]);
        await db.query("COMMIT");
      } catch (error) {
        await db.query("ROLLBACK");
        throw error;
      }
      console.log("Đã nạp " + name);
    }
  } finally {
    await db.query("SELECT pg_advisory_unlock(770006)").catch(()=>{});
    db.release();
    await pool.end();
  }
}

main().catch(async error => {
  console.error(error.code ?? error.message);
  await pool.end().catch(()=>{});
  process.exitCode = 1;
});
