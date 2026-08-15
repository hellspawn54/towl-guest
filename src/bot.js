const dotenv = require("dotenv");
dotenv.config();

require("./watchdog.js");

const fs = require("fs");
const path = require("path");
const db = require("./database.js");

const {
  Client,
  GatewayIntentBits,
  REST,
  Routes,
  Collection
} = require("discord.js");

const handleFireplaceButton = require("./fireplaceButtons.js");
const baseStructures = require("./baseStructures/baseStructureService.js");
const questEngine = require("./quests/engine.js");
const createDispatcher = require("./eventDispatcher.js");
const LogWatcher = require("./logWatcher.js");

const BOT_TOKEN = process.env.BOT_TOKEN;
const GUILD_ID = process.env.GUILD_ID;
const DEV_MODE = process.env.DEV_MODE === "true";
const LINK_COMMAND_CHANNEL_ID =
  process.env.LINK_COMMAND_CHANNEL_ID || "1528125583232471192";
const TOWL_COMMANDS_CHANNEL_ID =
  process.env.TOWL_COMMANDS_CHANNEL_ID || "1528125233557405697";
const ADMIN_COMMAND_CHANNEL_ID =
  process.env.ADMIN_COMMAND_CHANNEL_ID || "1528714159317979328";
const CARD_COMMAND_CHANNEL_ID =
  process.env.CARD_COMMAND_CHANNEL_ID || "1528716572951314432";

const PLAYER_DISCORD_COMMANDS = new Set([
  "help",
  "link",
  "report",
  "guard",
  "shopspawn",
  "tokens",
]);

const CARD_DISCORD_COMMANDS = new Set([
  "card",
]);

const ADMIN_DISCORD_COMMANDS = new Set([
  "admin-panel",
  "give-tokens",
  "inject-now",
  "ping",
  "set-level",
  "wipe-all",
  "wipe-player",
  "setup",
  "towl",
]);

const REGISTERED_DISCORD_COMMANDS = new Set([
  ...PLAYER_DISCORD_COMMANDS,
  ...CARD_DISCORD_COMMANDS,
  ...ADMIN_DISCORD_COMMANDS,
]);

if (!BOT_TOKEN) {
  console.error("[BOT] BOT_TOKEN missing in .env");
  process.exit(1);
}

if (DEV_MODE && !GUILD_ID) {
  console.error("[BOT] GUILD_ID required when DEV_MODE=true");
  process.exit(1);
}

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.DirectMessages
  ],
  partials: ["CHANNEL"]
});

const EventDispatcher = createDispatcher(client, questEngine);

client.commands = new Collection();
const cooldowns = new Collection();

function commandChannelError(commandName, channelId, interaction = null) {
  if (commandName === "setup" || commandName === "towl") return null;
  if (commandName === "guard") {
    const subcommand = interaction?.options?.getSubcommand?.(false);
    const allowedChannelId = subcommand === "pardon"
      ? ADMIN_COMMAND_CHANNEL_ID
      : TOWL_COMMANDS_CHANNEL_ID;

    if (channelId === allowedChannelId) return null;
    return subcommand === "pardon"
      ? `Please use admin T.O.W.L commands in <#${allowedChannelId}>.`
      : `Please use player Guard commands in <#${allowedChannelId}> for now.`;
  }

  const allowedChannelId = commandName === "link"
    ? LINK_COMMAND_CHANNEL_ID
    : ADMIN_DISCORD_COMMANDS.has(commandName)
      ? ADMIN_COMMAND_CHANNEL_ID
      : CARD_DISCORD_COMMANDS.has(commandName)
        ? CARD_COMMAND_CHANNEL_ID
      : PLAYER_DISCORD_COMMANDS.has(commandName)
        ? TOWL_COMMANDS_CHANNEL_ID
        : null;

  if (!allowedChannelId) {
    return `That T.O.W.L command now lives in the panel: ${process.env.APP_BASE_URL || "https://panel.towldayz.com"}`;
  }

  if (!allowedChannelId || channelId === allowedChannelId) return null;

  if (commandName === "link") {
    return `Please use /link in <#${allowedChannelId}>.`;
  }

  if (ADMIN_DISCORD_COMMANDS.has(commandName)) {
    return `Please use admin T.O.W.L commands in <#${allowedChannelId}>.`;
  }

  if (CARD_DISCORD_COMMANDS.has(commandName)) {
    return `Please use /card in <#${allowedChannelId}>.`;
  }

  return `Please use player T.O.W.L commands in <#${allowedChannelId}> for now.`;
}

const commandsPath = path.join(__dirname, "commands");
const { startDirectorWorker } = require("./director/directorWorker.js");
const { startChronicleWorker } = require("./chronicle/chronicleWorker.js");
const { startIntelligenceAutomation } = require("./intelligence/intelligenceAutomationWorker.js");
const { startRescueWorker } = require("./rescue/rescueWorker.js");
const { startHeartbeat } = require("./heartbeat.js");
const guardService = require("./guard/guardService.js");
const safeAutomation = require("./automation/safeAutomationService.js");
const discordFeeds = require("./discord/feedService.js");

