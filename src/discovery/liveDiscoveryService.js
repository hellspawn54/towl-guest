const db = require("../database.js");

const RANK_ORDER = {
  Bronze: 0,
  Silver: 1,
  Gold: 2,
  Platinum: 3,
  Diamond: 4,
  Legendary: 4,
};

const CACHE_MS = 60 * 1000;
const PLAYER_CHECK_MS = 8 * 1000;

let discoveryCache = {
  mapKey: null,
  loadedAt: 0,
  rows: [],
};

const lastPlayerChecks = new Map();

function distance2d(ax, ay, bx, by) {
  return Math.hypot(Number(ax) - Number(bx), Number(ay) - Number(by));
}

function rankAllowed(requiredRank, currentRank) {
  if (!requiredRank) return true;
  return (RANK_ORDER[currentRank] ?? 0) >= (RANK_ORDER[requiredRank] ?? 0);
}

function playerRewardRank(rank) {
  return rank === "Legendary" ? "Diamond" : rank;
}

function activeNow(row) {
  const now = Date.now();

  if (row.starts_at && new Date(row.starts_at).getTime() > now) {
    return false;
  }

  if (row.ends_at && new Date(row.ends_at).getTime() < now) {
    return false;
  }

  return Boolean(row.active);
}

async function getActiveMapKey(connection = db) {
  const [rows] = await connection.query(
    `SELECT setting_value
     FROM server_settings
     WHERE setting_key = 'active_map'
     LIMIT 1`
  );

  return rows.length ? rows[0].setting_value : "chernarusplus";
}

async function loadActiveDiscoveries(force = false) {
  const now = Date.now();
  const mapKey = await getActiveMapKey();

  if (
    !force &&
    discoveryCache.mapKey === mapKey &&
    now - discoveryCache.loadedAt < CACHE_MS
  ) {
    return discoveryCache.rows;
  }

  const [rows] = await db.query(
    `SELECT d.id,
            d.discovery_key,
            d.map_key,
            d.category_code,
            d.name,
            d.description,
            d.world_x,
            d.world_y,
            d.world_z,
            d.detection_radius,
            d.icon,
            d.hidden_until_found,
            d.repeatable,
            d.xp_reward,
            d.token_reward,
            d.required_rank,
            d.starts_at,
            d.ends_at,
            d.active,
            c.display_name AS category_name
     FROM discoveries d
     INNER JOIN discovery_categories c
       ON c.code = d.category_code
     WHERE d.map_key = ?
       AND d.active = 1
       AND c.active = 1`,
    [mapKey]
  );

  discoveryCache = {
    mapKey,
    loadedAt: now,
    rows: rows.filter(activeNow),
  };

  return discoveryCache.rows;
}

async function getLinkedPlayer(gamertag) {
  const [rows] = await db.query(
    `SELECT discord_id, xbox_gamertag, level, tokens
     FROM players
     WHERE xbox_gamertag = ?
     LIMIT 1`,
    [gamertag]
  );

  return rows.length ? rows[0] : null;
}

