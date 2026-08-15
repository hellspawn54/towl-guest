const crypto=require("node:crypto");
const db=require("../database.js");

const BEHAVIOR_RULES={
  explorer:{types:["discovery_first","quest_complete"],weight:8},
  builder:{types:["build","placed","placement","fireplace","flag"],weight:5},
  trader:{types:["purchase","delivery","shop_buy"],weight:6},
  raider:{types:["destroy","base_violation","guard_incident"],weight:10},
  bandit:{types:["kill","hit","bounty","ban_request"],weight:12},
  friendly:{types:["helpful_action","community_event_complete","bounty_served"],weight:10},
  medic:{types:["heal","revive","medical_help"],weight:12},
  defender:{types:["base_defense","guard_defense"],weight:10},
  event_hunter:{types:["community_event_complete","quest_complete"],weight:7}
};

async function settings(){
  const [rows]=await db.query(
    "SELECT setting_key,setting_value FROM intelligence_automation_settings"
  );
  return Object.fromEntries(rows.map(row=>[row.setting_key,row.setting_value]));
}

function confidence(score){
  if(score>=80)return "very_high";
  if(score>=55)return "high";
  if(score>=25)return "medium";
  return "low";
}

async function updateBehaviors(profileId,eventType,occurredAt){
  for(const [behaviorKey,rule] of Object.entries(BEHAVIOR_RULES)){
    if(!rule.types.includes(eventType))continue;

    await db.query(
      `INSERT INTO intelligence_behavior_profiles
       (intelligence_profile_id,behavior_key,behavior_score,confidence_label,
        evidence_count,last_evidence_at)
       VALUES (?,?,?,?,1,?)
       ON DUPLICATE KEY UPDATE
         behavior_score=LEAST(behavior_score+VALUES(behavior_score),100),
         confidence_label=CASE
           WHEN LEAST(behavior_score+VALUES(behavior_score),100)>=80 THEN 'very_high'
           WHEN LEAST(behavior_score+VALUES(behavior_score),100)>=55 THEN 'high'
           WHEN LEAST(behavior_score+VALUES(behavior_score),100)>=25 THEN 'medium'
           ELSE 'low'
         END,
         evidence_count=evidence_count+1,
         last_evidence_at=VALUES(last_evidence_at)`,
      [profileId,behaviorKey,rule.weight,confidence(rule.weight),occurredAt]
    );
  }
}

async function calculateThreat(profileId){
  const [rows]=await db.query(
    `SELECT p.*,
      COALESCE(SUM(CASE WHEN b.behavior_key='raider' THEN b.behavior_score ELSE 0 END),0) raider_score,
      COALESCE(SUM(CASE WHEN b.behavior_key='bandit' THEN b.behavior_score ELSE 0 END),0) bandit_score,
      COALESCE(SUM(CASE WHEN b.behavior_key='friendly' THEN b.behavior_score ELSE 0 END),0) friendly_score
     FROM intelligence_profiles p
     LEFT JOIN intelligence_behavior_profiles b ON b.intelligence_profile_id=p.id
     WHERE p.id=?
     GROUP BY p.id`,
    [profileId]
  );

  const profile=rows[0];
  if(!profile)return null;

  const score=Math.max(
    0,
    Number(profile.warning_points||0)*10+
    Number(profile.bounty_points||0)*35+
    Number(profile.ban_points||0)*100+
    Number(profile.protected_base_violations||0)*20+
    Number(profile.illegal_build_violations||0)*15+
    Number(profile.combat_log_violations||0)*20+
    Number(profile.raider_score||0)+
    Number(profile.bandit_score||0)-
    Math.floor(Number(profile.friendly_score||0)/2)-
    Math.max(0,Number(profile.reputation_score||0))
  );

  const config=await settings();
  const high=Number(config.high_threat_threshold||100);
  const extreme=Number(config.extreme_threat_threshold||220);
  const label=score>=extreme?"extreme":score>=high?"high":score>=40?"medium":"low";

  await db.query(
    `INSERT INTO intelligence_threat_snapshots
     (intelligence_profile_id,threat_score,threat_label,reasons_json)
     VALUES (?,?,?,?)`,
    [
      profileId,score,label,
      JSON.stringify({
        warnings:profile.warning_points||0,
        bounties:profile.bounty_points||0,
        bans:profile.ban_points||0,
        raiderScore:profile.raider_score||0,
        banditScore:profile.bandit_score||0,
        friendlyScore:profile.friendly_score||0,
        reputation:profile.reputation_score||0
      })
    ]
  );

  await db.query(
    `UPDATE intelligence_profiles
     SET threat_level=?,
         current_status=CASE
           WHEN ?='extreme' THEN 'most_wanted'
           WHEN ?='high' AND current_status='citizen' THEN 'watch'
           ELSE current_status
         END
     WHERE id=?`,
    [label==="extreme"?5:label==="high"?4:label==="medium"?2:1,label,label,profileId]
  );

  return {score,label};
}

