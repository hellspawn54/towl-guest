require("dotenv").config();
const { Client, GatewayIntentBits, PermissionFlagsBits } = require("discord.js");
const client = new Client({ intents:[GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers] });
client.once("clientReady", async () => {
  const guild = await client.guilds.fetch(process.env.GUILD_ID);
  const owner = await guild.fetchOwner();
  const channel = await guild.channels.fetch("1532608175327674458");
  const permissions = channel.permissionsFor(owner);
  console.log(`OWNER\t${owner.user.tag}\t${owner.id}`);
  console.log(`ACCESS\tview=${permissions?.has(PermissionFlagsBits.ViewChannel)}\tsend=${permissions?.has(PermissionFlagsBits.SendMessages)}\tadmin=${owner.permissions.has(PermissionFlagsBits.Administrator)}`);
  console.log("OVERWRITES");
  for (const row of channel.parent?.permissionOverwrites.cache.values() || []) {
    const role = guild.roles.cache.get(row.id);
    console.log(`${row.type}\t${row.id}\t${role?.name || "member/bot"}\tallow=${row.allow.bitfield}\tdeny=${row.deny.bitfield}`);
  }
  client.destroy();
});
client.login(process.env.BOT_TOKEN);
