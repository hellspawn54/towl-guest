const crypto=require("node:crypto");
const db=require("../database.js");
const debugChronicle=process.env.CHRONICLE_DEBUG==="true";
function stage(message){
 if(debugChronicle)console.log(message);
}

async function activeSeason(){
 const [r]=await db.query("SELECT * FROM chronicle_seasons WHERE status='active' ORDER BY starts_at DESC LIMIT 1");
 return r[0]||null;
}
function importance(e){
 const m={kill:4,death:3,explosion:4,destroy:4,guard_incident:5,guard_bounty:6,
 guard_ban_request:8,quest_complete:3,discovery_first:4,community_event_complete:5};
 return m[e.event_type]||Number(e.severity||0);
}
async function processEntries(){
 const season=await activeSeason();
 const [events]=await db.query(`SELECT c.* FROM intelligence_core_events c
 LEFT JOIN chronicle_entries e ON e.source_system='intelligence_core'
 AND CONVERT(e.source_entity_id USING utf8mb4)
   COLLATE utf8mb4_0900_ai_ci =
   CAST(c.id AS CHAR)
   COLLATE utf8mb4_0900_ai_ci
 WHERE e.id IS NULL AND c.occurred_at>DATE_SUB(NOW(),INTERVAL 7 DAY)
 ORDER BY c.occurred_at ASC LIMIT 1000`);
 for(const e of events){
  const score=importance(e); if(score<3)continue;
  const key=crypto.createHash("sha256").update(`core:${e.id}`).digest("hex");
  const body=`${e.player_gamertag||"An unknown survivor"} was recorded during ${String(e.title).toLowerCase()}${e.map_key?` on ${e.map_key}`:""}.`;
  await db.query(`INSERT IGNORE INTO chronicle_entries
   (season_id,entry_type,entry_key,title,body_text,map_key,world_x,world_y,world_z,
    player_gamertag,importance_score,source_system,source_entity_id,occurred_at)
   VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
   [season?.id||null,e.event_family,key,e.title,body,e.map_key,e.world_x,e.world_y,e.world_z,
    e.player_gamertag,score,"intelligence_core",String(e.id),e.occurred_at]);
 }
}
async function refreshLocations(){
 const [rows]=await db.query(`SELECT
 map_key,cell_x*500+250 x,cell_y*500+250 y,COUNT(*) activity,
 SUM(event_family IN ('combat','destruction','guard')) danger,
 SUM(event_family IN ('exploration','progression')) discovery,MAX(occurred_at) latest
 FROM (
  SELECT map_key,FLOOR(world_x/500) cell_x,FLOOR(world_y/500) cell_y,
  event_family,occurred_at
  FROM intelligence_core_events
  WHERE world_x IS NOT NULL AND world_y IS NOT NULL
  AND occurred_at>DATE_SUB(NOW(),INTERVAL 30 DAY)
 ) grouped_events
 GROUP BY map_key,cell_x,cell_y
 ORDER BY latest DESC LIMIT 500`);
 for(const r of rows){
  const key=`grid-${Math.round(r.x)}-${Math.round(r.y)}`;
  await db.query(`INSERT INTO chronicle_locations
   (map_key,location_key,display_name,world_x,world_y,activity_score,danger_score,
    discovery_score,last_activity_at)
   VALUES (?,?,?,?,?,?,?,?,?)
   ON DUPLICATE KEY UPDATE activity_score=VALUES(activity_score),
   danger_score=VALUES(danger_score),discovery_score=VALUES(discovery_score),
   last_activity_at=VALUES(last_activity_at),active=1`,
   [r.map_key,key,`Activity Sector ${Math.round(r.x)} / ${Math.round(r.y)}`,
    r.x,r.y,r.activity,r.danger,r.discovery,r.latest]);
 }
}
async function refreshLegends(){
 const season=await activeSeason();
 const [rows]=await db.query(`SELECT p.id,p.xbox_gamertag,p.reputation_score,p.distance_travelled,
 COALESCE(MAX(CASE WHEN b.behavior_key='explorer' THEN b.behavior_score END),0) explorer
 FROM intelligence_profiles p
 LEFT JOIN intelligence_behavior_profiles b ON b.intelligence_profile_id=p.id
 GROUP BY p.id`);
 const defs=[["honoured_survivor","reputation_score"],["great_explorer","explorer"],
 ["long_distance_survivor","distance_travelled"]];
 for(const [type,field] of defs){
  const w=[...rows].sort((a,b)=>Number(b[field]||0)-Number(a[field]||0))[0];
  if(!w||Number(w[field]||0)<=0)continue;
  await db.query(`INSERT INTO chronicle_legends
   (season_id,intelligence_profile_id,legend_type,display_name,score_value,description)
   VALUES (?,?,?,?,?,?)
   ON DUPLICATE KEY UPDATE display_name=VALUES(display_name),
   score_value=VALUES(score_value),description=VALUES(description),awarded_at=NOW()`,
   [season?.id||null,w.id,type,w.xbox_gamertag,Math.round(Number(w[field]||0)),
    `${type.replaceAll("_"," ")} of ${season?.display_name||"the season"}`]);
 }
}
async function refreshSeasonSummary(){
 const season=await activeSeason(); if(!season)return;
 const [s]=await db.query(`SELECT COUNT(*) entries,COUNT(DISTINCT player_gamertag) players
 FROM chronicle_entries WHERE season_id=?`,[season.id]);
 await db.query("UPDATE chronicle_seasons SET summary_text=? WHERE id=?",
 [`${season.display_name} has recorded ${s[0].entries||0} major moments involving ${s[0].players||0} survivors.`,season.id]);
}
async function runChronicleCycle(){
 stage("[CHRONICLE STAGE] processEntries");
 await processEntries();

 stage("[CHRONICLE STAGE] refreshLocations");
 await refreshLocations();

 stage("[CHRONICLE STAGE] refreshLegends");
 await refreshLegends();

 stage("[CHRONICLE STAGE] refreshSeasonSummary");
 await refreshSeasonSummary();

 stage("[CHRONICLE STAGE] complete");
}
module.exports={runChronicleCycle};