if (fs.existsSync(commandsPath)) {
  const commandFiles = fs.readdirSync(commandsPath)
    .filter(file => file.endsWith(".js") && file !== "wipeData.js");

  for (const file of commandFiles) {
    const command = require(`./commands/${file}`);

    if (!command?.data || !command?.execute) {
      console.warn(`[BOT] Command ${file} missing data/execute`);
      continue;
    }

    client.commands.set(command.data.name, command);
  }
}

client.on("interactionCreate", async interaction => {
  if (interaction.isButton()) {
    try {
      const handledDeliveryPoint = await handleFireplaceButton(interaction);
      if (handledDeliveryPoint || interaction.replied || interaction.deferred) return;

      const handledBaseStructure = await baseStructures.handleButton(interaction);
      if (handledBaseStructure || interaction.replied || interaction.deferred) return;

      for (const command of client.commands.values()) {
        if (typeof command.handleButton !== "function") continue;
        if (interaction.replied || interaction.deferred) return;

        await command.handleButton(interaction, { db });
        if (interaction.replied || interaction.deferred) return;
      }

      if (!interaction.replied && !interaction.deferred) {
        await interaction.reply({
          content: "This button is no longer active or is not recognised.",
          flags: 64
        });
      }
    } catch (err) {
      console.error("[BOT] Button interaction error:", err);

      const reply = {
        content: "Error handling button.",
        flags: 64
      };

      if (interaction.replied || interaction.deferred) {
        await interaction.followUp(reply).catch(() => {});
      } else {
        await interaction.reply(reply).catch(() => {});
      }
    }

    return;
  }

  if (interaction.isAutocomplete()) {
    const command = client.commands.get(interaction.commandName);
    if (!command || typeof command.autocomplete !== "function") return;

    try {
      return await command.autocomplete(interaction, { db });
    } catch (err) {
      console.error(`[BOT] Autocomplete error in /${interaction.commandName}:`, err);
      return;
    }
  }

  if (!interaction.isChatInputCommand()) return;

  const command = client.commands.get(interaction.commandName);
  if (!command) return;

  const channelError = commandChannelError(interaction.commandName, interaction.channelId, interaction);
  if (channelError) {
    return interaction.reply({
      content: channelError,
      flags: 64
    });
  }

  const now = Date.now();
  const cooldownAmount = (command.cooldown || 0) * 1000;

  if (cooldownAmount > 0) {
    if (!cooldowns.has(command.data.name)) {
      cooldowns.set(command.data.name, new Collection());
    }

    const timestamps = cooldowns.get(command.data.name);
    const expirationTime = timestamps.get(interaction.user.id) || 0;

    if (now < expirationTime) {
      const remaining = ((expirationTime - now) / 1000).toFixed(1);
      return interaction.reply({
        content: `Cooldown: **${remaining}s**`,
        flags: 64
      });
    }

    timestamps.set(interaction.user.id, now + cooldownAmount);
    setTimeout(() => timestamps.delete(interaction.user.id), cooldownAmount);
  }

  try {
    await command.execute(interaction, { db });
  } catch (err) {
    console.error(`[BOT] Error in /${interaction.commandName}:`, err);
    const reply = {
      content: "Error executing command.",
      flags: 64
    };

    if (interaction.deferred || interaction.replied) {
      await interaction.followUp(reply).catch(() => {});
    } else {
      await interaction.reply(reply).catch(() => {});
    }
  }
});

client.on("messageCreate", async message => {
  try {
    const handledBaseStructureHeading = await baseStructures.handleHeadingMessage(message);
    if (handledBaseStructureHeading) return;
  } catch (err) {
    console.error("[BOT] Message handler error:", err);
  }
});

client.once("clientReady", async () => {
  startDirectorWorker();
  startChronicleWorker();
  startIntelligenceAutomation();
  startRescueWorker();
  baseStructures.startMaintenance(client);
  guardService.startMaintenance();
  safeAutomation.setClient(client);
  discordFeeds.setClient(client);
  safeAutomation.start();
  console.log(`[BOT] Logged in as ${client.user.tag}`);

  const rest = new REST({ version: "10" }).setToken(BOT_TOKEN);
  const commandsJson = [...client.commands.values()]
    .filter(command => REGISTERED_DISCORD_COMMANDS.has(command.data.name))
    .map(command => command.data.toJSON());

  try {
    if (DEV_MODE) {
      await rest.put(
        Routes.applicationGuildCommands(client.user.id, GUILD_ID),
        { body: commandsJson }
      );
      console.log("[BOT] Dev guild commands registered");
    } else {
      await rest.put(
        Routes.applicationCommands(client.user.id),
        { body: commandsJson }
      );
      console.log("[BOT] Global commands registered");
    }
  } catch (err) {
    console.error("[BOT] Command registration failed:", err);
  }

  await EventDispatcher.checkDiscordChannels();
  setInterval(
    () => EventDispatcher.checkDiscordChannels().catch(err => console.warn("[DISCORD] Channel check failed:", err.message)),
    5 * 60 * 1000
  ).unref();

  const admPollSeconds = Math.max(5, Number(process.env.ADM_POLL_SECONDS || 10));
  const watcher = new LogWatcher(admPollSeconds * 1000, EventDispatcher);
  await watcher.start();
  startHeartbeat(client);
});

client.login(BOT_TOKEN).catch(err => {
  console.error("[BOT] Failed to login:", err);
  process.exit(1);
});
