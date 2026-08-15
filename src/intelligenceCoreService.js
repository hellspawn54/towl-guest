const automation=require("./intelligenceAutomationService.js");
const crypto=require("node:crypto");
const db=require("../database.js");

const META={
  position:{family:"movement",severity:0,heatmap:0,title:"Player position"},
  connect:{family:"session",severity:0,heatmap:0,title:"Player connected"},
  disconnect:{family:"session",severity:0,heatmap:0,title:"Player disconnected"},
  kill:{family:"combat",severity:3,heatmap:3,title:"Player kill"},
  death:{family:"combat",severity:2,heatmap:2,title:"Player death"},
  hit:{family:"combat",severity:1,heatmap:1,title:"Player hit"},
  explosion:{family:"combat",severity:2,heatmap:2,title:"Explosion"},
  build:{family:"construction",severity:0,heatmap:1,title:"Construction activity"},
  placed:{family:"construction",severity:0,heatmap:1,title:"Object placed"},
  fireplace:{family:"construction",severity:0,heatmap:1,title:"Fireplace placed"},
  animal_kill:{family:"survival",severity:1,heatmap:1,title:"Animal kill"},
  destroy:{family:"destruction",severity:2,heatmap:2,title:"Object destroyed"},
  flag:{family:"guard",severity:1,heatmap:1,title:"Flag activity"},
  quest_complete:{family:"progression",severity:0,heatmap:1,title:"Quest completed"},
  discovery_first:{family:"exploration",severity:0,heatmap:1,title:"Discovery made"}
};

function normalizedType(type){
  const map={
    questComplete:"quest_complete",
    quest_completed:"quest_complete",
    discovery:"discovery_first",
    discoveryFirst:"discovery_first",
    player_position:"position",
    player_connect:"connect",
    player_disconnect:"disconnect",
    placement:"placed",
    animalKill:"animal_kill",
    animalkill:"animal_kill",
    flagRaised:"flag",
    flagLowered:"flag",
    flagraised:"flag",
    flaglowered:"flag"
  };
  return map[type]||String(type||"unknown").toLowerCase();
}

function actorFor(event){
  return String(
    event?.player||
    event?.killer||
    event?.attacker||
    event?.gamertag||
    event?.xboxGamertag||
    ""
  ).trim()||null;
}

async function getSettings(){
  const [rows]=await db.query("SELECT setting_key,setting_value FROM intelligence_core_settings");
  return Object.fromEntries(rows.map(r=>[r.setting_key,r.setting_value]));
}

async function ensureProfile(gamertag){
  const gt=String(gamertag||"").trim();
  if(!gt)return null;
  const [linked]=await db.query(
    "SELECT discord_id FROM players WHERE LOWER(xbox_gamertag)=LOWER(?) LIMIT 1",[gt]);
  await db.query(`INSERT INTO intelligence_profiles
    (xbox_gamertag,discord_id,first_seen_at,last_seen_at)
    VALUES (?,?,NOW(),NOW())
    ON DUPLICATE KEY UPDATE discord_id=COALESCE(VALUES(discord_id),discord_id),last_seen_at=NOW()`,
    [gt,linked[0]?.discord_id||null]);
  const [rows]=await db.query(
    "SELECT * FROM intelligence_profiles WHERE LOWER(xbox_gamertag)=LOWER(?) LIMIT 1",[gt]);
  return rows[0]||null;
}

function fingerprint(data){
  return crypto.createHash("sha256").update(JSON.stringify({
    type:data.type,player:data.player,target:data.target,map:data.mapKey,
    x:data.x==null?null:Math.round(data.x*10)/10,
    y:data.y==null?null:Math.round(data.y*10)/10,
    bucket:Math.floor(data.occurredAt.getTime()/5000)
  })).digest("hex");
}

