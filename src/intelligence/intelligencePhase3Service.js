const db=require("../database.js");
const pair=(a,b)=>Number(a)<Number(b)?[Number(a),Number(b)]:[Number(b),Number(a)];

async function recordPresence(event,mapKey){
  if(!event?.player||!Number.isFinite(+event.x)||!Number.isFinite(+event.y))return;
  const [profiles]=await db.query(
    "SELECT id FROM intelligence_profiles WHERE LOWER(xbox_gamertag)=LOWER(?) LIMIT 1",
    [event.player]);
  if(!profiles.length)return;
  const p=profiles[0],bucket=new Date(Math.floor(Date.now()/120000)*120000);
  await db.query(`INSERT INTO intelligence_presence_samples
    (intelligence_profile_id,map_key,world_x,world_y,world_z,observed_at,sample_bucket)
    VALUES (?,?,?,?,?,NOW(),?)
    ON DUPLICATE KEY UPDATE map_key=VALUES(map_key),world_x=VALUES(world_x),
    world_y=VALUES(world_y),world_z=VALUES(world_z),observed_at=NOW()`,
    [p.id,mapKey,event.x,event.y,event.z??null,bucket]);
  const [near]=await db.query(`SELECT intelligence_profile_id FROM intelligence_presence_samples
    WHERE map_key=? AND intelligence_profile_id<>? AND observed_at>DATE_SUB(NOW(),INTERVAL 5 MINUTE)
    AND SQRT(POW(world_x-?,2)+POW(world_y-?,2))<=120 GROUP BY intelligence_profile_id`,
    [mapKey,p.id,event.x,event.y]);
  for(const n of near){
    const [a,b]=pair(p.id,n.intelligence_profile_id);
    await db.query(`INSERT INTO intelligence_associations
      (profile_a_id,profile_b_id,nearby_sightings,confidence_score,confidence_label,
       first_seen_together_at,last_seen_together_at)
      VALUES (?,?,1,5,'low',NOW(),NOW())
      ON DUPLICATE KEY UPDATE nearby_sightings=nearby_sightings+1,
      confidence_score=LEAST(confidence_score+5,100),
      confidence_label=CASE WHEN LEAST(confidence_score+5,100)>=80 THEN 'very_high'
       WHEN LEAST(confidence_score+5,100)>=55 THEN 'high'
       WHEN LEAST(confidence_score+5,100)>=25 THEN 'medium' ELSE 'low' END,
      last_seen_together_at=NOW()`,[a,b]);
  }
}

async function recordHeatmap(v){
  if(!v.mapKey||!Number.isFinite(+v.x)||!Number.isFinite(+v.y))return;
  await db.query(`INSERT INTO intelligence_heatmap_events
   (event_type,map_key,world_x,world_y,weight_value,source_system,source_entity_id,occurred_at)
   VALUES (?,?,?,?,?,?,?,COALESCE(?,NOW()))`,
   [v.eventType,v.mapKey,v.x,v.y,v.weight||1,v.sourceSystem||"towl",v.sourceEntityId||null,v.occurredAt||null]);
}
module.exports={recordPresence,recordHeatmap};
