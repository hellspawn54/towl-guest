require("dotenv").config();
const { Client, GatewayIntentBits } = require("discord.js");
const feeds = require("../src/discord/feedService.js");

const OBSOLETE_TOWL_CHANNEL_IDS = [
  "1513002055596249088", "1528125233557405697", "1528243702714339449",
  "1528246777051086918", "1528716572951314432", "1528714159317979328",
  "1498976219214123039", "1498977564142735420", "1498977726630072352",
  "1498977815092269086", "1498977988287402034", "1498978561430786079",
  "1498983205636804629", "1498984127007817871", "1499003713212121088",
  "1517701634732593202"
];
const OLD_TOWL_CATEGORY_ID = "1528124498774331413";
const PRESERVED_IDS = new Set([
  "1528125583232471192", // link
  "1531936723817201714", // usless players (existing spelling)
  "1528724082068164610"  // bad player tracking
]);

const client = new Client({ intents:[GatewayIntentBits.Guilds] });
client.once("clientReady", async () => {
  try {
    feeds.setClient(client);
    const guild = await client.guilds.fetch(process.env.GUILD_ID);
    const result = await feeds.setupGuild(guild, { repair:true });
    console.log(`SETUP\t${result.channels.length}`);
    for (const id of OBSOLETE_TOWL_CHANNEL_IDS) {
      if (PRESERVED_IDS.has(id)) continue;
      const channel = await guild.channels.fetch(id).catch(() => null);
      if (!channel) continue;
      console.log(`DELETE\t${channel.id}\t${channel.name}`);
      await channel.delete("Replaced by the managed T.O.W.L Discord feed system");
    }
    const oldCategory = await guild.channels.fetch(OLD_TOWL_CATEGORY_ID).catch(() => null);
    if (oldCategory && oldCategory.children.cache.size === 0) {
      console.log(`DELETE_CATEGORY\t${oldCategory.id}\t${oldCategory.name}`);
      await oldCategory.delete("Obsolete T.O.W.L category replaced by managed categories");
    }
  } catch (error) {
    console.error("LAYOUT_FAILED", error);
    process.exitCode = 1;
  } finally {
    client.destroy();
    setTimeout(() => process.exit(process.exitCode || 0), 250);
  }
});
client.login(process.env.BOT_TOKEN);
