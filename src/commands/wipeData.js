const PLAYER_TABLES_BY_DISCORD = [
  "delivery_claims",
  "delivery_point_setup",
  "faction_invites",
  "faction_members",
  "pending_shop_items",
  "player_achievements",
  "player_admin_notes",
  "player_collection_progress",
  "player_discoveries",
  "player_story_events",
  "player_world_entity_visits",
  "quartermaster_requests",
  "shop_spawns",
  "survivor_cache_items",
];

const PLAYER_TABLES_BY_PLAYER_ID = [
  "quest_progress",
  "travel_progress",
];

const GLOBAL_WIPE_TABLES = [
  "delivery_batch_items",
  "delivery_claims",
  "delivery_batches",
  "delivery_point_setup",
  "delivery_queue",
  "pending_shop_items",
  "shop_spawns",
  "survivor_loadout_items",
  "survivor_loadouts",
  "survivor_cache_items",
  "quartermaster_requests",
  "quest_progress",
  "travel_progress",
  "player_achievements",
  "player_admin_notes",
  "player_collection_progress",
  "player_discoveries",
  "player_story_events",
  "player_world_entity_visits",
  "faction_invites",
  "faction_members",
  "faction_reputation_events",
  "guard_bounty_locations",
  "guard_nitrado_ban_sync",
  "guard_ban_requests",
  "guard_bounties",
  "guard_protection_periods",
  "guard_pending_base_setups",
  "guard_incidents",
  "guard_base_members",
  "guard_bases",
  "chronicle_legends",
  "intelligence_associations",
  "intelligence_behavior_profiles",
  "intelligence_detected_group_members",
  "intelligence_detected_groups",
  "intelligence_events",
  "intelligence_flags",
  "intelligence_heatmap_events",
  "intelligence_manual_reputation",
  "intelligence_notes",
  "intelligence_presence_samples",
  "intelligence_reputation_history",
  "intelligence_review_queue",
  "intelligence_threat_snapshots",
  "intelligence_warnings",
  "intelligence_automation_reports",
  "intelligence_core_events",
  "intelligence_core_processing_errors",
  "intelligence_profiles",
  "players",
];

async function tableExists(connection, table) {
  const [rows] = await connection.query("SHOW TABLES LIKE ?", [table]);
  return rows.length > 0;
}

async function safeDelete(connection, table, where = "", params = []) {
  if (!await tableExists(connection, table)) return 0;
  const [result] = await connection.query(`DELETE FROM ${table}${where ? ` WHERE ${where}` : ""}`, params);
  return Number(result.affectedRows || 0);
}

async function wipeAllPlayerData(db) {
  const connection = await db.getConnection();
  const counts = {};
  try {
    await connection.beginTransaction();
    for (const table of GLOBAL_WIPE_TABLES) {
      counts[table] = await safeDelete(connection, table);
    }
    await connection.commit();
    return counts;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

async function wipePlayerData(db, discordId) {
  const connection = await db.getConnection();
  const counts = {};
  try {
    await connection.beginTransaction();
    const [players] = await connection.query(
      "SELECT id,xbox_gamertag FROM players WHERE discord_id=? LIMIT 1 FOR UPDATE",
      [discordId]
    );
    if (!players.length) {
      await connection.rollback();
      return { notFound: true, counts: {} };
    }

    const player = players[0];
    const [profiles] = await connection.query(
      `SELECT id FROM intelligence_profiles
       WHERE discord_id=? OR LOWER(xbox_gamertag)=LOWER(?)`,
      [discordId, player.xbox_gamertag || ""]
    ).catch(() => [[]]);
    const profileIds = profiles.map(row => row.id);

    counts.delivery_batch_items = await safeDelete(
      connection,
      "delivery_batch_items",
      "discord_id=? OR delivery_queue_id IN (SELECT id FROM delivery_queue WHERE discord_id=?)",
      [discordId, discordId]
    );
    counts.delivery_queue = await safeDelete(connection, "delivery_queue", "discord_id=?", [discordId]);

    counts.survivor_loadout_items = await safeDelete(
      connection,
      "survivor_loadout_items",
      "loadout_id IN (SELECT id FROM survivor_loadouts WHERE discord_id=?)",
      [discordId]
    );
    counts.survivor_loadouts = await safeDelete(connection, "survivor_loadouts", "discord_id=?", [discordId]);

    for (const table of PLAYER_TABLES_BY_DISCORD) {
      counts[table] = await safeDelete(connection, table, "discord_id=?", [discordId]);
    }
    for (const table of PLAYER_TABLES_BY_PLAYER_ID) {
      counts[table] = await safeDelete(connection, table, "player_id=?", [player.id]);
    }

    counts.guard_bounty_locations = await safeDelete(
      connection,
      "guard_bounty_locations",
      "LOWER(player_gamertag)=LOWER(?) OR guard_bounty_id IN (SELECT id FROM guard_bounties WHERE LOWER(player_gamertag)=LOWER(?))",
      [player.xbox_gamertag, player.xbox_gamertag]
    );
    counts.guard_nitrado_ban_sync = await safeDelete(
      connection,
      "guard_nitrado_ban_sync",
      "LOWER(player_gamertag)=LOWER(?) OR guard_ban_request_id IN (SELECT id FROM guard_ban_requests WHERE LOWER(player_gamertag)=LOWER(?))",
      [player.xbox_gamertag, player.xbox_gamertag]
    );
    counts.guard_ban_requests = await safeDelete(connection, "guard_ban_requests", "LOWER(player_gamertag)=LOWER(?)", [player.xbox_gamertag]);
    counts.guard_bounties = await safeDelete(connection, "guard_bounties", "LOWER(player_gamertag)=LOWER(?)", [player.xbox_gamertag]);

    if (profileIds.length) {
      const placeholders = profileIds.map(() => "?").join(",");
      const intelligenceChildTables = [
        "chronicle_legends",
        "intelligence_associations",
        "intelligence_behavior_profiles",
        "intelligence_detected_group_members",
        "intelligence_events",
        "intelligence_flags",
        "intelligence_manual_reputation",
        "intelligence_notes",
        "intelligence_presence_samples",
        "intelligence_reputation_history",
        "intelligence_review_queue",
        "intelligence_threat_snapshots",
        "intelligence_warnings",
      ];
      for (const table of intelligenceChildTables) {
        const column = table === "intelligence_associations"
          ? `(profile_a_id IN (${placeholders}) OR profile_b_id IN (${placeholders}))`
          : `intelligence_profile_id IN (${placeholders})`;
        const params = table === "intelligence_associations" ? [...profileIds, ...profileIds] : profileIds;
        counts[table] = await safeDelete(connection, table, column, params);
      }
      counts.intelligence_profiles = await safeDelete(connection, "intelligence_profiles", `id IN (${placeholders})`, profileIds);
    }

    counts.players = await safeDelete(connection, "players", "discord_id=?", [discordId]);
    await connection.commit();
    return { player, counts };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

module.exports = { wipeAllPlayerData, wipePlayerData };
