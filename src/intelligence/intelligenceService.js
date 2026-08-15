const db=require("../database.js");

const EVENT_WEIGHTS={
  guard_warning:{severity:2,reputation:-10,warning:1,bounty:0,ban:0},
  guard_bounty:{severity:3,reputation:-40,warning:0,bounty:1,ban:0},
  guard_ban_request:{severity:5,reputation:-100,warning:0,bounty:0,ban:1},
  guard_incident:{severity:1,reputation:0,warning:0,bounty:0,ban:0},
  position:{severity:0,reputation:0,warning:0,bounty:0,ban:0},
};

function cleanGamertag(value){
  return String(value||"").trim();
}

async function ensureProfile(gamertag,discordId=null){
  const gt=cleanGamertag(gamertag);
  if(!gt)return null;

  const [linked]=discordId
    ? [[{discord_id:discordId}]]
    : await db.query(
        "SELECT discord_id FROM players WHERE LOWER(xbox_gamertag)=LOWER(?) LIMIT 1",
        [gt]
      );

  await db.query(
    `INSERT INTO intelligence_profiles
     (xbox_gamertag,discord_id,first_seen_at,last_seen_at)
     VALUES (?,?,NOW(),NOW())
     ON DUPLICATE KEY UPDATE
       discord_id=COALESCE(VALUES(discord_id),discord_id),
       last_seen_at=NOW()`,
    [gt,linked[0]?.discord_id||null]
  );

  const [rows]=await db.query(
    "SELECT * FROM intelligence_profiles WHERE LOWER(xbox_gamertag)=LOWER(?) LIMIT 1",
    [gt]
  );
  return rows[0]||null;
}

async function calculateThreat(profileId){
  const [profiles]=await db.query(
    `SELECT *,GREATEST(
      warning_points*10 +
      bounty_points*40 +
      ban_points*100 +
      protected_base_violations*20 +
      illegal_build_violations*20 +
      combat_log_violations*25 -
      GREATEST(reputation_score,0)
    ,0) AS threat_score
    FROM intelligence_profiles WHERE id=? LIMIT 1`,
    [profileId]
  );
  if(!profiles.length)return null;
  const profile=profiles[0];

  const [rules]=await db.query(
    `SELECT * FROM intelligence_threat_rules
     WHERE active=1 AND min_score<=?
       AND (max_score IS NULL OR max_score>=?)
     ORDER BY threat_level DESC LIMIT 1`,
    [profile.threat_score,profile.threat_score]
  );
  const rule=rules[0]||{threat_level:0,status_value:"citizen"};

  await db.query(
    `UPDATE intelligence_profiles
     SET threat_level=?,
         current_status=CASE
           WHEN active_ban_count>0 THEN 'banned'
           WHEN current_status='blacklisted' THEN 'blacklisted'
           ELSE ?
         END
     WHERE id=?`,
    [rule.threat_level,rule.status_value,profileId]
  );
  return {...profile,threat_level:rule.threat_level,current_status:rule.status_value};
}

async function recordEvent({
  gamertag,
  eventType,
  sourceSystem="towl",
  sourceEntityType=null,
  sourceEntityId=null,
  title,
  description=null,
  mapKey=null,
  x=null,y=null,z=null,
  eventJson=null,
  occurredAt=null,
  overrides=null,
}){
  const profile=await ensureProfile(gamertag);
  if(!profile)return null;

  const weight=overrides||EVENT_WEIGHTS[eventType]||EVENT_WEIGHTS.guard_incident;

  const connection=await db.getConnection();
  try{
    await connection.beginTransaction();

    await connection.query(
      `INSERT INTO intelligence_events
       (intelligence_profile_id,event_type,source_system,source_entity_type,
        source_entity_id,severity,reputation_delta,warning_delta,bounty_delta,
        ban_delta,title,description,map_key,world_x,world_y,world_z,event_json,occurred_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,COALESCE(?,NOW()))`,
      [
        profile.id,eventType,sourceSystem,sourceEntityType,sourceEntityId,
        weight.severity||0,weight.reputation||0,weight.warning||0,
        weight.bounty||0,weight.ban||0,title,description,mapKey,x,y,z,
        eventJson?JSON.stringify(eventJson):null,occurredAt
      ]
    );

    await connection.query(
      `UPDATE intelligence_profiles SET
       reputation_score=reputation_score+?,
       warning_points=warning_points+?,
       bounty_points=bounty_points+?,
       ban_points=ban_points+?,
       protected_base_violations=protected_base_violations+
         CASE WHEN ? IN ('guard_warning','guard_bounty','guard_ban_request') THEN 1 ELSE 0 END,
       active_bounty_count=(
         SELECT COUNT(*) FROM guard_bounties b
         WHERE LOWER(b.player_gamertag)=LOWER(intelligence_profiles.xbox_gamertag)
           AND b.status='active' AND b.expires_at>NOW()
       ),
       active_ban_count=(
         SELECT COUNT(*) FROM guard_ban_requests br
         WHERE LOWER(br.player_gamertag)=LOWER(intelligence_profiles.xbox_gamertag)
           AND br.status='approved'
       ),
       last_seen_at=NOW(),
       last_map_key=COALESCE(?,last_map_key),
       last_world_x=COALESCE(?,last_world_x),
       last_world_y=COALESCE(?,last_world_y),
       last_world_z=COALESCE(?,last_world_z),
       last_event_type=?
       WHERE id=?`,
      [
        weight.reputation||0,weight.warning||0,weight.bounty||0,weight.ban||0,
        eventType,mapKey,x,y,z,eventType,profile.id
      ]
    );

    if(weight.reputation){
      const [balance]=await connection.query(
        "SELECT reputation_score FROM intelligence_profiles WHERE id=? LIMIT 1",
        [profile.id]
      );
      await connection.query(
        `INSERT INTO intelligence_reputation_history
         (intelligence_profile_id,change_amount,balance_after,reason,
          source_system,source_entity_id)
         VALUES (?,?,?,?,?,?)`,
        [
          profile.id,weight.reputation,balance[0].reputation_score,
          description||title,sourceSystem,sourceEntityId
        ]
      );
    }

    await connection.commit();
  }catch(error){
    await connection.rollback();
    throw error;
  }finally{
    connection.release();
  }

  await calculateThreat(profile.id);
  return profile.id;
}

async function recordPosition(event,mapKey){
  const profile=await ensureProfile(event.player);
  if(!profile)return;
  await db.query(
    `UPDATE intelligence_profiles
     SET last_seen_at=NOW(),last_map_key=?,last_world_x=?,last_world_y=?,
         last_world_z=?,last_event_type='position'
     WHERE id=?`,
    [mapKey,event.x,event.y,event.z??null,profile.id]
  );
}

module.exports={ensureProfile,recordEvent,recordPosition,calculateThreat};
