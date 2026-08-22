const crypto=require("node:crypto");
const db=require("../database.js");
const intelligencePhase3=require("../intelligence/intelligencePhase3Service.js");
const intelligence=require("../intelligence/intelligenceService.js");
const {syncGamertag}=require("../nitradoApi/guardBanList.js");
const {normalizeGamertag,normalizeMapKey,sqlNormalizeGamertag}=require("./guardIdentity.js");
const {
  acquireGuardBaseCreationLock,
  activeBaseAtFlagLocation,
  assertCanCreateBase,
  pendingBaseSetupForPlayer,
  releaseGuardBaseCreationLock
}=require("./guardBaseChecks.js");
const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle
}=require("discord.js");

const DAY_MS=86400000;
const BAN_DUPLICATE_WINDOW_MINUTES=Math.max(
  1,
  Number(process.env.GUARD_BAN_DUPLICATE_WINDOW_MINUTES||60)
);

function actorFor(event){
  return event.player||event.killer||event.attacker||null;
}
function hasCoords(event){
  return Number.isFinite(Number(event.x))&&Number.isFinite(Number(event.y));
}
function distance2d(a,b){
  return Math.hypot(Number(a.world_x)-Number(b.x),Number(a.world_y)-Number(b.y));
}
function cleanGt(value){
  return String(value||"").trim();
}
const BAN_PLACEMENT_OBJECTS = String(
  process.env.GUARD_BAN_PLACEMENT_OBJECTS || "fence kit,watchtower kit"
)
  .split(",")
  .map((value) => value.trim().toLowerCase())
  .filter(Boolean);
function publicReason(value){
  return String(value||"Rule triggered")
    .replace(/\s+at\s+<[^>]+>/gi,"")
    .replace(/<\s*-?\d+(?:\.\d+)?\s*,\s*-?\d+(?:\.\d+)?(?:\s*,\s*-?\d+(?:\.\d+)?)?\s*>/g,"")
    .replace(/\b(?:location|current location)\s*:\s*x\s*-?\d+(?:\.\d+)?\s*,?\s*y\s*-?\d+(?:\.\d+)?(?:\s*,?\s*z\s*-?\d+(?:\.\d+)?)?/gi,"")
    .replace(/\s{2,}/g," ")
    .trim();
}
function isRestrictedBanPlacement(event){
  if(!["placement","fireplace"].includes(event.type))return Boolean(event.isBanPlacement);
  const object=String(event.object||"").toLowerCase();
  return Boolean(event.isBanPlacement)||BAN_PLACEMENT_OBJECTS.some((needle)=>object.includes(needle));
}
function publicMessage(value){
  return String(value||"")
    .replace(/^Current location:.*$/gmi,"Live ping: T.O.W.L Operations Map")
    .replace(/^Location:.*$/gmi,"Live location ping posted on T.O.W.L Operations Map.")
    .replace(/^Reason: ([^\n]+)/gmi,(_,reason)=>`Reason: ${publicReason(reason)}`);
}
function stripLocationDetails(value){
  return publicMessage(value)
    .replace(/\b(world_)?[xyz]\s*[:=]\s*-?\d+(?:\.\d+)?/gi,"")
    .replace(/\bpos(?:ition)?\s*[:=]\s*(?:\[[^\]]+\]|\{[^}]+\}|<[^>]+>)/gi,"")
    .replace(/<\s*-?\d+(?:\.\d+)?\s*,\s*-?\d+(?:\.\d+)?(?:\s*,\s*-?\d+(?:\.\d+)?)?\s*>/g,"<location hidden>")
    .replace(/\s{2,}/g," ")
    .trim();
}
function nzDateTime(value=new Date()){
  return new Date(value).toLocaleString("en-NZ",{
    timeZone:"Pacific/Auckland",
    hour12:true
  });
}
function fieldPost(title,lines=[]){
  return [
    title,
    "━━━━━━━━━━━━━━━━━━━━",
    ...lines.filter(Boolean)
  ].join("\n");
}

class GuardService {
  constructor(){
    this.client=null;
    this.alertChannelId=process.env.GUARD_ALERT_CHANNEL_ID||process.env.BASE_ALERT_CHANNEL_ID||null;
    this.badPlayerTrackingChannelId=process.env.BAD_PLAYER_TRACKING_CHANNEL_ID||"1528724082068164610";
    this.uselessPlayersChannelId=process.env.USELESS_PLAYERS_CHANNEL_ID||"1531936723817201714";
    this.mapCache={key:null,expires:0};
    this.lastBountySightings=new Map();
    this.recentRuleBreakPosts=new Map();
    this.lastBanSyncCheck=0;
    this.maintenanceStarted=false;
  }

  setClient(client){
    this.client=client;
  }

  startMaintenance(){
    if(this.maintenanceStarted)return;
    this.maintenanceStarted=true;
    const cycle=async()=>{
      try{await this.expireProtections();}catch(error){console.error("[GUARD] Protection expiry check failed:",error.message);}
      try{await this.expireBounties();}catch(error){console.error("[GUARD] Bounty expiry check failed:",error.message);}
      try{await this.processPendingBanSyncs();}catch(error){console.error("[GUARD] Ban sync check failed:",error.message);}
    };
    setTimeout(cycle,30000);
    setInterval(cycle,5*60*1000).unref();
  }

