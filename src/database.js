const mysql = require("mysql2/promise");
const dotenv = require("dotenv");
const { QUESTS } = require("./quests/quests.js");

dotenv.config();

if (process.env.DB_DEBUG === "true") {
    console.log({
        host: process.env.DB_HOST,
        user: process.env.DB_USER,
        pass: process.env.DB_PASS ? "SET" : "MISSING",
        database: process.env.DB_NAME
    });
}
const db = mysql.createPool({
  host: process.env.DB_HOST,
  port: process.env.DB_PORT,
  user: process.env.DB_USER,
  password: process.env.DB_PASS,
  database: process.env.DB_NAME,
  charset: "utf8mb4"
});

async function ensureColumn(table, column, definition) {
  const [rows] = await db.query(
    `SELECT COLUMN_NAME
     FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME = ?
       AND COLUMN_NAME = ?
     LIMIT 1`,
    [table, column]
  );

  if (!rows.length) {
    await db.query(`ALTER TABLE \`${table}\` ADD COLUMN \`${column}\` ${definition}`);
  }
}

async function seedQuests() {
  for (const quest of QUESTS) {
    await db.query(
      `INSERT IGNORE INTO quests
        (code, name, description, required_level, reward_tokens, reward_role)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        quest.code,
        quest.name,
        quest.description || null,
        quest.required_level || "Bronze",
        quest.reward_tokens || 0,
        quest.reward_role || null,
      ]
    );
  }
}

async function init() {
  try {
    await db.getConnection();
    console.log("[DB] Connected to MySQL");

    await db.query(`
      CREATE TABLE IF NOT EXISTS players (
        id INT AUTO_INCREMENT PRIMARY KEY,
        discord_id VARCHAR(50) NOT NULL UNIQUE,
        xbox_gamertag VARCHAR(50),
        level VARCHAR(20) DEFAULT 'Bronze',
        xp INT DEFAULT 0,
        tokens INT DEFAULT 0
      );
    `);

    await ensureColumn("players", "xp", "INT DEFAULT 0");
    await ensureColumn("players", "kills", "INT DEFAULT 0");
    await ensureColumn("players", "deaths", "INT DEFAULT 0");
    await ensureColumn("players", "headshots", "INT DEFAULT 0");
    await ensureColumn("players", "damage_dealt", "FLOAT DEFAULT 0");
    await ensureColumn("players", "damage_taken", "FLOAT DEFAULT 0");
    await ensureColumn("players", "wolves_killed", "INT DEFAULT 0");
    await ensureColumn("players", "bears_killed", "INT DEFAULT 0");
    await ensureColumn("players", "infected_killed", "INT DEFAULT 0");
    await ensureColumn("players", "fireplaces", "INT DEFAULT 0");
    await ensureColumn("players", "placements", "INT DEFAULT 0");
    await ensureColumn("players", "structures_built", "INT DEFAULT 0");
    await ensureColumn("players", "structures_dismantled", "INT DEFAULT 0");
    await ensureColumn("players", "distance_travelled", "FLOAT DEFAULT 0");
    await ensureColumn("players", "time_played_seconds", "INT DEFAULT 0");
    await ensureColumn("players", "last_connected_at", "DATETIME NULL");
    await ensureColumn("players", "created_at", "DATETIME DEFAULT CURRENT_TIMESTAMP");
    await db.query("ALTER TABLE players MODIFY COLUMN level VARCHAR(20) DEFAULT 'Bronze'");

    await db.query(`
      CREATE TABLE IF NOT EXISTS quests (
        id INT AUTO_INCREMENT PRIMARY KEY,
        code VARCHAR(50) NOT NULL UNIQUE,
        name VARCHAR(100) NOT NULL,
        description TEXT,
        required_level VARCHAR(20) DEFAULT 'Bronze',
        reward_tokens INT DEFAULT 0,
        reward_role VARCHAR(50) NULL
      );
    `);

    await db.query(`
      CREATE TABLE IF NOT EXISTS quest_progress (
        id INT AUTO_INCREMENT PRIMARY KEY,
        player_id INT NOT NULL,
        quest_id INT NOT NULL,
        status ENUM('not_started','in_progress','completed') DEFAULT 'not_started',
        progress INT DEFAULT 0,
        target INT DEFAULT 1,
        UNIQUE KEY unique_player_quest (player_id, quest_id),
        FOREIGN KEY (player_id) REFERENCES players(id) ON DELETE CASCADE,
        FOREIGN KEY (quest_id) REFERENCES quests(id) ON DELETE CASCADE
      );
    `);
    await seedQuests();

    await db.query(`
      CREATE TABLE IF NOT EXISTS shop_spawns (
        discord_id VARCHAR(50) PRIMARY KEY,
        map_key VARCHAR(80) NOT NULL DEFAULT 'chernarusplus',
        x FLOAT NOT NULL,
        y FLOAT NOT NULL,
        z FLOAT NOT NULL,
        last_updated TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
      );
    `);
    await ensureColumn("shop_spawns", "map_key", "VARCHAR(80) NOT NULL DEFAULT 'chernarusplus'");

    await db.query(`
      CREATE TABLE IF NOT EXISTS shop_items (
        id INT AUTO_INCREMENT PRIMARY KEY,
        name VARCHAR(100) NOT NULL,
        description TEXT,
        tier VARCHAR(20) NOT NULL,
        cost INT NOT NULL DEFAULT 0
      );
    `);
    await ensureColumn("shop_items", "required_level", "VARCHAR(20) NOT NULL DEFAULT 'Bronze'");
    await ensureColumn("shop_items", "item_type", "VARCHAR(30) NOT NULL DEFAULT 'delivery'");
    await ensureColumn("shop_items", "structure_template_id", "INT NULL");
    await ensureColumn("shop_items", "placement_type", "VARCHAR(30) NULL");
    await ensureColumn("shop_items", "object_count", "INT NOT NULL DEFAULT 0");

    await db.query(`
      CREATE TABLE IF NOT EXISTS pending_shop_items (
        id INT AUTO_INCREMENT PRIMARY KEY,
        discord_id VARCHAR(50) NOT NULL,
        item_name VARCHAR(100) NOT NULL,
        quantity INT NOT NULL DEFAULT 1,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);

    await db.query(`
      CREATE TABLE IF NOT EXISTS base_structure_templates (
        id INT AUTO_INCREMENT PRIMARY KEY,
        template_key VARCHAR(80) NOT NULL UNIQUE,
        display_name VARCHAR(120) NOT NULL,
        description TEXT,
        required_level VARCHAR(20) NOT NULL DEFAULT 'Bronze',
        price INT NOT NULL DEFAULT 0,
        template_file VARCHAR(255) NOT NULL,
        placement_type VARCHAR(30) NOT NULL DEFAULT 'three_anchor',
        object_count INT NOT NULL DEFAULT 0,
        active TINYINT(1) NOT NULL DEFAULT 1,
        imported_at TIMESTAMP NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);

    await db.query(`
      CREATE TABLE IF NOT EXISTS base_structure_purchases (
        id INT AUTO_INCREMENT PRIMARY KEY,
        purchase_key VARCHAR(80) NOT NULL UNIQUE,
        discord_id VARCHAR(50) NOT NULL,
        xbox_gamertag VARCHAR(50) NOT NULL,
        guard_base_id INT NOT NULL,
        template_id INT NOT NULL,
        shop_item_id INT NULL,
        price_paid INT NOT NULL DEFAULT 0,
        status VARCHAR(30) NOT NULL DEFAULT 'pending_placement',
        placement_stage VARCHAR(30) NOT NULL DEFAULT 'awaiting_centre',
        centre_x DOUBLE NULL,
        centre_y DOUBLE NULL,
        centre_z DOUBLE NULL,
        back_x DOUBLE NULL,
        back_y DOUBLE NULL,
        back_z DOUBLE NULL,
        front_x DOUBLE NULL,
        front_y DOUBLE NULL,
        front_z DOUBLE NULL,
        right_x DOUBLE NULL,
        right_y DOUBLE NULL,
        right_z DOUBLE NULL,
        error_message TEXT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
      );
    `);
    await ensureColumn("base_structure_purchases", "placement_notice_sent_at", "TIMESTAMP NULL");
    await ensureColumn("base_structure_purchases", "back_x", "DOUBLE NULL");
    await ensureColumn("base_structure_purchases", "back_y", "DOUBLE NULL");
    await ensureColumn("base_structure_purchases", "back_z", "DOUBLE NULL");

    await db.query(`
      CREATE TABLE IF NOT EXISTS base_structure_installations (
        id INT AUTO_INCREMENT PRIMARY KEY,
        installation_key VARCHAR(80) NOT NULL UNIQUE,
        purchase_id INT NOT NULL,
        guard_base_id INT NOT NULL,
        template_id INT NOT NULL,
        purchased_by_discord_id VARCHAR(50) NOT NULL,
        purchased_by_gamertag VARCHAR(50) NOT NULL,
        base_owner_gamertag VARCHAR(50) NOT NULL,
        map_key VARCHAR(80) NOT NULL,
        json_path VARCHAR(255) NOT NULL,
        object_count INT NOT NULL DEFAULT 0,
        centre_x DOUBLE NULL,
        centre_y DOUBLE NULL,
        centre_z DOUBLE NULL,
        status VARCHAR(30) NOT NULL DEFAULT 'pending_restart',
        error_message TEXT NULL,
        installed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);

    await db.query(`
      CREATE TABLE IF NOT EXISTS base_structure_deploy_log (
        id INT AUTO_INCREMENT PRIMARY KEY,
        installation_id INT NULL,
        guard_base_id INT NULL,
        action VARCHAR(50) NOT NULL,
        remote_path VARCHAR(255) NULL,
        status VARCHAR(30) NOT NULL,
        message TEXT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);

    await db.query(`
      CREATE TABLE IF NOT EXISTS discord_live_tracking_messages (
        tracking_key VARCHAR(120) PRIMARY KEY,
        player_gamertag VARCHAR(80) NOT NULL,
        channel_id VARCHAR(50) NOT NULL,
        message_id VARCHAR(50) NOT NULL,
        last_content TEXT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
      );
    `);
    console.log("[DB] Tables ready");
  } catch (err) {
    // console.log("[DB] Init failed");
    console.error(err);
  }
}

init();

module.exports = db;

