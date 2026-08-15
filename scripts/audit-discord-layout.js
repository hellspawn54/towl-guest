require("dotenv").config();
const { Client, GatewayIntentBits, ChannelType } = require("discord.js");

const client = new Client({ intents: [GatewayIntentBits.Guilds] });
client.once("clientReady", async () => {
  const guild = await client.guilds.fetch(process.env.GUILD_ID);
  const channels = await guild.channels.fetch();
  const categories = [...channels.values()]
    .filter(channel => channel.type === ChannelType.GuildCategory)
    .sort((a, b) => a.position - b.position);
  for (const category of categories) {
    console.log(`CATEGORY\t${category.id}\t${category.name}`);
    [...channels.values()]
      .filter(channel => channel.parentId === category.id)
      .sort((a, b) => a.position - b.position)
      .forEach(channel => console.log(`CHANNEL\t${channel.id}\t${channel.name}`));
  }
  [...channels.values()]
    .filter(channel => !channel.parentId && channel.type !== ChannelType.GuildCategory)
    .forEach(channel => console.log(`UNFILED\t${channel.id}\t${channel.name}`));
  client.destroy();
});
client.login(process.env.BOT_TOKEN);