async function registerDiscovery(player, discovery, position) {
  const connection = await db.getConnection();

  try {
    await connection.beginTransaction();

    const [lockedPlayers] = await connection.query(
      `SELECT discord_id, xbox_gamertag, level, tokens
       FROM players
       WHERE discord_id = ?
       LIMIT 1
       FOR UPDATE`,
      [player.discord_id]
    );

    if (!lockedPlayers.length) {
      await connection.rollback();
      return { registered: false, reason: "player_missing" };
    }

    const lockedPlayer = lockedPlayers[0];

    if (!rankAllowed(discovery.required_rank, lockedPlayer.level)) {
      await connection.rollback();
      return { registered: false, reason: "rank_required" };
    }

    const [existing] = await connection.query(
      `SELECT id, discover_count, first_discovered_at
       FROM player_discoveries
       WHERE discord_id = ?
         AND discovery_id = ?
       LIMIT 1
       FOR UPDATE`,
      [player.discord_id, discovery.id]
    );

    const firstTime = existing.length === 0;

    if (firstTime) {
      await connection.query(
        `INSERT INTO player_discoveries
          (discord_id,
           discovery_id,
           first_discovered_at,
           last_discovered_at,
           discover_count,
           first_position_x,
           first_position_y,
           first_position_z,
           source_type,
           source_id)
         VALUES (?, ?, NOW(), NOW(), 1, ?, ?, ?, 'adm_position', ?)`,
        [
          player.discord_id,
          discovery.id,
          position.x,
          position.y,
          position.z,
          `${player.xbox_gamertag}:${Date.now()}`,
        ]
      );

      if (Number(discovery.token_reward) > 0) {
        await connection.query(
          `UPDATE players
           SET tokens = tokens + ?
           WHERE discord_id = ?`,
          [Number(discovery.token_reward), player.discord_id]
        );
      }

      await connection.query(
        `INSERT IGNORE INTO player_story_events
          (discord_id,
           event_type,
           title,
           description,
           occurred_at,
           icon,
           visibility,
           source_type,
           source_id,
           created_by_type)
         VALUES (?, 'story', ?, ?, NOW(), ?, 'private', 'discovery', ?, 'system')`,
        [
          player.discord_id,
          `Discovered ${discovery.name}`,
          discovery.description || `${discovery.category_name} discovered.`,
          discovery.icon || "📍",
          String(discovery.id),
        ]
      );
    } else {
      await connection.query(
        `UPDATE player_discoveries
         SET last_discovered_at = NOW(),
             discover_count = discover_count + 1
         WHERE id = ?`,
        [existing[0].id]
      );
    }

    const [rules] = await connection.query(
      `SELECT id,
              rule_code,
              display_name,
              description,
              target_count,
              reward_tokens,
              reward_rank,
              reward_title
       FROM discovery_collection_rules
       WHERE category_code = ?
         AND active = 1
       FOR UPDATE`,
      [discovery.category_code]
    );

    const completedRules = [];

    for (const rule of rules) {
      const [counts] = await connection.query(
        `SELECT COUNT(DISTINCT pd.discovery_id) AS unique_count
         FROM player_discoveries pd
         INNER JOIN discoveries d
           ON d.id = pd.discovery_id
         WHERE pd.discord_id = ?
           AND d.category_code = ?`,
        [player.discord_id, discovery.category_code]
      );

      const uniqueCount = Number(counts[0]?.unique_count || 0);
      const complete = uniqueCount >= Number(rule.target_count);

      await connection.query(
        `INSERT INTO player_collection_progress
          (discord_id, rule_id, unique_count, completed_at)
         VALUES (?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
           unique_count = VALUES(unique_count),
           completed_at = COALESCE(completed_at, VALUES(completed_at))`,
        [
          player.discord_id,
          rule.id,
          uniqueCount,
          complete ? new Date() : null,
        ]
      );

      const [progressRows] = await connection.query(
        `SELECT id, reward_claimed_at
         FROM player_collection_progress
         WHERE discord_id = ?
           AND rule_id = ?
         LIMIT 1
         FOR UPDATE`,
        [player.discord_id, rule.id]
      );

      const progress = progressRows[0];

      if (complete && progress && !progress.reward_claimed_at) {
        if (Number(rule.reward_tokens) > 0) {
          await connection.query(
            `UPDATE players
             SET tokens = tokens + ?
             WHERE discord_id = ?`,
            [Number(rule.reward_tokens), player.discord_id]
          );
        }

        if (
          rule.reward_rank &&
          (RANK_ORDER[rule.reward_rank] ?? 0) >
            (RANK_ORDER[lockedPlayer.level] ?? 0)
        ) {
          await connection.query(
            `UPDATE players
             SET level = ?
             WHERE discord_id = ?`,
            [playerRewardRank(rule.reward_rank), player.discord_id]
          );

          lockedPlayer.level = playerRewardRank(rule.reward_rank);
        }

        await connection.query(
          `UPDATE player_collection_progress
           SET reward_claimed_at = NOW()
           WHERE id = ?`,
          [progress.id]
        );

        await connection.query(
          `INSERT IGNORE INTO player_story_events
            (discord_id,
             event_type,
             title,
             description,
             occurred_at,
             icon,
             visibility,
             source_type,
             source_id,
             created_by_type)
           VALUES (?, 'achievement', ?, ?, NOW(), '🏆', 'private',
                   'collection_rule', ?, 'system')`,
          [
            player.discord_id,
            rule.reward_title || rule.display_name,
            rule.description || "Collection completed.",
            String(rule.id),
          ]
        );

        completedRules.push({
          ruleCode: rule.rule_code,
          displayName: rule.display_name,
          uniqueCount,
          targetCount: Number(rule.target_count),
          rewardRank: rule.reward_rank,
          rewardTitle: rule.reward_title,
          rewardTokens: Number(rule.reward_tokens || 0),
        });
      }
    }

    await connection.query(
      `INSERT INTO operations_audit_log
        (actor_type,
         actor_discord_id,
         action,
         entity_type,
         entity_id,
         target_discord_id,
         details_json)
       VALUES ('player', ?, ?, 'discovery', ?, ?, ?)`,
      [
        player.discord_id,
        firstTime ? "discovery_found" : "discovery_revisited",
        String(discovery.id),
        player.discord_id,
        JSON.stringify({
          discoveryKey: discovery.discovery_key,
          name: discovery.name,
          category: discovery.category_code,
          firstTime,
          position,
          completedRules,
        }),
      ]
    );

    await connection.commit();

    return {
      registered: true,
      firstTime,
      discovery,
      completedRules,
    };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

async function sendDiscoveryDm(client, player, result) {
  if (!result.firstTime) {
    return;
  }

  const user = await client.users.fetch(player.discord_id).catch(() => null);

  if (!user) {
    return;
  }

  const discovery = result.discovery;

  const rewardLines = [];

  if (Number(discovery.xp_reward) > 0) {
    rewardLines.push(`+${Number(discovery.xp_reward)} XP`);
  }

  if (Number(discovery.token_reward) > 0) {
    rewardLines.push(`+${Number(discovery.token_reward)} Tokens`);
  }

  let content =
    `🦉 **NEW DISCOVERY**\n\n` +
    `${discovery.icon || "📍"} **${discovery.name}**\n` +
    `${discovery.description || discovery.category_name || "Location discovered."}`;

  if (rewardLines.length) {
    content += `\n\n**Reward**\n${rewardLines.join("\n")}`;
  }

  for (const rule of result.completedRules) {
    content +=
      `\n\n🏆 **COLLECTION COMPLETE**\n` +
      `**${rule.displayName}**\n` +
      `${rule.uniqueCount} / ${rule.targetCount} unique discoveries`;

    if (rule.rewardRank) {
      content += `\nNew Rank: **${rule.rewardRank}**`;
    }

    if (rule.rewardTitle) {
      content += `\nTitle: **${rule.rewardTitle}**`;
    }

    if (rule.rewardTokens > 0) {
      content += `\n+${rule.rewardTokens} Tokens`;
    }
  }

  await user.send(content).catch(() => {});
}

async function checkPlayerPosition(gamertag, x, y, z, client) {
  const now = Date.now();
  const lastCheck = lastPlayerChecks.get(gamertag) || 0;

  if (now - lastCheck < PLAYER_CHECK_MS) {
    return [];
  }

  lastPlayerChecks.set(gamertag, now);

  const player = await getLinkedPlayer(gamertag);

  if (!player) {
    return [];
  }

  const discoveries = await loadActiveDiscoveries();
  const nearby = discoveries.filter((discovery) => {
    if (!rankAllowed(discovery.required_rank, player.level)) {
      return false;
    }

    return (
      distance2d(x, y, discovery.world_x, discovery.world_y) <=
      Number(discovery.detection_radius)
    );
  });

  const results = [];

  for (const discovery of nearby) {
    const result = await registerDiscovery(
      player,
      discovery,
      { x, y, z }
    );

    if (result.registered) {
      results.push(result);
      await sendDiscoveryDm(client, player, result);
    }
  }

  return results;
}

function clearDiscoveryCache() {
  discoveryCache = {
    mapKey: null,
    loadedAt: 0,
    rows: [],
  };
}

module.exports = {
  checkPlayerPosition,
  loadActiveDiscoveries,
  clearDiscoveryCache,
  registerDiscovery,
  distance2d,
};