async function detectGroups(){
  const config=await settings();
  const minimum=Number(config.group_detection_min_confidence||55);

  const [links]=await db.query(
    `SELECT a.*,pa.xbox_gamertag a_name,pb.xbox_gamertag b_name
     FROM intelligence_associations a
     JOIN intelligence_profiles pa ON pa.id=a.profile_a_id
     JOIN intelligence_profiles pb ON pb.id=a.profile_b_id
     WHERE a.confidence_score>=?
     ORDER BY a.confidence_score DESC`,
    [minimum]
  );

  const adjacency=new Map();
  for(const link of links){
    const a=String(link.profile_a_id),b=String(link.profile_b_id);
    if(!adjacency.has(a))adjacency.set(a,new Set());
    if(!adjacency.has(b))adjacency.set(b,new Set());
    adjacency.get(a).add(b);
    adjacency.get(b).add(a);
  }

  const visited=new Set();
  const groups=[];

  for(const start of adjacency.keys()){
    if(visited.has(start))continue;
    const queue=[start],members=[];
    visited.add(start);

    while(queue.length){
      const current=queue.shift();
      members.push(current);
      for(const next of adjacency.get(current)||[]){
        if(!visited.has(next)){
          visited.add(next);
          queue.push(next);
        }
      }
    }

    if(members.length>=Number(config.group_detection_min_members||2)){
      groups.push(members.sort((a,b)=>Number(a)-Number(b)));
    }
  }

  for(const members of groups){
    const key=crypto.createHash("sha256").update(members.join(",")).digest("hex");
    const [memberRows]=await db.query(
      `SELECT id,xbox_gamertag FROM intelligence_profiles
       WHERE id IN (${members.map(()=>"?").join(",")})
       ORDER BY xbox_gamertag`,
      members
    );

    const name=memberRows.slice(0,3).map(row=>row.xbox_gamertag).join(" · ");
    const confidenceScore=Math.min(
      100,
      Math.round(
        links
          .filter(link=>members.includes(String(link.profile_a_id))&&members.includes(String(link.profile_b_id)))
          .reduce((sum,link)=>sum+Number(link.confidence_score),0)/
        Math.max(1,members.length-1)
      )
    );

    await db.query(
      `INSERT INTO intelligence_detected_groups
       (group_key,display_name,confidence_score,confidence_label,
        member_count,activity_score,last_activity_at,metadata_json)
       VALUES (?,?,?,?,?,?,NOW(),?)
       ON DUPLICATE KEY UPDATE
         display_name=VALUES(display_name),
         confidence_score=VALUES(confidence_score),
         confidence_label=VALUES(confidence_label),
         member_count=VALUES(member_count),
         activity_score=VALUES(activity_score),
         last_activity_at=NOW(),
         metadata_json=VALUES(metadata_json),
         active=1`,
      [
        key,name||"Detected survivor group",confidenceScore,confidence(confidenceScore),
        members.length,confidenceScore,JSON.stringify({members})
      ]
    );

    const [groupRows]=await db.query(
      "SELECT id FROM intelligence_detected_groups WHERE group_key=? LIMIT 1",[key]
    );
    const groupId=groupRows[0].id;

    for(const member of memberRows){
      await db.query(
        `INSERT INTO intelligence_detected_group_members
         (detected_group_id,intelligence_profile_id,membership_score,
          first_seen_at,last_seen_at)
         VALUES (?,?,?,NOW(),NOW())
         ON DUPLICATE KEY UPDATE
           membership_score=VALUES(membership_score),
           last_seen_at=NOW()`,
        [groupId,member.id,confidenceScore]
      );
    }
  }
}

async function generateOperationsReport(){
  const [online]=await db.query(
    `SELECT COUNT(DISTINCT player_gamertag) count
     FROM intelligence_core_events
     WHERE event_type='position' AND occurred_at>DATE_SUB(NOW(),INTERVAL 10 MINUTE)`
  );

  const [threats]=await db.query(
    `SELECT COUNT(*) count FROM (
       SELECT intelligence_profile_id,MAX(calculated_at) latest
       FROM intelligence_threat_snapshots
       GROUP BY intelligence_profile_id
     ) latest
     JOIN intelligence_threat_snapshots s
       ON s.intelligence_profile_id=latest.intelligence_profile_id
      AND s.calculated_at=latest.latest
     WHERE s.threat_label IN ('high','extreme')`
  );

  const [hotspot]=await db.query(
    `SELECT map_key,cell_x*500 x,cell_y*500 y,SUM(weight_value) score
     FROM (
       SELECT map_key,FLOOR(world_x/500) cell_x,FLOOR(world_y/500) cell_y,
              weight_value
       FROM intelligence_heatmap_events
       WHERE occurred_at>DATE_SUB(NOW(),INTERVAL 24 HOUR)
     ) heatmap_cells
     GROUP BY map_key,cell_x,cell_y
     ORDER BY score DESC LIMIT 1`
  );

  const [groups]=await db.query(
    "SELECT COUNT(*) count FROM intelligence_detected_groups WHERE active=1"
  );

  const summary=[
    `Players recently observed: ${online[0]?.count||0}.`,
    `High-risk players: ${threats[0]?.count||0}.`,
    `Detected survivor groups: ${groups[0]?.count||0}.`,
    hotspot[0]
      ? `Most active area: ${hotspot[0].map_key} around X ${hotspot[0].x}, Y ${hotspot[0].y}.`
      : "No active hotspot has been identified yet."
  ].join(" ");

  await db.query(
    `INSERT INTO intelligence_automation_reports
     (report_type,report_key,title,summary_text,details_json,generated_at,expires_at)
     VALUES ('operations_summary','current','Current Operations Report',?,?,NOW(),
             DATE_ADD(NOW(),INTERVAL 20 MINUTE))`,
    [
      summary,
      JSON.stringify({
        observedPlayers:online[0]?.count||0,
        highRiskPlayers:threats[0]?.count||0,
        detectedGroups:groups[0]?.count||0,
        hotspot:hotspot[0]||null
      })
    ]
  );

  return summary;
}