  async activeMap(){
    if(this.mapCache.expires>Date.now())return this.mapCache.key;
    const [rows]=await db.query(
      "SELECT setting_value FROM server_settings WHERE setting_key='active_map' LIMIT 1"
    ).catch(()=>[[]]);
    const key=normalizeMapKey(rows[0]?.setting_value||"chernarusplus");
    this.mapCache={key,expires:Date.now()+60000};
    return key;
  }

  async linkedPlayer(gamertag){
    const [rows]=await db.query(
      "SELECT discord_id,xbox_gamertag FROM players WHERE LOWER(xbox_gamertag)=LOWER(?) LIMIT 1",
      [gamertag]
    );
    return rows[0]||null;
  }

  async getRuleForFlag(flag){
    const [rows]=await db.query(
      `SELECT * FROM guard_rule_sets
       WHERE active=1 AND LOWER(flag_classname)=LOWER(?)
       LIMIT 1`,
      [flag||""]
    );
    if(rows.length)return rows[0];

    const [standard]=await db.query(
      "SELECT * FROM guard_rule_sets WHERE rule_key='standard' LIMIT 1"
    );
    return standard[0];
  }

  async basesForMap(mapKey){
    const [rows]=await db.query(
      `SELECT b.*,r.protection_days,r.cooldown_days,r.bounty_days,
              r.bounty_on_build,r.bounty_on_connect,r.bounty_on_disconnect,
              r.bounty_on_flag_change,r.bounty_on_dismantle,r.bounty_on_explosive,
              r.bounty_on_kill,r.ban_on_restricted_placement
       FROM guard_bases b
       JOIN guard_rule_sets r ON r.rule_key=b.rule_key
       WHERE b.map_key=? AND b.status='active'`,
      [mapKey]
    );
    return rows;
  }

  async findBaseAt(mapKey,x,y){
    const bases=await this.basesForMap(mapKey);
    return bases.find(base=>distance2d(base,{x,y})<=Number(base.radius))||null;
  }

  async isAllowed(base,gamertag){
    const [rows]=await db.query(
      `SELECT id FROM guard_base_members
       WHERE guard_base_id=?
         AND ${sqlNormalizeGamertag("xbox_gamertag")} = ?
       LIMIT 1`,
      [base.id,normalizeGamertag(gamertag)]
    );
    return rows.length>0;
  }

  async handleEvent(event){
    if(!event?.type)return;
    try {
      await this.expireProtections();
    } catch (error) {
      console.error("[GUARD] Protection expiry check failed:", error.message);
    }

    try {
      await this.expireBounties();
    } catch (error) {
      console.error("[GUARD] Bounty expiry check failed:", error.message);
    }

    try {
      await this.processPendingBanSyncs();
    } catch (error) {
      console.error("[GUARD] Ban sync check failed:", error.message);
    }

    if(event.type==="position"){
      const mapKey=await this.activeMap();
      await intelligence.recordPosition(event,mapKey).catch(error=>
        console.error("[CIS] Position update failed:",error.message)
      );
      await this.reportBountySighting(event);
      return;
    }

    if(event.type==="flagRaised"){
      const handled=await this.handleExistingBaseFlag(event);
      if(handled)return;
      if(!handled){
        const mapKey=await this.activeMap();
        const existingBase=hasCoords(event)
          ? await this.findBaseAt(mapKey,event.x,event.y)
          : null;
        if(!existingBase)await this.offerBaseSave(event);
      }
    }

    if(!hasCoords(event))return;

    const mapKey=await this.activeMap();
    const base=await this.findBaseAt(mapKey,event.x,event.y);
    if(!base)return;

    const actor=actorFor(event);
    if(!actor)return;
    if(await this.isAllowed(base,actor)){
      await this.logIncident(base,event,actor,"Allowed member event","ignored");
      return;
    }

    const reason=this.reasonFor(event);

    if(isRestrictedBanPlacement(event)&&base.ban_on_restricted_placement){
      await this.addBanRequest(actor,base,reason,event);
      return;
    }

    if(this.shouldBounty(base,event)){
      await this.addBounty(actor,base,reason,event);
      return;
    }

    await this.logIncident(base,event,actor,reason,"logged");
  }

  shouldBounty(base,event){
    if(event.type==="build")return Boolean(base.bounty_on_build);
    if(event.type==="connect")return Boolean(base.bounty_on_connect);
    if(event.type==="disconnect")return Boolean(base.bounty_on_disconnect);
    if(["flagRaised","flagLowered"].includes(event.type))return Boolean(base.bounty_on_flag_change);
    if(event.type==="dismantle")return Boolean(base.bounty_on_dismantle);
    if(event.type==="kill")return Boolean(base.bounty_on_kill);
    if(event.isExplosive)return Boolean(base.bounty_on_explosive);
    return false;
  }

