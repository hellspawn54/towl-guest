require("dotenv").config();
const { Client, GatewayIntentBits } = require("discord.js");
const feeds = require("../src/discord/feedService.js");
const client = new Client({ intents:[GatewayIntentBits.Guilds] });
client.once("clientReady", async () => {
  try {
    feeds.setClient(client);
    const guild = await client.guilds.fetch(process.env.GUILD_ID);
    await feeds.setupGuild(guild, { repair:true });
    console.log("T.O.W.L Admin owner access repaired.");
  } finally {
    client.destroy();
    setTimeout(() => process.exit(0), 250);
  }
});
client.login(process.env.BOT_TOKEN);
