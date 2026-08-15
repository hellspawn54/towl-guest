require("dotenv").config({ path: "/root/towl-guest/.env" });
const mysql = require("mysql2/promise");

async function main() {
  const connection = await mysql.createConnection({
    host: process.env.DB_HOST || "localhost",
    port: process.env.DB_PORT,
    user: process.env.DB_USER,
    password: process.env.DB_PASS,
    database: process.env.DB_NAME || "towl",
  });
  try {
    const [templates] = await connection.execute(
      "UPDATE base_structure_templates SET placement_type='two_anchor' WHERE placement_type='three_anchor'"
    );
    const [shop] = await connection.execute(
      "UPDATE shop_items SET placement_type='two_anchor' WHERE placement_type='three_anchor'"
    );
    const [rows] = await connection.execute(
      "SELECT id,template_key,display_name,placement_type FROM base_structure_templates ORDER BY id DESC LIMIT 5"
    );
    console.log(JSON.stringify({
      templatesChanged: templates.affectedRows,
      shopItemsChanged: shop.affectedRows,
      rows,
    }, null, 2));
  } finally {
    await connection.end();
  }
}

main().catch((error) => {
  console.error(error?.stack || error?.message || error);
  process.exit(1);
});
