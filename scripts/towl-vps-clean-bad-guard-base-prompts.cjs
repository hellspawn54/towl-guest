require("dotenv").config({ path: "/root/towl-guest/.env" });
const mysql = require("mysql2/promise");

function distance(a, b) {
  return Math.hypot(Number(a.world_x) - Number(b.world_x), Number(a.world_y) - Number(b.world_y));
}

async function main() {
  const connection = await mysql.createConnection({
    host: process.env.DB_HOST || "localhost",
    port: process.env.DB_PORT,
    user: process.env.DB_USER,
    password: process.env.DB_PASS,
    database: process.env.DB_NAME || "towl",
  });

  try {
    const [pending] = await connection.execute(
      "SELECT * FROM guard_pending_base_setups WHERE expires_at > NOW()"
    );
    const [bases] = await connection.execute(
      "SELECT id,map_key,world_x,world_y,radius,status FROM guard_bases WHERE status='active'"
    );

    const staleIds = [];
    for (const setup of pending) {
      const base = bases.find((candidate) =>
        candidate.map_key === setup.map_key &&
        distance(candidate, setup) <= Number(candidate.radius || 0)
      );
      if (!base) continue;

      const [allowed] = await connection.execute(
        `SELECT id FROM guard_base_members
         WHERE guard_base_id=? AND LOWER(xbox_gamertag)=LOWER(?)
         LIMIT 1`,
        [base.id, setup.xbox_gamertag]
      );
      if (!allowed.length) staleIds.push(setup.id);
    }

    if (staleIds.length) {
      await connection.execute(
        `DELETE FROM guard_pending_base_setups WHERE id IN (${staleIds.map(() => "?").join(",")})`,
        staleIds
      );
    }

    console.log(JSON.stringify({ checked: pending.length, removed: staleIds.length, staleIds }, null, 2));
  } finally {
    await connection.end();
  }
}

main().catch((error) => {
  console.error(error?.stack || error?.message || error);
  process.exit(1);
});
