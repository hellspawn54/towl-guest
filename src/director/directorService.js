const db=require("../database.js");

async function settings(){
 const [r]=await db.query("SELECT setting_key,setting_value FROM director_settings");
 return Object.fromEntries(r.map(x=>[x.setting_key,x.setting_value]));
}
async function population(){
 const [r]=await db.query(`SELECT COUNT(DISTINCT player_gamertag) count
 FROM intelligence_core_events WHERE event_type='position'
 AND occurred_at>DATE_SUB(NOW(),INTERVAL 10 MINUTE)`);
 return Number(r[0]?.count||0);
}
async function locations(mapKey){
 const [r]=await db.query(`SELECT map_key,world_x,world_y,activity_score,danger_score,
 discovery_score,last_activity_at FROM chronicle_locations
 WHERE active=1 AND map_key=? ORDER BY activity_score DESC LIMIT 100`,[mapKey]);
 return r;
}
async function addRecommendation(rec){
 const [recent]=await db.query(`SELECT id FROM director_recommendations
  WHERE template_key=? AND map_key=? AND generated_at>DATE_SUB(NOW(),INTERVAL ? MINUTE)
  AND status IN ('recommended','approved','scheduled') LIMIT 1`,
  [rec.template_key,rec.map_key,rec.cooldown_minutes||120]);
 if(recent.length)return false;
 await db.query(`INSERT INTO director_recommendations
  (recommendation_type,template_key,title,summary_text,map_key,world_x,world_y,
   priority_score,confidence_score,risk_score,evidence_json,expires_at)
  VALUES (?,?,?,?,?,?,?,?,?,?,?,DATE_ADD(NOW(),INTERVAL ? HOUR))`,[
   rec.recommendation_type,rec.template_key,rec.title,rec.summary_text,
   rec.map_key,rec.world_x,rec.world_y,rec.priority_score,rec.confidence_score,
   rec.risk_score,JSON.stringify(rec.evidence||{}),rec.expiry_hours||24
  ]);
 return true;
}
function scored(t,l,p){
 if(p<Number(t.minimum_players||0))return null;
 if(Number(l.activity_score||0)<Number(t.minimum_activity_score||0))return null;
 if(t.maximum_danger_score!=null&&Number(l.danger_score||0)>Number(t.maximum_danger_score))return null;
 let priority=Number(t.base_priority||10)+Math.min(30,Number(l.activity_score||0)*2);
 if(t.event_family==="patrol"||t.event_family==="guard")priority+=Math.min(35,Number(l.danger_score||0)*4);
 if(t.event_family==="exploration")priority+=Math.min(30,Math.max(0,10-Number(l.discovery_score||0))*3);
 return {priority,confidence:Math.min(100,40+Number(l.activity_score||0)*5+p*2),risk:Math.min(100,Number(l.danger_score||0)*8)};
}
async function generateRecommendations(){
 const cfg=await settings(); if(cfg.director_enabled!=="1")return;
 const [open]=await db.query(`SELECT COUNT(*) count FROM director_recommendations
 WHERE status IN ('recommended','approved','scheduled') AND (expires_at IS NULL OR expires_at>NOW())`);
 if(Number(open[0]?.count||0)>=Number(cfg.maximum_open_recommendations||20))return;
 const mapKey=cfg.active_map_key||"chernarusplus",pop=await population(),locs=await locations(mapKey);
 const [templates]=await db.query("SELECT * FROM director_event_templates WHERE active=1 ORDER BY base_priority DESC");
 if(locs.length)for(const t of templates){
  let l=t.template_key==="discovery_expedition"
   ?[...locs].sort((a,b)=>Number(a.discovery_score||0)-Number(b.discovery_score||0))[0]
   :t.template_key==="danger_patrol"
    ?[...locs].sort((a,b)=>Number(b.danger_score||0)-Number(a.danger_score||0))[0]
    :locs[0];
  const s=scored(t,l,pop); if(!s)continue;
  const [recent]=await db.query(`SELECT id FROM director_recommendations
   WHERE template_key=? AND map_key=? AND generated_at>DATE_SUB(NOW(),INTERVAL ? MINUTE)
   AND status IN ('recommended','approved','scheduled') LIMIT 1`,
   [t.template_key,mapKey,t.cooldown_minutes]);
  if(recent.length)continue;
  const summary=`${t.description} Recommended near X ${Math.round(l.world_x)}, Y ${Math.round(l.world_y)}. Activity ${l.activity_score||0}; danger ${l.danger_score||0}.`;
  await db.query(`INSERT INTO director_recommendations
   (recommendation_type,template_key,title,summary_text,map_key,world_x,world_y,
    priority_score,confidence_score,risk_score,evidence_json,expires_at)
   VALUES (?,?,?,?,?,?,?,?,?,?,?,DATE_ADD(NOW(),INTERVAL ? HOUR))`,
   [t.event_family==="patrol"?"patrol":t.event_family==="mission"?"mission":
    t.event_family==="community"?"community_event":"world_event",
    t.template_key,t.display_name,summary,mapKey,l.world_x,l.world_y,
    s.priority,s.confidence,s.risk,JSON.stringify({population:pop,location:l}),
    Number(cfg.recommendation_expiry_hours||24)]);
 }
 await generateBountyRecommendations(mapKey,cfg);
 await generateFactionWarRecommendations(mapKey,cfg);
 await generateQuietTerritoryRecommendations(mapKey,cfg);
 await db.query("UPDATE director_recommendations SET status='expired' WHERE status='recommended' AND expires_at<=NOW()");
}

