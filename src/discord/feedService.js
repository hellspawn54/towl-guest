const { ChannelType, EmbedBuilder, PermissionFlagsBits } = require("discord.js");
const db = require("../database.js");

const CATEGORIES = [
  ["live", "📡 T.O.W.L LIVE", "public"],
  ["players", "🦉 T.O.W.L PLAYERS", "public"],
  ["guard", "🛡️ T.O.W.L GUARD", "guard"],
  ["admin", "⚙️ T.O.W.L ADMIN", "admin"]
].map(([key, name, access]) => ({ key, name, access }));

const CHANNELS = [
  ["discord_how_to", "📖・how-to-use-towl", "live"], ["legacy_link", "🛜-link", "live"],
  ["legacy_useless_players", "🤬-usless-players", "live"], ["legacy_bad_player_tracking", "🖕-bad-player-tracking", "live"],
  ["server_status", "📢・server-status", "live"], ["connections", "🟢・arrivals-departures", "live"],
  ["killfeed", "💀・killfeed", "live"], ["combat", "🩸・combat-feed", "live"],
  ["survival", "🐺・survival-feed", "live"], ["building", "🔨・build-feed", "live"],
  ["bot_commands", "📋・bot-commands", "players"], ["achievements", "🏆・achievements", "players"],
  ["leaderboards", "📊・leaderboards", "players"], ["guard_alerts", "🚨・guard-alerts", "guard"],
  ["guard_combat", "🎯・guard-combat", "guard"], ["guard_building", "🏗️・guard-building", "guard"],
  ["guard_locations", "📍・guard-locations", "guard"], ["guard_chat", "💬・guard-chat", "guard"],
  ["player_reports", "📨・player-reports", "guard"], ["guard_sessions", "🚪・guard-sessions", "guard"],
  ["admin_commands", "🛠️・admin-commands", "admin"], ["admin_actions", "📜・admin-actions", "admin"],
  ["nitrado_status", "📡・nitrado-status", "admin"], ["towl_logs", "🧾・towl-logs", "admin"],
  ["towl_errors", "❌・towl-errors", "admin"], ["restart_watch", "🔄・restart-watch", "admin"],
  ["backup_status", "💾・backup-status", "admin"]
].map(([key, name, category]) => ({ key, name, category }));

const TONES = new Set(["clean", "mature", "unhinged"]);
let client;
let schemaPromise;