async function processEvent(event,context={}){
  const settings=await getSettings();
  const type=normalizedType(event?.type);
  const meta=META[type]||{
    family:"world",severity:0,
    heatmap:Number.isFinite(Number(event?.x))?1:0,
    title:type.replaceAll("_"," ")
  };

  const player=actorFor(event);
  const target=String(event?.victim||event?.target||"").trim()||null;
  const mapKey=String(context.mapKey||event?.mapKey||settings.active_map_key||"chernarusplus");
  const x=event?.x==null?null:Number(event.x);
  const y=event?.y==null?null:Number(event.y);
  const z=event?.z==null?null:Number(event.z);
  const occurredAt=event?.occurredAt?new Date(event.occurredAt):new Date();
  const significant=meta.severity>0||meta.heatmap>0;
  const data={type,player,target,mapKey,x,y,z,occurredAt};
  const hash=fingerprint(data);

  const [inserted]=await db.query(`INSERT IGNORE INTO intelligence_core_events
    (event_fingerprint,event_type,event_family,source_system,player_gamertag,
     target_gamertag,map_key,world_x,world_y,world_z,severity,significant,
     heatmap_weight,title,description,payload_json,occurred_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,[
      hash,type,meta.family,context.sourceSystem||"event_dispatcher",player,target,
      mapKey,x,y,z,meta.severity,significant,meta.heatmap,meta.title,
      String(event?.description||event?.reason||"").slice(0,2000)||null,
      JSON.stringify(event),occurredAt
    ]);

  if(!inserted.affectedRows)return {duplicate:true};

  const profile=player?await ensureProfile(player):null;

  if(profile){
    await db.query(`UPDATE intelligence_profiles SET
      last_seen_at=?,last_map_key=?,last_world_x=COALESCE(?,last_world_x),
      last_world_y=COALESCE(?,last_world_y),last_world_z=COALESCE(?,last_world_z),
      last_event_type=? WHERE id=?`,
      [occurredAt,mapKey,x,y,z,type,profile.id]);

    if(settings.timeline_enabled==="1"&&significant){
      await db.query(`INSERT INTO intelligence_events
        (intelligence_profile_id,event_type,source_system,source_entity_type,
         source_entity_id,severity,title,description,map_key,world_x,world_y,
         world_z,event_json,occurred_at)
        VALUES (?,?, 'intelligence_core','core_event',?,?,?,?,?,?,?,?,?,?)`,[
          profile.id,type,String(inserted.insertId),meta.severity,meta.title,
          String(event?.description||event?.reason||"").slice(0,2000)||null,
          mapKey,x,y,z,JSON.stringify(event),occurredAt
        ]);
    }

    if(type==="position"&&settings.association_enabled==="1"&&Number.isFinite(x)&&Number.isFinite(y)){
      const sampleSeconds=Math.max(30,Number(settings.position_sample_seconds||120));
      const bucket=new Date(Math.floor(occurredAt.getTime()/1000/sampleSeconds)*sampleSeconds*1000);
      await db.query(`INSERT INTO intelligence_presence_samples
        (intelligence_profile_id,map_key,world_x,world_y,world_z,observed_at,sample_bucket)
        VALUES (?,?,?,?,?,?,?)
        ON DUPLICATE KEY UPDATE world_x=VALUES(world_x),world_y=VALUES(world_y),
        world_z=VALUES(world_z),observed_at=VALUES(observed_at),map_key=VALUES(map_key)`,
        [profile.id,mapKey,x,y,z,occurredAt,bucket]);
    }
  }

  if(settings.heatmap_enabled==="1"&&meta.heatmap>0&&Number.isFinite(x)&&Number.isFinite(y)){
    await db.query(`INSERT INTO intelligence_heatmap_events
      (event_type,map_key,world_x,world_y,weight_value,source_system,source_entity_id,occurred_at)
      VALUES (?,?,?,?,?,'intelligence_core',?,?)`,
      [type,mapKey,x,y,meta.heatmap,String(inserted.insertId),occurredAt]);
  }

  await automation.handleCoreEvent({
    player,
    target,
    type,
    occurredAt,
    coreEventId: inserted.insertId
  });

  return {duplicate:false,coreEventId:inserted.insertId};
}

async function safeProcessEvent(event,context={}){
  try{return await processEvent(event,context);}
  catch(error){
    console.error("[INTELLIGENCE CORE]",error.message);
    try{
      await db.query(`INSERT INTO intelligence_core_processing_errors
        (event_type,player_gamertag,error_code,error_message,payload_json)
        VALUES (?,?,?,?,?)`,[
          String(event?.type||"unknown"),
          String(event?.player||event?.gamertag||"").slice(0,160)||null,
          String(error.code||"").slice(0,120)||null,
          String(error.message||error).slice(0,2000),
          JSON.stringify(event||{})
        ]);
    }catch{}
    return {error:true,message:error.message};
  }
}

module.exports={processEvent,safeProcessEvent};