async function generateBountyRecommendations(mapKey,cfg){
 const [rows]=await db.query(`
  SELECT b.player_gamertag,b.reason,b.expires_at,l.world_x,l.world_y,l.world_z,l.observed_at
  FROM guard_bounties b
  JOIN guard_bounty_locations l ON l.guard_bounty_id=b.id
  WHERE b.status='active' AND b.expires_at>NOW()
    AND l.expires_at>NOW() AND l.map_key=?
  ORDER BY l.observed_at DESC LIMIT 5`,[mapKey]).catch(()=>[[]]);
 for(const row of rows){
  await addRecommendation({
   recommendation_type:"mission",
   template_key:`bounty-hunt-${String(row.player_gamertag).toLowerCase()}`,
   title:`Bounty Hunt: ${row.player_gamertag}`,
   summary_text:`Active bounty target last observed near X ${Math.round(row.world_x)}, Y ${Math.round(row.world_y)}. Reason: ${row.reason}.`,
   map_key:mapKey,world_x:row.world_x,world_y:row.world_y,
   priority_score:90,confidence_score:85,risk_score:80,
   cooldown_minutes:60,expiry_hours:Number(cfg.recommendation_expiry_hours||24),
   evidence:{source:"guard_bounty",bounty:row}
  });
 }
}

async function generateFactionWarRecommendations(mapKey,cfg){
 const [rows]=await db.query(`
  SELECT fw.*,a.name attacker_name,b.name defender_name,
         COALESCE(a.home_world_x,b.home_world_x) world_x,
         COALESCE(a.home_world_y,b.home_world_y) world_y
  FROM faction_wars fw
  JOIN factions a ON a.id=fw.attacker_faction_id
  JOIN factions b ON b.id=fw.defender_faction_id
  WHERE fw.status IN ('declared','active')
    AND (fw.ends_at IS NULL OR fw.ends_at>NOW())
  ORDER BY fw.updated_at DESC LIMIT 5`).catch(()=>[[]]);
 for(const row of rows){
  if(row.world_x==null||row.world_y==null)continue;
  await addRecommendation({
   recommendation_type:"mission",
   template_key:`faction-war-${row.id}`,
   title:`War Front: ${row.attacker_name} vs ${row.defender_name}`,
   summary_text:`Faction conflict is active. Publish a patrol, convoy, recon or war-zone objective around the contested front.`,
   map_key:mapKey,world_x:row.world_x,world_y:row.world_y,
   priority_score:75,confidence_score:70,risk_score:75,
   cooldown_minutes:180,expiry_hours:Number(cfg.recommendation_expiry_hours||24),
   evidence:{source:"faction_war",war:row}
  });
 }
}

async function generateQuietTerritoryRecommendations(mapKey,cfg){
 const [rows]=await db.query(`
  SELECT ft.*,f.name faction_name
  FROM faction_territory_claims ft
  JOIN factions f ON f.id=ft.faction_id
  WHERE ft.status='active' AND ft.map_key=?
  ORDER BY ft.updated_at ASC LIMIT 5`,[mapKey]).catch(()=>[[]]);
 for(const row of rows){
  await addRecommendation({
   recommendation_type:"world_event",
   template_key:`territory-supply-${row.id}`,
   title:`Territory Supply Run: ${row.faction_name}`,
   summary_text:`Faction territory ${row.name} could host a supply run, scout route or inspection event. Rules: ${row.rules||"admin discretion"}.`,
   map_key:mapKey,world_x:row.world_x,world_y:row.world_y,
   priority_score:55,confidence_score:60,risk_score:35,
   cooldown_minutes:360,expiry_hours:Number(cfg.recommendation_expiry_hours||24),
   evidence:{source:"faction_territory",territory:row}
  });
 }
}
module.exports={generateRecommendations};