function setClient(value) { client = value; }
async function schema() {
  if (!schemaPromise) schemaPromise = db.query(`CREATE TABLE IF NOT EXISTS discord_feed_settings (
    guild_id VARCHAR(32) NOT NULL, setting_key VARCHAR(80) NOT NULL, setting_value TEXT NULL,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (guild_id, setting_key))`).catch(error => { schemaPromise = null; throw error; });
  return schemaPromise;
}
async function getSetting(guildId, key, fallback = null) {
  await schema();
  const [rows] = await db.query("SELECT setting_value FROM discord_feed_settings WHERE guild_id=? AND setting_key=?", [guildId, key]);
  return rows.length ? rows[0].setting_value : fallback;
}
async function setSetting(guildId, key, value) {
  await schema();
  await db.query(`INSERT INTO discord_feed_settings (guild_id,setting_key,setting_value) VALUES (?,?,?)
    ON DUPLICATE KEY UPDATE setting_value=VALUES(setting_value)`, [guildId, key, String(value)]);
}
function permissions(guild, access, guardRole) {
  const rows = [{ id: guild.roles.everyone.id, allow: access === "public" ? [PermissionFlagsBits.ViewChannel] : [], deny: access === "public" ? [] : [PermissionFlagsBits.ViewChannel] }];
  if (access === "guard") rows.push({ id: guardRole.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory] });
  if (access === "admin" && guild.ownerId) rows.push({ id: guild.ownerId, type:1, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.EmbedLinks] });
  if (guild.members.me) rows.push({ id: guild.members.me.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks, PermissionFlagsBits.ManageChannels] });
  return rows;
}
async function find(guild, id, name, type) {
  const byId = id && (guild.channels.cache.get(id) || await guild.channels.fetch(id).catch(() => null));
  return byId?.type === type ? byId : guild.channels.cache.find(item => item.type === type && item.name === name);
}
async function setupGuild(guild, { repair = false } = {}) {
  await guild.channels.fetch(); await guild.roles.fetch();
  let guardRole = guild.roles.cache.find(role => role.name === "T.O.W.L Guard");
  if (!guardRole) guardRole = await guild.roles.create({ name: "T.O.W.L Guard", color: 0xb9473e, reason: "T.O.W.L setup" });
  await setSetting(guild.id, "role.guard", guardRole.id);
  const categories = new Map();
  for (const item of CATEGORIES) {
    let category = await find(guild, await getSetting(guild.id, `category.${item.key}`), item.name, ChannelType.GuildCategory);
    if (!category) category = await guild.channels.create({ name: item.name, type: ChannelType.GuildCategory, permissionOverwrites: permissions(guild, item.access, guardRole), reason: "T.O.W.L setup" });
    else if (repair) await category.permissionOverwrites.set(permissions(guild, item.access, guardRole), "T.O.W.L permission repair");
    categories.set(item.key, category); await setSetting(guild.id, `category.${item.key}`, category.id);
  }
  const channels = [];
  for (const item of CHANNELS) {
    if (await getSetting(guild.id, `disabled.${item.key}`, "0") === "1") continue;
    const parent = categories.get(item.category);
    let channel = await find(guild, await getSetting(guild.id, `channel.${item.key}`), item.name, ChannelType.GuildText);
    if (!channel) channel = await guild.channels.create({ name: item.name, type: ChannelType.GuildText, parent: parent.id, reason: "T.O.W.L setup" });
    else if (repair && channel.parentId !== parent.id) await channel.setParent(parent.id, { lockPermissions: true, reason: "T.O.W.L repair" });
    await setSetting(guild.id, `channel.${item.key}`, channel.id); channels.push({ ...item, channel });
  }
  const howTo = channels.find(item => item.key === "discord_how_to")?.channel;
  if (howTo) {
    await howTo.setPosition(0).catch(() => {});
    await publishHowTo(guild, howTo);
  }
  return { guardRole, channels };
}
async function publishHowTo(guild, channel) {
  const oldId = await getSetting(guild.id, "message.discord_how_to");
  const embed = new EmbedBuilder()
    .setColor(0xd46b35)
    .setTitle("🦉 HOW TO USE T.O.W.L")
    .setDescription(
      "T.O.W.L connects this Discord server to the DayZ server, Guard, activity feeds, quests, trader tools and the web panel.\n\n" +
      "**Start here**\n" +
      "1. Use `/link` in the link channel to connect Discord to your Xbox gamertag.\n" +
      "2. Open the panel: **https://panel.towldayz.com**\n" +
      "3. Sign in with the Discord account you linked.\n" +
      "4. Use `/help` to see available quick commands.\n\n" +
      "**Feed privacy**\nPublic feeds show activity without coordinates. Exact locations and investigation records stay inside Guard/Admin channels."
    )
    .addFields(
      { name:"Quick commands",value:"`/link` · `/help` · `/shopspawn` · `/tokens` · `/report` · `/card`",inline:false },
      { name:"Phone install",value:"Open the panel in Safari or Chrome, then choose **Add to Home Screen** or **Install app**.",inline:false }
    )
    .setFooter({ text:"T.O.W.L • Survive. Build. Explore. Live." })
    .setTimestamp();
  let message = oldId ? await channel.messages.fetch(oldId).catch(() => null) : null;
  if (message) await message.edit({ embeds:[embed] });
  else {
    message = await channel.send({ embeds:[embed] });
    await message.pin("T.O.W.L Discord how-to").catch(() => {});
    await setSetting(guild.id, "message.discord_how_to", message.id);
  }
}
async function configuredChannel(guild, key) {
  if (!guild || await getSetting(guild.id, `disabled.${key}`, "0") === "1") return null;
  const id = await getSetting(guild.id, `channel.${key}`);
  return id ? guild.channels.cache.get(id) || await guild.channels.fetch(id).catch(() => null) : null;
}
async function send(guild, key, payload) {
  const channel = await configuredChannel(guild, key);
  if (!channel?.isTextBased()) return false;
  await channel.send(payload); return true;
}
async function toneFor(guild) {
  const tone = await getSetting(guild.id, "tone", "mature");
  return TONES.has(tone) ? tone : "mature";
}
function pos(source) {
  return source && Number.isFinite(Number(source.x)) && Number.isFinite(Number(source.y))
    ? `${Number(source.x).toFixed(1)}, ${Number(source.y).toFixed(1)}` : "Unknown";
}
function punchline(tone, type, player) {
  const lines = {
    clean: { connect:"A survivor has joined the server.",disconnect:"The survivor has left the server.",kill:"Another survivor returns to the coast.",hit:"Combat damage recorded.",unconscious:"They are down, but not out.",conscious:"The survivor is back on their feet.",death:"The wasteland claims another survivor.",suicide:"A self-inflicted death was recorded.",bledOut:"Medical supplies arrived too late.",build:"Construction activity recorded.",placement:"An item was placed.",dismantle:"A structure was dismantled." },
    mature: { connect:"Another poor bastard with confidence and no bandages.",disconnect:"Either a tactical retreat or the Wi-Fi gave up.",kill:`${player || "Their"} application to remain alive has been declined.`,hit:"That definitely bloody hurt.",unconscious:"The paperwork has been prepared.",conscious:"Death checked the paperwork and sent it back.",death:"The wasteland remains undefeated.",suicide:"The investigation was extremely short.",bledOut:"Bandages were apparently too mainstream.",build:"Planning permission: absolutely bloody not.",placement:"Someone is about to have a terrible afternoon.",dismantle:"Open-plan living has gone too bloody far." },
    unhinged: { connect:"Fresh meat has entered the wasteland.",disconnect:"Fuck this, apparently they’re out.",kill:`${player || "Their"} application to remain alive has been fucking declined.`,hit:"That definitely fucking hurt.",unconscious:"Horizontal and fucked.",conscious:"The bastard lives.",death:"The wasteland remains undefeated.",suicide:"No suspects are being sought.",bledOut:"Bandages were apparently too mainstream.",build:"Planning permission: absolutely fucking not.",placement:"Someone’s ankles are fucked.",dismantle:"Open-plan living has gone too bloody far." }
  };
  return lines[tone]?.[type] || "T.O.W.L recorded the event.";
}
async function eventEmbed(guild, type, event, { privateRecord = false, fallbackPosition = null } = {}) {
  const tone = await toneFor(guild);
  const titles = { connect:"🟢 FRESH MEAT ARRIVED",disconnect:"🚪 SURVIVOR DISCONNECTED",kill:privateRecord?"🎯 PLAYER ELIMINATED — FULL RECORD":"💀 BACK TO THE COAST",hit:privateRecord?"🩸 PLAYER DAMAGE — FULL RECORD":"🩸 COMBAT DAMAGE",unconscious:"💤 SURVIVOR UNCONSCIOUS",conscious:"💡 SURVIVOR RECOVERED",death:"🐺 WASTELAND CASUALTY",suicide:"🪦 SELF-SERVICE RESPAWN",bledOut:"🩸 RAN OUT OF THE RED STUFF",build:privateRecord?"🏗️ BASE ACTIVITY — FULL RECORD":"🔨 BUILDING ACTIVITY",placement:privateRecord?"🏗️ PLACEMENT — FULL RECORD":"📦 ITEM PLACED",dismantle:privateRecord?"🏗️ DISMANTLE — FULL RECORD":"🪓 UNLICENSED RENOVATION" };
  const embed = new EmbedBuilder().setColor(privateRecord ? 0x992d22 : 0xd46b35).setTitle(titles[type] || "🦉 T.O.W.L EVENT").setDescription(punchline(tone, type, event.player || event.victim)).setTimestamp().setFooter({ text:`T.O.W.L • ${tone.toUpperCase()} FEED` });
  const add = (name, value, inline = true) => { if (value !== null && value !== undefined && value !== "") embed.addFields({ name, value:String(value), inline }); };
  if (type === "kill") { add("Victim",event.victim); add("Killer",event.killer); add("Weapon",event.weapon||"Unknown"); add("Distance",event.distance!=null?`${event.distance}m`:null); if(privateRecord){add("Killer position",pos(event.killerPosition));add("Victim position",pos(event.victimPosition||event||fallbackPosition));} }
  else if (type === "hit") { add("Victim",event.victim);add("Attacker",event.attacker);add("Damage",event.damage);add("Remaining HP",event.hp);add("Hit zone",event.hitLocation);add("Weapon",event.weapon||"Unknown");add("Ammunition",event.ammo);add("Distance",event.distance!=null?`${event.distance}m`:null);if(privateRecord)add("Location",pos(event||fallbackPosition),false); }
  else if (["build","placement","dismantle"].includes(type)) { add("Player",event.player);add("Action",type);add("Object",event.object||"Unknown");add("Tool",event.tool);if(privateRecord)add("Location",pos(event||fallbackPosition),false); }
  else { add("Survivor",event.player||event.victim);add("Cause",event.cause);add("Session",event.session);add("Population",event.population);if(privateRecord)add("Location",pos(event||fallbackPosition),false); }
  return embed;
}
async function status(guild) {
  const rows=[]; for(const item of CHANNELS){const disabled=await getSetting(guild.id,`disabled.${item.key}`,"0")==="1";const channel=disabled?null:await configuredChannel(guild,item.key);rows.push({...item,disabled,channel,ok:disabled||Boolean(channel)});} return rows;
}
async function sendTests(guild) {
  const rows=await status(guild);let count=0;for(const row of rows){if(!row.channel)continue;await row.channel.send({embeds:[new EmbedBuilder().setColor(0xd4a74f).setTitle("🦉 T.O.W.L CHANNEL CHECK").setDescription(`**${row.name}** is configured and ready.`).setTimestamp().setFooter({text:"T.O.W.L Discord Feed System"})]});count++;}return count;
}

module.exports={ CHANNELS,TONES,setClient,setupGuild,configuredChannel,send,eventEmbed,status,sendTests,getSetting,setSetting };
