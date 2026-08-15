const { SlashCommandBuilder, PermissionFlagsBits } = require("discord.js");
const feeds = require("../discord/feedService.js");

module.exports = {
  data: new SlashCommandBuilder().setName("setup").setDescription("Configure T.O.W.L Discord channels")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addStringOption(option => option.setName("action").setDescription("Setup action").addChoices(
      { name:"Install missing channels",value:"install" }, { name:"Repair channels and permissions",value:"repair" },
      { name:"Show status",value:"status" }, { name:"Send test embeds",value:"test" },
      { name:"Disable a feed",value:"disable" }, { name:"Enable a feed",value:"enable" },
      { name:"Reset saved IDs (deletes nothing)",value:"reset" }))
    .addStringOption(option => option.setName("channel").setDescription("Feed for enable or disable")
      .addChoices(...feeds.CHANNELS
        .filter(item => !["discord_how_to","legacy_link","legacy_useless_players","legacy_bad_player_tracking"].includes(item.key))
        .map(item => ({ name:item.name,value:item.key })))),
  async execute(interaction) {
    if (!interaction.guild) return interaction.reply({ content:"Run this inside your server.",flags:64 });
    await interaction.deferReply({ flags:64 });
    const action=interaction.options.getString("action")||"install";
    const key=interaction.options.getString("channel");
    if(["install","repair"].includes(action)){const result=await feeds.setupGuild(interaction.guild,{repair:action==="repair"});return interaction.editReply(`✅ T.O.W.L ${action} complete: **${result.channels.length}** feeds ready and **${result.guardRole.name}** secured.`);}
    if(action==="test")return interaction.editReply(`✅ Sent test embeds to **${await feeds.sendTests(interaction.guild)}** configured channels.`);
    if(action==="status"){const rows=await feeds.status(interaction.guild);return interaction.editReply(rows.map(row=>`${row.ok?"✅":"❌"} ${row.name}${row.disabled?" — disabled":row.channel?` — <#${row.channel.id}>`:" — missing"}`).join("\n").slice(0,1900));}
    if(["disable","enable"].includes(action)){if(!key)return interaction.editReply("Choose a channel feed as well.");await feeds.setSetting(interaction.guild.id,`disabled.${key}`,action==="disable"?"1":"0");return interaction.editReply(`✅ **${key}** is now ${action}d.${action==="enable"?" Run `/setup action:repair`.":""}`);}
    if(action==="reset"){await require("../database.js").query("DELETE FROM discord_feed_settings WHERE guild_id=? AND (setting_key LIKE 'channel.%' OR setting_key LIKE 'category.%')",[interaction.guild.id]);return interaction.editReply("✅ Saved channel IDs reset. No Discord channels or roles were deleted.");}
  }
};