  reasonFor(event){
    if(event.type==="placement")return `Placed ${event.object||"object"}`;
    if(event.type==="build")return `Built ${event.object||"object"}`;
    if(event.type==="dismantle")return `Dismantled ${event.object||"object"}`;
    if(event.type==="folded")return `Folded ${event.object||"object"}`;
    if(event.type==="kill")return `PvP kill: ${event.killer} killed ${event.victim}`;
    if(event.type==="flagRaised")return `Raised ${event.flag||"flag"}`;
    if(event.type==="flagLowered")return `Lowered ${event.flag||"flag"}`;
    return String(event.type);
  }

  async handleExistingBaseFlag(event){
    if(!hasCoords(event))return false;
    const mapKey=await this.activeMap();
    const base=await this.findBaseAt(mapKey,event.x,event.y);
    if(!base)return false;
    if(!await this.isAllowed(base,event.player))return false;

    const rule=await this.getRuleForFlag(event.flag);
    await db.query(
      `UPDATE guard_bases
       SET flag_classname=?,rule_key=?,radius=COALESCE(NULLIF(radius,0),?)
       WHERE id=?`,
      [event.flag,rule.rule_key,rule.default_radius,base.id]
    );

    if(Number(rule.protection_days)>0){
      await this.startProtection(base.id,rule);
    }

    return true;
  }

