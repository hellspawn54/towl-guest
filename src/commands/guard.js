const {
  SlashCommandBuilder,
  PermissionFlagsBits
}=require("discord.js");
const db=require("../database.js");
const {normalizeGamertag,normalizeMapKey,sqlNormalizeGamertag}=require("../guard/guardIdentity.js");
const {activeBaseMembershipForPlayer}=require("../guard/guardBaseChecks.js");

function isBaseOwner(base,discordId,requesterGamertag){
  if(!base||!discordId||!requesterGamertag)return false;

  const requesterKey=normalizeGamertag(requesterGamertag);
  const ownerKey=normalizeGamertag(base.owner_gamertag);
  if(!requesterKey||!ownerKey||requesterKey!==ownerKey)return false;

  const ownerDiscordId=String(base.owner_discord_id||"").trim();
  return Boolean(ownerDiscordId)&&ownerDiscordId===String(discordId);
}

module.exports={
  data:new SlashCommandBuilder()
    .setName("guard")
    .setDescription("T.O.W.L Guard base and protection controls")
    .addSubcommand(s=>s.setName("bases").setDescription("List protected bases you belong to"))
    .addSubcommand(s=>s.setName("allow").setDescription("Allow a player at your protected base")
      .addStringOption(o=>o.setName("base").setDescription("Base name").setRequired(true))
      .addStringOption(o=>o.setName("gamertag").setDescription("Xbox gamertag").setRequired(true)))
    .addSubcommand(s=>s.setName("remove").setDescription("Remove a player from your protected base")
      .addStringOption(o=>o.setName("base").setDescription("Base name").setRequired(true))
      .addStringOption(o=>o.setName("gamertag").setDescription("Xbox gamertag").setRequired(true)))
    .addSubcommand(s=>s.setName("rename").setDescription("Rename your protected base")
      .addStringOption(o=>o.setName("base").setDescription("Current base name").setRequired(true))
      .addStringOption(o=>o.setName("name").setDescription("New base name").setRequired(true)))
    .addSubcommand(s=>s.setName("bounties").setDescription("List active Guard bounties"))
    .addSubcommand(s=>s.setName("pardon").setDescription("Admin: pardon a player")
      .addStringOption(o=>o.setName("gamertag").setDescription("Xbox gamertag").setRequired(true))),

  async execute(interaction){
    const sub=interaction.options.getSubcommand();
    const discordId=interaction.user.id;

    const [players]=await db.query(
      "SELECT xbox_gamertag FROM players WHERE discord_id=? LIMIT 1",
      [discordId]
    );
    const requester=players[0]?.xbox_gamertag||null;

    if(sub==="bounties"){
      const [rows]=await db.query(
        `SELECT b.player_gamertag,b.reason,b.expires_at,gb.name AS base_name
         FROM guard_bounties b
         LEFT JOIN guard_bases gb ON gb.id=b.guard_base_id
         WHERE b.status='active' AND b.expires_at>NOW()
         ORDER BY b.expires_at`
      );
      const lines=rows.map(r=>`${r.player_gamertag} | ${r.base_name||"Unknown"} | ${r.reason} | expires ${new Date(r.expires_at).toLocaleString("en-NZ")}`);
      return interaction.reply({content:lines.length?`\`\`\`text\n${lines.join("\n")}\n\`\`\``:"No active Guard bounties.",flags: 64});
    }

    if(sub==="pardon"){
      if(!interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)){
        return interaction.reply({content:"Only Discord administrators can pardon Guard records.",flags: 64});
      }
      const gt=interaction.options.getString("gamertag");
      const [bounties]=await db.query(
        `UPDATE guard_bounties SET status='pardoned',resolved_at=NOW(),resolved_by_discord_id=?
         WHERE LOWER(player_gamertag)=LOWER(?) AND status='active'`,
        [discordId,gt]
      );
      const [approvedBans]=await db.query(
        `SELECT id,player_gamertag FROM guard_ban_requests
         WHERE LOWER(player_gamertag)=LOWER(?) AND status='approved'`,
        [gt]
      );
      const [bans]=await db.query(
        `UPDATE guard_ban_requests SET status='pardoned',resolved_at=NOW(),resolved_by_discord_id=?
         WHERE LOWER(player_gamertag)=LOWER(?) AND status IN ('pending','approved')`,
        [discordId,gt]
      );
      for(const ban of approvedBans){
        await db.query(
          `INSERT INTO guard_nitrado_ban_sync
           (player_gamertag,guard_ban_request_id,action,status)
           VALUES (?,?,'remove','pending')`,
          [ban.player_gamertag,ban.id]
        );
      }
      return interaction.reply({
        content:`Pardoned **${gt}**. Bounties: ${bounties.affectedRows}; ban requests: ${bans.affectedRows}; Nitrado removals queued: ${approvedBans.length}.`,
        flags: 64
      });
    }

    if(!requester){
      return interaction.reply({content:"Link your Xbox gamertag to T.O.W.L first.",flags: 64});
    }

    const [[mapSetting] = []]=await db.query(
      "SELECT setting_value FROM server_settings WHERE setting_key='active_map' LIMIT 1"
    );
    const activeMap=normalizeMapKey(mapSetting?.setting_value||"chernarusplus");

    const [bases]=await db.query(
      `SELECT b.*
       FROM guard_bases b
       JOIN guard_base_members m ON m.guard_base_id=b.id
       WHERE ${sqlNormalizeGamertag("m.xbox_gamertag")}=?
         AND b.map_key=?
         AND b.status='active'`,
      [normalizeGamertag(requester),activeMap]
    );

    if(sub==="bases"){
      const lines=bases.map(b=>`${b.name} | owner ${b.owner_gamertag} | ${b.rule_key} | radius ${b.radius}m | X ${b.world_x}, Y ${b.world_y}`);
      return interaction.reply({content:lines.length?`\`\`\`text\n${lines.join("\n")}\n\`\`\``:"You are not on a protected Guard base.",flags: 64});
    }

    const baseName=interaction.options.getString("base")?.trim()||"";
    if(!baseName)return interaction.reply({content:"Base name cannot be empty.",flags: 64});

    const base=bases.find(b=>b.name.toLowerCase()===baseName.toLowerCase());
    if(!base)return interaction.reply({content:"That protected base was not found or you are not a member.",flags: 64});

    if(!isBaseOwner(base,discordId,requester)){
      return interaction.reply({content:"Only the base owner can change its allow list or name.",flags: 64});
    }

    if(sub==="allow"){
      const gt=interaction.options.getString("gamertag").trim();
      if(!normalizeGamertag(gt))return interaction.reply({content:"Gamertag cannot be empty.",flags: 64});
      const other=await activeBaseMembershipForPlayer(db,gt,activeMap,base.id);
      if(other)return interaction.reply({content:`${gt} already belongs to ${other.name} on ${activeMap}.`,flags: 64});

      const [linked]=await db.query(
        `SELECT discord_id FROM players WHERE ${sqlNormalizeGamertag("xbox_gamertag")}=? LIMIT 1`,
        [normalizeGamertag(gt)]
      );
      await db.query(
        `INSERT INTO guard_base_members
         (guard_base_id,discord_id,xbox_gamertag,member_role,added_by_discord_id)
         VALUES (?,?,?,'member',?)
         ON DUPLICATE KEY UPDATE discord_id=VALUES(discord_id),member_role='member'`,
        [base.id,linked[0]?.discord_id||null,gt,discordId]
      );
      return interaction.reply({content:`${gt} is now allowed at **${base.name}**.`,flags: 64});
    }

    if(sub==="remove"){
      const gt=interaction.options.getString("gamertag").trim();
      if(!normalizeGamertag(gt))return interaction.reply({content:"Gamertag cannot be empty.",flags: 64});
      if(normalizeGamertag(gt)===normalizeGamertag(base.owner_gamertag)){
        return interaction.reply({content:"The base owner cannot be removed.",flags: 64});
      }
      const [result]=await db.query(
        `DELETE FROM guard_base_members
         WHERE guard_base_id=? AND ${sqlNormalizeGamertag("xbox_gamertag")}=?`,
        [base.id,normalizeGamertag(gt)]
      );
      return interaction.reply({content:result.affectedRows?`${gt} was removed from **${base.name}**.`:`${gt} was not on that base.`,flags: 64});
    }

    if(sub==="rename"){
      const newName=interaction.options.getString("name").trim().slice(0,160);
      if(!newName)return interaction.reply({content:"New base name cannot be empty.",flags: 64});
      await db.query("UPDATE guard_bases SET name=? WHERE id=?",[newName,base.id]);
      if(base.world_entity_id){
        await db.query("UPDATE world_entities SET name=? WHERE id=?",[newName,base.world_entity_id]).catch(()=>{});
      }
      return interaction.reply({content:`Base renamed to **${newName}**.`,flags: 64});
    }
  },

  async handleButton(interaction){
    const guard=require("../guard/guardService.js");
    return guard.handleButton(interaction);
  }
};

module.exports.isBaseOwner=isBaseOwner;
