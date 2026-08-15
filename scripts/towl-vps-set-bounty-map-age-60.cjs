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
    const [rules] = await connection.execute(
      "UPDATE guard_rule_sets SET public_location_max_age_minutes=60 WHERE public_bounty_tracking=1"
    );
    const [locations] = await connection.execute(`
      UPDATE guard_bounty_locations l
      JOIN guard_bounties b ON b.id=l.guard_bounty_id
      SET l.expires_at=DATE_ADD(l.observed_at,INTERVAL 60 MINUTE)
      WHERE b.status='active'
        AND b.expires_at>NOW()
        AND l.map_key='sakhal'
    `);
    const [visible] = await connection.execute(`
      SELECT l.id,l.guard_bounty_id,l.player_gamertag,l.map_key,l.world_x,l.world_y,l.observed_at,l.expires_at,b.status
      FROM guard_bounty_locations l
      JOIN guard_bounties b ON b.id=l.guard_bounty_id
      WHERE l.map_key='sakhal'
        AND l.expires_at>NOW()
        AND b.status='active'
        AND b.expires_at>NOW()
      ORDER BY l.observed_at DESC
    `);
    console.log(JSON.stringify({
      ruleRowsChanged: rules.affectedRows,
      locationRowsChanged: locations.affectedRows,
      visible,
    }, null, 2));
  } finally {
    await connection.end();
  }
}

main().catch((error) => {
  console.error(error?.stack || error?.message || error);
  process.exit(1);
});
