#!/usr/bin/env node
require("dotenv").config();
const fs=require("node:fs");
const path=require("node:path");
const db=require("../src/database.js");

async function main(){
  const sourceDir=process.argv[2]||path.join(__dirname,"..","import-data");
  const baseFile=path.join(sourceDir,"baseProtection.json");
  const linksFile=path.join(sourceDir,"linkedPlayers.json");

  const data=JSON.parse(fs.readFileSync(baseFile,"utf8"));
  const links=JSON.parse(fs.readFileSync(linksFile,"utf8")).players||{};

  for(const [gamertag,discordId] of Object.entries(links)){
    await db.query(
      `UPDATE players SET xbox_gamertag=COALESCE(xbox_gamertag,?)
       WHERE discord_id=?`,
      [gamertag,discordId]
    );
  }

  for(const legacy of data.bases||[]){
    const [ruleRows]=await db.query(
      `SELECT rule_key,default_radius FROM guard_rule_sets
       WHERE LOWER(flag_classname)=LOWER(?) LIMIT 1`,
      [legacy.flag||""]
    );
    const rule=ruleRows[0]||{rule_key:"standard",default_radius:30};
    const ownerDiscordId=links[legacy.ownerGt]||null;

    const [result]=await db.query(
      `INSERT INTO guard_bases
       (legacy_id,map_key,name,owner_discord_id,owner_gamertag,rule_key,flag_classname,
        world_x,world_y,world_z,radius,status,created_at)
       VALUES (?,'chernarusplus',?,?,?,?,?,?,?,?,?,'active',?)
       ON DUPLICATE KEY UPDATE
         name=VALUES(name),owner_discord_id=VALUES(owner_discord_id),
         owner_gamertag=VALUES(owner_gamertag),rule_key=VALUES(rule_key),
         flag_classname=VALUES(flag_classname),world_x=VALUES(world_x),
         world_y=VALUES(world_y),world_z=VALUES(world_z),radius=VALUES(radius)`,
      [
        legacy.id,legacy.name,ownerDiscordId,legacy.ownerGt,rule.rule_key,legacy.flag,
        legacy.x,legacy.y,legacy.z,legacy.radius||rule.default_radius,
        legacy.createdAt?new Date(legacy.createdAt):new Date()
      ]
    );

    let baseId=result.insertId;
    if(!baseId){
      const [rows]=await db.query("SELECT id FROM guard_bases WHERE legacy_id=? LIMIT 1",[legacy.id]);
      baseId=rows[0].id;
    }

    for(const gt of legacy.allowList||[legacy.ownerGt]){
      const discordId=links[gt]||null;
      await db.query(
        `INSERT INTO guard_base_members
         (guard_base_id,discord_id,xbox_gamertag,member_role,added_by_discord_id)
         VALUES (?,?,?, ?,?)
         ON DUPLICATE KEY UPDATE discord_id=VALUES(discord_id),member_role=VALUES(member_role)`,
        [baseId,discordId,gt,gt.toLowerCase()===legacy.ownerGt.toLowerCase()?"owner":"member",ownerDiscordId]
      );
    }

    if(legacy.babyDeerProtection?.startedAt){
      await db.query(
        `INSERT INTO guard_protection_periods
         (guard_base_id,rule_key,started_at,expires_at,expired_at,cooldown_until,status)
         SELECT ?,?,?,?,?,?,?
         WHERE NOT EXISTS (
           SELECT 1 FROM guard_protection_periods
           WHERE guard_base_id=? AND started_at=?
         )`,
        [
          baseId,rule.rule_key,new Date(legacy.babyDeerProtection.startedAt),
          legacy.babyDeerProtection.expiresAt?new Date(legacy.babyDeerProtection.expiresAt):null,
          legacy.babyDeerProtection.expiredAt?new Date(legacy.babyDeerProtection.expiredAt):null,
          legacy.babyDeerProtection.cooldownUntil?new Date(legacy.babyDeerProtection.cooldownUntil):null,
          legacy.babyDeerProtection.expired?"expired":"active",
          baseId,new Date(legacy.babyDeerProtection.startedAt)
        ]
      );
    }

    console.log(`[GUARD IMPORT] ${legacy.name} imported as base ${baseId}`);
  }

  for(const bounty of data.bounties||[]){
    const [bases]=await db.query("SELECT id FROM guard_bases WHERE legacy_id=? LIMIT 1",[bounty.baseId]);
    await db.query(
      `INSERT INTO guard_bounties
       (guard_base_id,player_gamertag,reason,status,created_at,expires_at)
       VALUES (?,?,?,'active',?,?)`,
      [
        bases[0]?.id||null,bounty.player,bounty.reason,
        new Date(bounty.createdAt),new Date(bounty.expiresAt)
      ]
    );
  }

  for(const request of data.banRequests||[]){
    const [bases]=await db.query("SELECT id FROM guard_bases WHERE legacy_id=? LIMIT 1",[request.baseId]);
    await db.query(
      `INSERT INTO guard_ban_requests
       (guard_base_id,player_gamertag,reason,status,created_at)
       VALUES (?,?,?,'pending',?)`,
      [bases[0]?.id||null,request.player,request.reason,new Date(request.createdAt)]
    );
  }

  console.log("[GUARD IMPORT] Complete.");
  await db.end();
}

main().catch(error=>{
  console.error("[GUARD IMPORT]",error);
  process.exit(1);
});
