require("dotenv").config({ path: "/root/towl-guest/.env" });
const mysql = require("mysql2/promise");

async function columnExists(connection, table, column) {
  const [rows] = await connection.execute(
    `SELECT COLUMN_NAME FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=? AND COLUMN_NAME=? LIMIT 1`,
    [table, column]
  );
  return rows.length > 0;
}

async function primaryColumns(connection, table) {
  const [rows] = await connection.execute(
    `SELECT COLUMN_NAME FROM information_schema.KEY_COLUMN_USAGE
     WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=? AND CONSTRAINT_NAME='PRIMARY'
     ORDER BY ORDINAL_POSITION`,
    [table]
  );
  return rows.map((row) => row.COLUMN_NAME);
}

async function main() {
  const connection = await mysql.createConnection({
    host: process.env.DB_HOST || "localhost",
    port: process.env.DB_PORT,
    user: process.env.DB_USER,
    password: process.env.DB_PASS,
    database: process.env.DB_NAME || "towl",
    multipleStatements: false,
  });

  try {
    if (!(await columnExists(connection, "shop_spawns", "map_key"))) {
      await connection.execute(
        "ALTER TABLE shop_spawns ADD COLUMN map_key VARCHAR(80) NOT NULL DEFAULT 'sakhal' AFTER discord_id"
      );
    }

    if (!(await columnExists(connection, "delivery_point_setup", "map_key"))) {
      await connection.execute(
        "ALTER TABLE delivery_point_setup ADD COLUMN map_key VARCHAR(80) NOT NULL DEFAULT 'livonia' AFTER discord_id"
      );
    }

    await connection.execute(
      "UPDATE shop_spawns SET map_key='sakhal' WHERE map_key IS NULL OR map_key='' OR map_key='chernarusplus'"
    );

    const pk = await primaryColumns(connection, "shop_spawns");
    if (pk.length === 1 && pk[0] === "discord_id") {
      await connection.execute("ALTER TABLE shop_spawns DROP PRIMARY KEY, ADD PRIMARY KEY(discord_id,map_key)");
    }

    const [spawns] = await connection.execute(
      "SELECT discord_id,map_key,x,y,z,last_updated FROM shop_spawns ORDER BY last_updated DESC LIMIT 20"
    );
    const [setupCols] = await connection.execute(
      "SHOW COLUMNS FROM delivery_point_setup LIKE 'map_key'"
    );
    console.log(JSON.stringify({
      shopSpawnPrimaryKey: await primaryColumns(connection, "shop_spawns"),
      deliverySetupHasMapKey: setupCols.length > 0,
      spawns,
    }, null, 2));
  } finally {
    await connection.end();
  }
}

main().catch((error) => {
  console.error(error?.stack || error?.message || error);
  process.exit(1);
});
