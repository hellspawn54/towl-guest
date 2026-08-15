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
    const [settings] = await connection.execute(
      "SELECT setting_value active_map FROM server_settings WHERE setting_key='active_map' LIMIT 1"
    );
    const activeMap = settings[0]?.active_map || "chernarusplus";
    const [allSpawns] = await connection.execute(
      "SELECT discord_id,map_key,x,y,z,last_updated FROM shop_spawns ORDER BY last_updated DESC"
    );
    const [activeSpawns] = await connection.execute(
      "SELECT discord_id,map_key,x,y,z,last_updated FROM shop_spawns WHERE map_key=? ORDER BY last_updated DESC",
      [activeMap]
    );
    console.log(JSON.stringify({ activeMap, allSpawns, activeSpawns }, null, 2));
  } finally {
    await connection.end();
  }
}

main().catch((error) => {
  console.error(error?.stack || error?.message || error);
  process.exit(1);
});