  async offerBaseSave(event){
    if(event?.type!=="flagRaised")return;
    if(!hasCoords(event))return;
    const linked=await this.linkedPlayer(event.player);
    if(!linked||!this.client){
      console.log(`[GUARD] No T.O.W.L player link for ${event.player}; base prompt skipped.`);
      return;
    }

    const mapKey=await this.activeMap();
    const [existingMember]=await db.query(
      `SELECT b.name FROM guard_base_members m
       JOIN guard_bases b ON b.id=m.guard_base_id
       WHERE ${sqlNormalizeGamertag("m.xbox_gamertag")}=? AND b.map_key=? AND b.status='active'
       LIMIT 1`,
      [normalizeGamertag(event.player),mapKey]
    );
    if(existingMember.length)return;

    const existingPending=await pendingBaseSetupForPlayer(db,event.player,mapKey);
    if(existingPending)return;

    const existingFlagBase=await activeBaseAtFlagLocation(db,mapKey,event.x,event.y);
    if(existingFlagBase)return;

    const id=crypto.randomUUID();
    await db.query(
      `INSERT INTO guard_pending_base_setups
       (id,discord_id,xbox_gamertag,map_key,flag_classname,world_x,world_y,world_z,expires_at)
       VALUES (?,?,?,?,?,?,?,?,DATE_ADD(NOW(),INTERVAL 15 MINUTE))`,
      [id,linked.discord_id,event.player,mapKey,event.flag,event.x,event.y,event.z??null]
    );

    const user=await this.client.users.fetch(linked.discord_id).catch(()=>null);
    if(!user)return;

    const row=new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`guard-base-save:yes:${id}`)
        .setLabel("Save Protected Base")
        .setStyle(ButtonStyle.Success),
      new ButtonBuilder()
        .setCustomId(`guard-base-save:no:${id}`)
        .setLabel("Ignore")
        .setStyle(ButtonStyle.Danger)
    );

    await user.send({
      content:
        `🛡️ **T.O.W.L Guard detected your raised flag**\n\n`+
        `Flag: **${event.flag||"Unknown"}**\n`+
        `Location: X ${Number(event.x).toFixed(1)} · Y ${Number(event.y).toFixed(1)} · Z ${Number(event.z||0).toFixed(1)}\n\n`+
        `Save this as your protected base?`,
      components:[row]
    }).catch(()=>{});
  }

  async handleButton(interaction){
    if(!interaction.isButton()||!interaction.customId.startsWith("guard-base-save:"))return false;

    const [,action,id]=interaction.customId.split(":");
    const [rows]=await db.query(
      `SELECT * FROM guard_pending_base_setups
       WHERE id=? AND discord_id=? AND expires_at>NOW()
       LIMIT 1`,
      [id,interaction.user.id]
    );

    if(!rows.length){
      await interaction.reply({content:"That Guard base request expired or was already used.",flags: 64});
      return true;
    }

    const pending=rows[0];

    if(action==="no"){
      await db.query("DELETE FROM guard_pending_base_setups WHERE id=?",[id]);
      await interaction.reply({content:"Guard base was not saved.",flags: 64});
      return true;
    }

    const rule=await this.getRuleForFlag(pending.flag_classname);
    const connection=await db.getConnection();
    let baseCreationLockKey=null;

    try{
      baseCreationLockKey=await acquireGuardBaseCreationLock(connection,{
        gamertag:pending.xbox_gamertag,
        mapKey:pending.map_key,
        x:pending.world_x,
        y:pending.world_y
      });
      await connection.beginTransaction();

      const canCreate=await assertCanCreateBase(connection,{
        gamertag:pending.xbox_gamertag,
        mapKey:pending.map_key,
        x:pending.world_x,
        y:pending.world_y,
        radius:rule.default_radius
      });

      if(!canCreate.ok){
        await connection.query("DELETE FROM guard_pending_base_setups WHERE id=?",[id]);
        await connection.commit();
        await interaction.reply({
          content:canCreate.reason==="PLAYER_ALREADY_HAS_ACTIVE_BASE_ON_MAP"
            ? `Guard did not create a duplicate base. You already belong to **${canCreate.base.name}** on **${normalizeMapKey(pending.map_key)}**.`
            : `Guard did not create a duplicate base. **${canCreate.base.name}** already exists at that flag location.`,
          flags: 64
        });
        return true;
      }

      const [result]=await connection.query(
        `INSERT INTO guard_bases
         (map_key,name,owner_discord_id,owner_gamertag,rule_key,flag_classname,
          world_x,world_y,world_z,radius,status)
         VALUES (?,?,?,?,?,?,?,?,?,?,'active')`,
        [
          pending.map_key,`${pending.xbox_gamertag}'s Base`,pending.discord_id,
          pending.xbox_gamertag,rule.rule_key,pending.flag_classname,
          pending.world_x,pending.world_y,pending.world_z,rule.default_radius
        ]
      );

      await connection.query(
        `INSERT INTO guard_base_members
         (guard_base_id,discord_id,xbox_gamertag,member_role,added_by_discord_id)
         VALUES (?,?,?,'owner',?)`,
        [result.insertId,pending.discord_id,pending.xbox_gamertag,pending.discord_id]
      );

      await this.createWorldEntity(connection,result.insertId,pending,rule);

      if(Number(rule.protection_days)>0){
        await connection.query(
          `INSERT INTO guard_protection_periods
           (guard_base_id,rule_key,started_at,expires_at,status)
           VALUES (?,?,NOW(),DATE_ADD(NOW(),INTERVAL ? DAY),'active')`,
          [result.insertId,rule.rule_key,rule.protection_days]
        );
      }

      await connection.query("DELETE FROM guard_pending_base_setups WHERE id=?",[id]);
      await connection.commit();

      await interaction.reply({
        content:`Saved **${pending.xbox_gamertag}'s Base** with a ${Number(rule.default_radius)}m Guard radius.`,
        flags: 64
      });
    }catch(error){
      await connection.rollback();
      throw error;
    }finally{
      let releaseFailed=false;
      try{
        await releaseGuardBaseCreationLock(connection,baseCreationLockKey);
      }catch(error){
        releaseFailed=true;
        console.error("[GUARD] Failed to release base creation lock; destroying DB connection.",error);
      }
      if(releaseFailed&&typeof connection.destroy==="function")connection.destroy();
      else connection.release();
    }

    return true;
  }

  async createWorldEntity(connection,baseId,pending,rule){
    const [tables]=await connection.query("SHOW TABLES LIKE 'world_entities'");
    if(!tables.length)return;

    const key=`guard-base-${baseId}`;
    const [result]=await connection.query(
      `INSERT INTO world_entities
       (entity_key,map_key,type_key,name,description,world_x,world_y,world_z,radius,icon,
        visibility_type,hidden_until_found,active,source_system,source_entity_id,
        created_by_discord_id,metadata_json)
       VALUES (?,?,?,?,?,?,?,?,?,'🏴','linked',0,1,'guard',?,?,?)
       ON DUPLICATE KEY UPDATE
         name=VALUES(name),world_x=VALUES(world_x),world_y=VALUES(world_y),
         world_z=VALUES(world_z),radius=VALUES(radius),metadata_json=VALUES(metadata_json)`,
      [
        key,pending.map_key,"guard_base",`${pending.xbox_gamertag}'s Base`,
        `Protected by T.O.W.L Guard using ${rule.display_name}.`,
        pending.world_x,pending.world_y,pending.world_z,rule.default_radius,
        String(baseId),pending.discord_id,
        JSON.stringify({ruleKey:rule.rule_key,flagClassname:pending.flag_classname})
      ]
    );
    const worldEntityId=result.insertId||null;
    if(worldEntityId){
      await connection.query(
        "UPDATE guard_bases SET world_entity_id=? WHERE id=?",
        [worldEntityId,baseId]
      );
    }
  }

  async startProtection(baseId,rule){
    const [active]=await db.query(
      `SELECT id FROM guard_protection_periods
       WHERE guard_base_id=? AND status='active' AND expires_at>NOW()
       LIMIT 1`,
      [baseId]
    );
    if(active.length)return;

    const [cooldown]=await db.query(
      `SELECT cooldown_until FROM guard_protection_periods
       WHERE guard_base_id=? AND cooldown_until>NOW()
       ORDER BY id DESC LIMIT 1`,
      [baseId]
    );
    if(cooldown.length)return;

    await db.query(
      `INSERT INTO guard_protection_periods
       (guard_base_id,rule_key,started_at,expires_at,status)
       VALUES (?,?,NOW(),DATE_ADD(NOW(),INTERVAL ? DAY),'active')`,
      [baseId,rule.rule_key,rule.protection_days]
    );
  }

  async expireProtections(){
    const [rows]=await db.query(
      `SELECT p.*,b.name,b.owner_discord_id,r.cooldown_days
       FROM guard_protection_periods p
       JOIN guard_bases b ON b.id=p.guard_base_id
       JOIN guard_rule_sets r ON r.rule_key=p.rule_key
       WHERE p.status='active' AND p.expires_at IS NOT NULL AND p.expires_at<=NOW()`
    );

    for(const row of rows){
      await db.query(
        `UPDATE guard_protection_periods
         SET status='expired',expired_at=NOW(),
             cooldown_until=DATE_ADD(NOW(),INTERVAL ? DAY)
         WHERE id=?`,
        [row.cooldown_days,row.id]
      );

      if(row.owner_discord_id&&this.client){
        const user=await this.client.users.fetch(row.owner_discord_id).catch(()=>null);
        await user?.send(`🛡️ Baby Deer protection expired for **${row.name}**.`).catch(()=>{});
      }

      await this.alert(`BABY DEER PROTECTION EXPIRED\nBase: ${row.name}`);
    }
  }

  async logIncident(base,event,actor,reason,action){
    const [result]=await db.query(
      `INSERT INTO guard_incidents
       (guard_base_id,event_type,actor_gamertag,target_gamertag,reason,
        world_x,world_y,world_z,event_json,action_taken)
       VALUES (?,?,?,?,?,?,?,?,?,?)`,
      [
        base?.id||null,event.type,actor,event.victim||null,reason,
        event.x??null,event.y??null,event.z??null,JSON.stringify(event),action
      ]
    );

    await intelligencePhase3.recordHeatmap({
      eventType:
        action === "bounty"
          ? "bounty"
          : action === "ban_request"
            ? "ban_request"
            : "guard_incident",
      mapKey: base?.map_key || await this.activeMap(),
      x: event.x ?? null,
      y: event.y ?? null,
      weight:
        action === "ban_request"
          ? 5
          : action === "bounty"
            ? 3
            : 1,
      sourceSystem: "guard",
      sourceEntityId: String(result.insertId)
    }).catch(error => {
      console.error(
        "[CIS3] Heatmap event failed:",
        error.message
      );
    });

    const cisType=
      action==="ban_request" ? "guard_ban_request" :
      action==="bounty" ? "guard_bounty" :
      action==="warning" ? "guard_warning" :
      "guard_incident";

    await intelligence.recordEvent({
      gamertag:actor,
      eventType:cisType,
      sourceSystem:"guard",
      sourceEntityType:"guard_incident",
      sourceEntityId:String(result.insertId),
      title:`Guard incident: ${event.type}`,
      description:reason,
      mapKey:base?.map_key||await this.activeMap(),
      x:event.x??null,y:event.y??null,z:event.z??null,
      eventJson:event
    }).catch(error=>console.error("[CIS] Guard event failed:",error.message));

    if(["bounty","ban_request","warning"].includes(action)){
      await this.uselessPlayerRecord({
        incidentId: result.insertId,
        player: actor,
        base,
        event,
        reason,
        action
      });
    }
  }

  async addBounty(player,base,reason,event){
    const days=Number(base.bounty_days||30);
    const shownReason=publicReason(reason);
    const [existing]=await db.query(
      `SELECT id FROM guard_bounties
       WHERE guard_base_id=? AND LOWER(player_gamertag)=LOWER(?)
         AND status='active' AND expires_at>NOW()
       LIMIT 1`,
      [base.id,player]
    );

    if(existing.length){
      await db.query(
        `UPDATE guard_bounties
         SET reason=?,expires_at=DATE_ADD(NOW(),INTERVAL ? DAY)
         WHERE id=?`,
        [reason,days,existing[0].id]
      );
    }else{
      await db.query(
        `INSERT INTO guard_bounties
         (guard_base_id,player_gamertag,reason,status,expires_at)
         VALUES (?,?,?,'active',DATE_ADD(NOW(),INTERVAL ? DAY))`,
        [base.id,player,reason,days]
      );
    }

    await this.logIncident(base,event,player,reason,"bounty");
    await this.badPlayerTracking(player,
      fieldPost("🎯 **T.O.W.L BOUNTY ACTIVE**",[
        `**Target:** ${player}`,
        `**Reason:** ${shownReason}`,
        `**Expires:** ${nzDateTime(Date.now()+days*DAY_MS)}`,
        "**Tracking:** Live ping posts on T.O.W.L Operations Map",
        "**Protected Base:** Hidden"
      ])
    );
    await this.alert(
      fieldPost("🎯 **GUARD BOUNTY ISSUED**",[
        `**Target:** ${player}`,
        `**Protected Base:** ${base.name}`,
        `**Reason:** ${shownReason}`,
        "**Base Location:** Hidden"
      ])
    );
  }

  async addBanRequest(player,base,reason,event){
    const shownReason=publicReason(reason);
    const [duplicate]=await db.query(
      `SELECT id,status
       FROM guard_ban_requests
       WHERE guard_base_id=?
         AND LOWER(player_gamertag)=LOWER(?)
         AND reason=?
         AND created_at>=DATE_SUB(NOW(),INTERVAL ? MINUTE)
       ORDER BY id DESC
       LIMIT 1`,
      [base.id,player,reason,BAN_DUPLICATE_WINDOW_MINUTES]
    );
    if(duplicate.length){
      await this.logIncident(
        base,
        event,
        player,
        `${reason} (duplicate Guard ban trigger ignored; existing request #${duplicate[0].id} is ${duplicate[0].status})`,
        "ignored"
      );
      return;
    }

    const [result]=await db.query(
      `INSERT INTO guard_ban_requests
       (guard_base_id,player_gamertag,reason,status,nitrado_sync_status)
       VALUES (?,?,?,'pending','pending')`,
      [base.id,player,reason]
    );

    await this.logIncident(base,event,player,reason,"ban_request");

    const [rules]=await db.query(
      `SELECT auto_ban_enabled FROM guard_rule_sets WHERE rule_key=? LIMIT 1`,
      [base.rule_key]
    );
    const autoBan=String(process.env.GUARD_AUTO_BAN_ENABLED||"true").toLowerCase()==="true"
      && Number(rules[0]?.auto_ban_enabled||0)===1;

    if(autoBan){
      await this.syncAutomaticBan(result.insertId,player,base,reason);
    }else{
      await this.alert(
        fieldPost("⚠️ **GUARD BAN REVIEW NEEDED**",[
          `**Player:** ${player}`,
          `**Protected Base:** ${base.name}`,
          `**Reason:** ${shownReason}`,
          "**Base Location:** Hidden"
        ])
      );
    }
  }

  async syncAutomaticBan(requestId,player,base,reason){
    const shownReason=publicReason(reason);
    const [syncResult]=await db.query(
      `INSERT INTO guard_nitrado_ban_sync
       (player_gamertag,guard_ban_request_id,action,status)
       VALUES (?,?,'add','pending')`,
      [player,requestId]
    );

    try{
      const result=await syncGamertag(player,"add");

      await db.query(
        `UPDATE guard_nitrado_ban_sync
         SET remote_path=?,status='synced',response_json=?,completed_at=NOW()
         WHERE id=?`,
        [result.remotePath,JSON.stringify(result),syncResult.insertId]
      );
      await db.query(
        `UPDATE guard_ban_requests
         SET status='approved',nitrado_sync_status='synced',
             nitrado_synced_at=NOW(),nitrado_error=NULL
         WHERE id=?`,
        [requestId]
      );

      await this.alert(
        fieldPost("⛔ **T.O.W.L AUTO-BAN SYNCED**",[
          `**Player:** ${player}`,
          `**Reason:** ${shownReason}`,
          `**Nitrado List:** ${result.remotePath}`,
          "**Protected Base:** Hidden"
        ])
      );
      await this.badPlayerTracking(player,
        fieldPost("⛔ **BAD PLAYER TRACKING // AUTO-BAN**",[
          `**Player:** ${player}`,
          `**Reason:** ${shownReason}`,
          `**Nitrado List:** ${result.remotePath}`,
          `**DM Notice:** ${await this.dmBanNotice(player,shownReason) ? "Sent" : "Not sent - player is not linked or DMs are closed"}`
        ])
      );
    }catch(error){
      await db.query(
        `UPDATE guard_nitrado_ban_sync
         SET status='failed',error_message=?,completed_at=NOW()
         WHERE id=?`,
        [String(error.message||error).slice(0,2000),syncResult.insertId]
      );
      await db.query(
        `UPDATE guard_ban_requests
         SET nitrado_sync_status='failed',nitrado_error=?
         WHERE id=?`,
        [String(error.message||error).slice(0,2000),requestId]
      );

      await this.alert(
        fieldPost("🚨 **AUTO-BAN FAILED // ADMIN ACTION REQUIRED**",[
          `**Player:** ${player}`,
          `**Reason:** ${shownReason}`,
          `**Error:** ${error.message}`,
          "**Protected Base:** Hidden"
        ])
      );
    }
  }

  async processPendingBanSyncs(){
    if(Date.now()-this.lastBanSyncCheck<60000)return;
    this.lastBanSyncCheck=Date.now();
    const [rows]=await db.query(
      `SELECT s.*,br.reason
       FROM guard_nitrado_ban_sync s
       JOIN guard_ban_requests br ON br.id=s.guard_ban_request_id
       WHERE s.status='pending' AND s.action IN ('add','remove')
       ORDER BY s.requested_at
       LIMIT 5`
    );
    for(const row of rows){
      const shownReason=publicReason(row.reason||"Admin approved");
      try{
        const result=await syncGamertag(row.player_gamertag,row.action);
        await db.query(
          `UPDATE guard_nitrado_ban_sync
           SET remote_path=?,status='synced',response_json=?,completed_at=NOW()
           WHERE id=?`,
          [result.remotePath,JSON.stringify(result),row.id]
        );
        await db.query(
          `UPDATE guard_ban_requests
           SET nitrado_sync_status=?,nitrado_synced_at=NOW(),nitrado_error=NULL
           WHERE id=?`,
          ["synced",row.guard_ban_request_id]
        );
        await this.alert(
          fieldPost(row.action==="remove"?"✅ **NITRADO BAN REMOVED**":"⛔ **MANUAL BAN SYNCED**",[
            `**Player:** ${row.player_gamertag}`,
            `**Reason:** ${shownReason}`,
            `**Nitrado List:** ${result.remotePath}`
          ])
        );
        if(row.action!=="remove"){
          await this.badPlayerTracking(row.player_gamertag,
            fieldPost("⛔ **BAD PLAYER TRACKING // ADMIN BAN**",[
              `**Player:** ${row.player_gamertag}`,
              `**Reason:** ${shownReason}`,
              `**Nitrado List:** ${result.remotePath}`,
              `**DM Notice:** ${await this.dmBanNotice(row.player_gamertag,shownReason) ? "Sent" : "Not sent - player is not linked or DMs are closed"}`
            ])
          );
        }
      }catch(error){
        await db.query(
          `UPDATE guard_nitrado_ban_sync
           SET status='failed',error_message=?,completed_at=NOW()
           WHERE id=?`,
          [String(error.message||error).slice(0,2000),row.id]
        );
        await db.query(
          `UPDATE guard_ban_requests
           SET nitrado_sync_status='failed',nitrado_error=?
           WHERE id=?`,
          [String(error.message||error).slice(0,2000),row.guard_ban_request_id]
        );
        await this.alert(
          fieldPost("🚨 **MANUAL BAN SYNC FAILED**",[
            `**Player:** ${row.player_gamertag}`,
            `**Error:** ${error.message}`
          ])
        );
        await this.badPlayerTracking(row.player_gamertag,
          fieldPost("🚨 **BAD PLAYER TRACKING // BAN SYNC FAILED**",[
            `**Player:** ${row.player_gamertag}`,
            `**Error:** ${error.message}`
          ])
        );
      }
    }
  }

  async expireBounties(){
    await db.query(
      `UPDATE guard_bounties
       SET status='expired',resolved_at=NOW()
       WHERE status='active' AND expires_at<=NOW()`
    );
  }

  async reportBountySighting(event){
    const key=String(event.player||"").toLowerCase();
    const last=this.lastBountySightings.get(key)||0;
    if(Date.now()-last<300000)return;

    const [rows]=await db.query(
      `SELECT b.*,gb.name AS base_name,r.public_bounty_tracking,
              r.public_location_max_age_minutes
       FROM guard_bounties b
       LEFT JOIN guard_bases gb ON gb.id=b.guard_base_id
       LEFT JOIN guard_rule_sets r ON r.rule_key=gb.rule_key
       WHERE LOWER(b.player_gamertag)=LOWER(?)
         AND b.status='active' AND b.expires_at>NOW()`,
      [event.player]
    );

    if(!rows.length)return;
    this.lastBountySightings.set(key,Date.now());

    for(const bounty of rows){
      const shownReason=publicReason(bounty.reason);
      if(Number(bounty.public_bounty_tracking)!==0){
        const mapKey=await this.activeMap();
        const maxAge=Math.max(1,Number(bounty.public_location_max_age_minutes||10));
        await db.query(
          `INSERT INTO guard_bounty_locations
           (guard_bounty_id,player_gamertag,map_key,world_x,world_y,world_z,
            observed_at,expires_at,source_event)
           VALUES (?,?,?,?,?,?,NOW(),DATE_ADD(NOW(),INTERVAL ? MINUTE),'position')
           ON DUPLICATE KEY UPDATE
             player_gamertag=VALUES(player_gamertag),
             map_key=VALUES(map_key),
             world_x=VALUES(world_x),
             world_y=VALUES(world_y),
             world_z=VALUES(world_z),
             observed_at=NOW(),
             expires_at=DATE_ADD(NOW(),INTERVAL ? MINUTE),
             source_event='position'`,
          [bounty.id,event.player,mapKey,event.x,event.y,event.z??null,maxAge,maxAge]
        );
      }

      await this.alert(
        fieldPost("🎯 **BOUNTY TARGET SEEN**",[
          `**Target:** ${event.player}`,
          `**Reason:** ${shownReason}`,
          "**Tracking:** Live ping posted on T.O.W.L Operations Map",
          `**Expires:** ${nzDateTime(bounty.expires_at)}`,
          "**Protected Base:** Hidden"
        ])
      );
      await this.badPlayerTracking(event.player,
        fieldPost("🎯 **BAD PLAYER TRACKING // LIVE BOUNTY PING**",[
          `**Target:** ${event.player}`,
          `**Reason:** ${shownReason}`,
          `**Expires:** ${nzDateTime(bounty.expires_at)}`,
          `**Observed:** ${nzDateTime()}`,
          "**Tracking:** T.O.W.L Operations Map",
          "**Protected Base:** Hidden"
        ])
      );

      await this.publicBountyAlert(
        fieldPost("🎯 **T.O.W.L BOUNTY LOCATED**",[
          `**Target:** ${event.player}`,
          "**Live Ping:** T.O.W.L Operations Map",
          `**Reason:** ${shownReason}`,
          `**Last Observed:** <t:${Math.floor(Date.now()/1000)}:R>`,
          "**Protected Base:** Never shown"
        ])
      );
    }
  }

  async publicBountyAlert(message){
    const channelId=process.env.GUARD_PUBLIC_BOUNTY_CHANNEL_ID;
    if(!this.client||!channelId)return;
    const channel=await this.client.channels.fetch(channelId).catch(()=>null);
    await channel?.send(publicMessage(message)).catch(()=>{});
  }

  trackingKey(player){
    return `bad-player:${String(player||"unknown").trim().toLowerCase()}`;
  }

  async badPlayerTracking(player,message){
    if(!this.client||!this.badPlayerTrackingChannelId)return;
    const cleanPlayer=cleanGt(player)||"Unknown";
    const trackingKey=this.trackingKey(cleanPlayer);
    const content=publicMessage(message);
    const channel=await this.client.channels.fetch(this.badPlayerTrackingChannelId).catch(()=>null);
    if(!channel)return;

    const [rows]=await db.query(
      "SELECT message_id,channel_id FROM discord_live_tracking_messages WHERE tracking_key=? LIMIT 1",
      [trackingKey]
    ).catch(()=>[[]]);

    if(rows.length){
      const existing=await channel.messages.fetch(rows[0].message_id).catch(()=>null);
      if(existing){
        await existing.edit(content).catch(()=>null);
        await db.query(
          "UPDATE discord_live_tracking_messages SET channel_id=?,last_content=?,updated_at=NOW() WHERE tracking_key=?",
          [this.badPlayerTrackingChannelId,content,trackingKey]
        ).catch(()=>{});
        return;
      }
    }

    const sent=await channel.send(content).catch(()=>null);
    if(!sent)return;
    await db.query(
      `INSERT INTO discord_live_tracking_messages
       (tracking_key,player_gamertag,channel_id,message_id,last_content)
       VALUES (?,?,?,?,?)
       ON DUPLICATE KEY UPDATE
         player_gamertag=VALUES(player_gamertag),
         channel_id=VALUES(channel_id),
         message_id=VALUES(message_id),
         last_content=VALUES(last_content),
         updated_at=NOW()`,
      [trackingKey,cleanPlayer,this.badPlayerTrackingChannelId,sent.id,content]
    ).catch(()=>{});
  }

  async uselessPlayerRecord({incidentId,player,base,event,reason,action}){
    if(!this.client||!this.uselessPlayersChannelId)return;
    const duplicateKey=[
      cleanGt(player).toLowerCase(),
      base?.id||"none",
      event?.type||"unknown",
      stripLocationDetails(reason||"")
    ].join("|");
    const lastPost=this.recentRuleBreakPosts.get(duplicateKey)||0;
    if(Date.now()-lastPost<10*60*1000)return;
    this.recentRuleBreakPosts.set(duplicateKey,Date.now());
    const channel=await this.client.channels.fetch(this.uselessPlayersChannelId).catch(()=>null);
    if(!channel)return;
    const details=[
      `**Player:** ${cleanGt(player)||"Unknown"}`,
      `**Action:** ${stripLocationDetails(action||"logged")}`,
      `**Event:** ${stripLocationDetails(event?.type||"unknown")}`,
      `**Reason:** ${stripLocationDetails(reason||"Rule triggered")}`,
      event?.object ? `**Object:** ${stripLocationDetails(event.object)}` : null,
      event?.flag ? `**Flag:** ${stripLocationDetails(event.flag)}` : null,
      event?.victim ? `**Target:** ${stripLocationDetails(event.victim)}` : null,
      base?.name ? `**Protected Base:** ${stripLocationDetails(base.name)}` : null,
      base?.map_key ? `**Map:** ${stripLocationDetails(base.map_key)}` : null,
      `**Incident ID:** ${incidentId}`,
      `**Recorded:** ${nzDateTime()}`,
      "**Location:** Hidden"
    ];
    await channel.send(fieldPost("T.O.W.L RULE BREAK RECORD",details)).catch(()=>{});
  }

  async dmBanNotice(gamertag,reason){
    if(!this.client)return false;
    const shownReason=publicReason(reason);
    const linked=await this.linkedPlayer(gamertag).catch(()=>null);
    if(!linked?.discord_id)return false;
    const user=await this.client.users.fetch(linked.discord_id).catch(()=>null);
    if(!user)return false;
    try{
      await user.send(
        [
          "⛔ **T.O.W.L GUARD NOTICE // SERVER BAN**",
          "━━━━━━━━━━━━━━━━━━━━",
          "",
          `**Gamertag:** ${gamertag}`,
          `**Reason:** ${shownReason}`,
          "",
          "This action was taken because a ban-level server rule was triggered or approved by admin review.",
          "Appeals need clip, screenshot, or clear context sent to the admin team."
        ].join("\n")
      );
      return true;
    }catch(error){
      return false;
    }
  }

  async alert(message){
    if(!this.client||!this.alertChannelId)return;
    const channel=await this.client.channels.fetch(this.alertChannelId).catch(()=>null);
    await channel?.send(publicMessage(message)).catch(()=>{});
  }
}

module.exports=new GuardService();
