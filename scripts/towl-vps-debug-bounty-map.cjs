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
      "SELECT setting_key,setting_value FROM server_settings WHERE setting_key IN ('active_map','operations_map_enabled')"
    );
    const [bounties] = await connection.execute(`
      SELECT b.id,b.player_gamertag,b.status,b.reason,b.expires_at,gb.map_key AS base_map,gb.name AS base_name
      FROM guard_bounties b
      LEFT JOIN guard_bases gb ON gb.id=b.guard_base_id
      ORDER BY b.id DESC
      LIMIT 20
    `);
    const [locations] = await connection.execute(`
      SELECT l.id,l.guard_bounty_id,l.player_gamertag,l.map_key,l.world_x,l.world_y,l.world_z,l.observed_at,l.expires_at,
             b.status AS bounty_status,b.expires_at AS bounty_expires
      FROM guard_bounty_locations l
      LEFT JOIN guard_bounties b ON b.id=l.guard_bounty_id
      ORDER BY l.id DESC
      LIMIT 30
    `);
    const [visibleSakhal] = await connection.execute(`
      SELECT l.id,l.guard_bounty_id,l.player_gamertag,l.map_key,l.world_x,l.world_y,l.observed_at,b.reason
      FROM guard_bounty_locations l
      JOIN guard_bounties b ON b.id=l.guard_bounty_id
      WHERE l.map_key='sakhal'
        AND l.expires_at>NOW()
        AND b.status='active'
        AND b.expires_at>NOW()
        AND l.world_x IS NOT NULL
        AND l.world_y IS NOT NULL
      ORDER BY l.observed_at DESC
      LIMIT 100
    `);
    console.log(JSON.stringify({ settings, bounties, locations, visibleSakhal }, null, 2));
  } finally {
    await connection.end();
  }
}

main().catch((error) => {
  console.error(error?.stack || error?.message || error);
  process.exit(1);
});
