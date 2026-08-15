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
    const [tables] = await connection.query("SHOW TABLES LIKE 'base_structure%'");
    console.log("[tables]");
    console.log(JSON.stringify(tables, null, 2));
    for (const table of ["base_structure_purchases", "base_structure_installations"]) {
      const [columns] = await connection.query(`SHOW COLUMNS FROM \`${table}\``);
      console.log(`\n[${table}]`);
      console.log(columns.map((row) => `${row.Field}:${row.Type}`).join("\n"));
    }
  } finally {
    await connection.end();
  }
}

main().catch((error) => {
  console.error(error?.stack || error?.message || error);
  process.exit(1);
});
