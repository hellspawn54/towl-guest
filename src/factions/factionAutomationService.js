const db = require("../database.js");
const { addXP } = require("../quests/levelEngine.js");

async function memberFaction(gamertag) {
  const [rows] = await db.query(`
    SELECT f.id,f.name,f.reputation_score,fm.discord_id
    FROM faction_members fm
    JOIN players p ON p.discord_id=fm.discord_id
    JOIN factions f ON f.id=fm.faction_id
    WHERE LOWER(p.xbox_gamertag)=LOWER(?)
      AND fm.status='active'
      AND f.status<>'disbanded'
    ORDER BY FIELD(fm.role,'leader','officer','member','ally','recruit')
    LIMIT 1
  `, [gamertag]);
  return rows[0] || null;
}

async function activeWar(a, b) {
  if (!a || !b || Number(a.id) === Number(b.id)) return null;
  const [rows] = await db.query(`
    SELECT *
    FROM faction_wars
    WHERE status IN ('declared','active')
      AND (ends_at IS NULL OR ends_at>NOW())
      AND (
        (attacker_faction_id=? AND defender_faction_id=?)
        OR (attacker_faction_id=? AND defender_faction_id=?)
      )
    ORDER BY FIELD(status,'active','declared'),updated_at DESC
    LIMIT 1
  `, [a.id,b.id,b.id,a.id]);
  return rows[0] || null;
}

async function addFactionReputation(connection, factionId, delta, reason, sourceType, sourceId = null) {
  await connection.execute(`
    INSERT INTO faction_reputation_events(faction_id,delta,reason,source_type,source_id)
    VALUES (?,?,?,?,?)
  `, [factionId,delta,reason,sourceType,sourceId]);
  await connection.execute(`
    UPDATE factions
    SET reputation_score=GREATEST(-1000,LEAST(1000,reputation_score+?))
    WHERE id=?
  `, [delta,factionId]);
}

async function handleKill({ killer, victim, weapon, position = null, client = null }) {
  if (!killer || !victim || killer === victim) return null;
  const killerFaction = await memberFaction(killer);
  const victimFaction = await memberFaction(victim);
  const war = await activeWar(killerFaction, victimFaction);
  if (!killerFaction || !victimFaction || !war) return null;

  const connection = await db.getConnection();
  try {
    await connection.beginTransaction();
    const reason = `${killer} killed ${victim} during faction war ${killerFaction.name} vs ${victimFaction.name}`;
    await addFactionReputation(connection, killerFaction.id, 15, reason, "war_kill", war.id);
    await addFactionReputation(connection, victimFaction.id, -5, `War loss: ${victim} was killed by ${killer}`, "war_death", war.id);
    await connection.execute(`
      UPDATE faction_wars
      SET status=IF(status='declared','active',status),updated_at=NOW()
      WHERE id=?
    `, [war.id]);
    if (position?.x != null && position?.y != null) {
      await connection.execute(`
        UPDATE faction_territory_claims
        SET status='contested',updated_at=NOW()
        WHERE status='active'
          AND map_key=?
          AND SQRT(POW(world_x-?,2)+POW(world_y-?,2))<=radius_meters
        LIMIT 3
      `, [position.mapKey || "chernarusplus", position.x, position.y]);
    }
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }

  if (killerFaction.discord_id) {
    await addXP(killerFaction.discord_id, 25, client, "Faction War Kill").catch(() => {});
    await db.query("UPDATE players SET tokens=tokens+? WHERE discord_id=?", [50, killerFaction.discord_id]).catch(() => {});
  }

  return {
    war,
    killerFaction,
    victimFaction,
    message: `Faction war reward: ${killerFaction.name} +15 rep, ${victimFaction.name} -5 rep, ${killer} +50 tokens.`,
  };
}

module.exports = { handleKill };
