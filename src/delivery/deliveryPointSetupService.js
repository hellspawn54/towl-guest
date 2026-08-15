const db = require("../database.js");

const SETUP_MINUTES = 15;

function toMysqlDate(date) {
  return date.toISOString().slice(0, 19).replace("T", " ");
}

async function activeMap() {
  const [rows] = await db.query(
    "SELECT setting_value FROM server_settings WHERE setting_key='active_map' LIMIT 1"
  ).catch(() => [[]]);
  return rows[0]?.setting_value || "chernarusplus";
}

async function beginSetup(discordId) {
  const requestedAt = new Date();
  const expiresAt = new Date(requestedAt.getTime() + SETUP_MINUTES * 60 * 1000);
  const mapKey = await activeMap();

  await db.query(
    `INSERT INTO delivery_point_setup
      (discord_id, map_key, status, requested_at, expires_at, detected_x, detected_y, detected_z, detected_at, confirmed_at)
     VALUES (?, ?, 'waiting', ?, ?, NULL, NULL, NULL, NULL, NULL)
     ON DUPLICATE KEY UPDATE
       map_key = VALUES(map_key),
       status = 'waiting',
       requested_at = VALUES(requested_at),
       expires_at = VALUES(expires_at),
       detected_x = NULL,
       detected_y = NULL,
       detected_z = NULL,
       detected_at = NULL,
       confirmed_at = NULL`,
    [discordId, mapKey, toMysqlDate(requestedAt), toMysqlDate(expiresAt)]
  );

  return { requestedAt, expiresAt, minutes: SETUP_MINUTES, mapKey };
}

async function getStatus(discordId) {
  const [rows] = await db.query(
    `SELECT discord_id, map_key, status, requested_at, expires_at,
            detected_x, detected_y, detected_z, detected_at, confirmed_at
     FROM delivery_point_setup
     WHERE discord_id = ?
     LIMIT 1`,
    [discordId]
  );

  if (!rows.length) return null;

  const setup = rows[0];
  if (
    ["waiting", "detected"].includes(setup.status) &&
    setup.expires_at &&
    new Date(setup.expires_at).getTime() <= Date.now()
  ) {
    await expireSetup(discordId);
    setup.status = "expired";
  }

  return setup;
}

async function cancelSetup(discordId) {
  const [result] = await db.query(
    `UPDATE delivery_point_setup
     SET status = 'cancelled'
     WHERE discord_id = ?
       AND status IN ('waiting', 'detected')`,
    [discordId]
  );

  return result.affectedRows > 0;
}

async function expireSetup(discordId) {
  await db.query(
    `UPDATE delivery_point_setup
     SET status = 'expired'
     WHERE discord_id = ?
       AND status IN ('waiting', 'detected')`,
    [discordId]
  );
}

async function detectFireplaceForGamertag(gamertag, x, y, z) {
  const connection = await db.getConnection();

  try {
    await connection.beginTransaction();

    const [players] = await connection.query(
      `SELECT discord_id, xbox_gamertag
       FROM players
       WHERE LOWER(xbox_gamertag) = LOWER(?)
       LIMIT 1
       FOR UPDATE`,
      [gamertag]
    );

    if (!players.length) {
      await connection.rollback();
      return { matched: false, reason: "unlinked" };
    }

    const player = players[0];

    const [setups] = await connection.query(
      `SELECT discord_id, map_key, status, expires_at
       FROM delivery_point_setup
       WHERE discord_id = ?
       LIMIT 1
       FOR UPDATE`,
      [player.discord_id]
    );

    if (!setups.length) {
      await connection.rollback();
      return { matched: false, reason: "not_waiting" };
    }

    const setup = setups[0];

    if (setup.status !== "waiting") {
      await connection.rollback();
      return { matched: false, reason: setup.status };
    }

    if (!setup.expires_at || new Date(setup.expires_at).getTime() <= Date.now()) {
      await connection.query(
        `UPDATE delivery_point_setup
         SET status = 'expired'
         WHERE discord_id = ?`,
        [player.discord_id]
      );
      await connection.commit();
      return { matched: false, reason: "expired" };
    }

    const [result] = await connection.query(
      `UPDATE delivery_point_setup
       SET status = 'detected',
           detected_x = ?,
           detected_y = ?,
           detected_z = ?,
           detected_at = CURRENT_TIMESTAMP
       WHERE discord_id = ?
         AND status = 'waiting'`,
      [x, y, z, player.discord_id]
    );

    if (result.affectedRows !== 1) {
      await connection.rollback();
      return { matched: false, reason: "race_lost" };
    }

    await connection.commit();

    return {
      matched: true,
      discordId: player.discord_id,
      gamertag: player.xbox_gamertag,
      x,
      y,
      z,
    };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

async function confirmDetectedSetup(discordId) {
  const connection = await db.getConnection();

  try {
    await connection.beginTransaction();

    const [rows] = await connection.query(
      `SELECT discord_id, map_key, status, expires_at,
              detected_x, detected_y, detected_z
       FROM delivery_point_setup
       WHERE discord_id = ?
       LIMIT 1
       FOR UPDATE`,
      [discordId]
    );

    if (!rows.length) {
      await connection.rollback();
      return { ok: false, reason: "missing" };
    }

    const setup = rows[0];

    if (setup.status !== "detected") {
      await connection.rollback();
      return { ok: false, reason: setup.status };
    }

    if (!setup.expires_at || new Date(setup.expires_at).getTime() <= Date.now()) {
      await connection.query(
        `UPDATE delivery_point_setup
         SET status = 'expired'
         WHERE discord_id = ?`,
        [discordId]
      );
      await connection.commit();
      return { ok: false, reason: "expired" };
    }

    await connection.query(
      `INSERT INTO shop_spawns (discord_id, map_key, x, y, z)
       VALUES (?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         x = VALUES(x),
         y = VALUES(y),
         z = VALUES(z),
         last_updated = CURRENT_TIMESTAMP`,
      [discordId, setup.map_key || await activeMap(), setup.detected_x, setup.detected_y, setup.detected_z]
    );

    await connection.query(
      `UPDATE delivery_point_setup
       SET status = 'confirmed',
           confirmed_at = CURRENT_TIMESTAMP
       WHERE discord_id = ?`,
      [discordId]
    );

    await connection.commit();

    return {
      ok: true,
      x: setup.detected_x,
      y: setup.detected_y,
      z: setup.detected_z,
    };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

module.exports = {
  SETUP_MINUTES,
  beginSetup,
  getStatus,
  cancelSetup,
  detectFireplaceForGamertag,
  confirmDetectedSetup,
};