async function handleCoreEvent(event){
  if(!event?.player)return;
  const [profiles]=await db.query(
    "SELECT id FROM intelligence_profiles WHERE LOWER(xbox_gamertag)=LOWER(?) LIMIT 1",
    [event.player]
  );
  if(!profiles.length)return;

  const profileId=profiles[0].id;
  await updateBehaviors(profileId,event.type,event.occurredAt||new Date());
  await calculateThreat(profileId);
  await updateFactionReputation(event);
}

async function factionForGamertag(gamertag){
  if(!gamertag)return null;
  const [rows]=await db.query(
    `SELECT f.id,f.name,f.reputation_score
     FROM players p
     JOIN faction_members fm ON fm.discord_id=p.discord_id AND fm.status='active'
     JOIN factions f ON f.id=fm.faction_id AND f.status<>'disbanded'
     WHERE LOWER(p.xbox_gamertag)=LOWER(?)
     ORDER BY FIELD(fm.role,'leader','officer','member','ally','recruit'),fm.joined_at DESC
     LIMIT 1`,
    [gamertag]
  );
  return rows[0]||null;
}

async function activeWarBetween(a,b){
  if(!a||!b||Number(a.id)===Number(b.id))return null;
  const [rows]=await db.query(
    `SELECT id,status
     FROM faction_wars
     WHERE status IN ('declared','active')
       AND (starts_at IS NULL OR starts_at<=NOW())
       AND (ends_at IS NULL OR ends_at>=NOW())
       AND (
         (attacker_faction_id=? AND defender_faction_id=?)
         OR (attacker_faction_id=? AND defender_faction_id=?)
       )
     ORDER BY FIELD(status,'active','declared'),id DESC
     LIMIT 1`,
    [a.id,b.id,b.id,a.id]
  );
  return rows[0]||null;
}

async function recordFactionReputation(faction,delta,reason,event){
  if(!faction||!delta)return;
  const sourceId=event.coreEventId?String(event.coreEventId):null;
  await db.query(
    `INSERT INTO faction_reputation_events
     (faction_id,delta,reason,source_type,source_id)
     VALUES (?,?,?,?,?)`,
    [faction.id,delta,reason,"automation",sourceId]
  );
  await db.query(
    `UPDATE factions
     SET reputation_score=GREATEST(-1000,LEAST(1000,reputation_score+?))
     WHERE id=?`,
    [delta,faction.id]
  );
}

async function updateFactionReputation(event){
  const type=String(event?.type||"");
  const actorFaction=await factionForGamertag(event.player);
  if(!actorFaction)return;

  if(type==="kill"){
    const targetFaction=await factionForGamertag(event.target);
    const war=await activeWarBetween(actorFaction,targetFaction);
    if(war){
      await recordFactionReputation(actorFaction,4,`War combat action by ${event.player}`,event);
      await recordFactionReputation(targetFaction,-1,`War combat loss involving ${event.target}`,event);
      return;
    }
    await recordFactionReputation(actorFaction,-3,`Non-war PvP kill by ${event.player}`,event);
    return;
  }

  const rules={
    quest_complete:[5,"Mission progress"],
    discovery_first:[3,"Discovery progress"],
    animal_kill:[1,"Survival contribution"],
    build:[1,"Base building activity"],
    placed:[1,"Construction activity"],
    fireplace:[1,"Camp support activity"],
    hit:[-1,"Combat aggression"],
    destroy:[-4,"Destruction activity"],
    base_violation:[-8,"Guard/base rule violation"],
    guard_incident:[-8,"Guard incident"],
    ban_request:[-20,"Ban-level review event"]
  };

  const rule=rules[type];
  if(rule)await recordFactionReputation(actorFaction,rule[0],`${rule[1]} by ${event.player}`,event);
}

module.exports={
  handleCoreEvent,
  updateBehaviors,
  calculateThreat,
  detectGroups,
  generateOperationsReport
};
