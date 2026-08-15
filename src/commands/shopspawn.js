const {
  SlashCommandBuilder,
  EmbedBuilder,
} = require("discord.js");

const db = require("../database.js");
const {
  beginSetup,
  getStatus,
  cancelSetup,
  SETUP_MINUTES,
} = require("../delivery/deliveryPointSetupService.js");

function formatRemaining(expiresAt) {
  if (!expiresAt) return "Unknown";

  const ms = new Date(expiresAt).getTime() - Date.now();
  if (ms <= 0) return "Expired";

  const minutes = Math.ceil(ms / 60000);
  return `${minutes} minute${minutes === 1 ? "" : "s"}`;
}

async function activeMap() {
  const [rows] = await db.query(
    "SELECT setting_value FROM server_settings WHERE setting_key='active_map' LIMIT 1"
  ).catch(() => [[]]);
  return rows[0]?.setting_value || "chernarusplus";
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName("shopspawn")
    .setDescription("Set or check your T.O.W.L Trader delivery point")
    .addSubcommand((subcommand) =>
      subcommand
        .setName("begin")
        .setDescription("Begin a 15-minute delivery-point setup session")
    )
    .addSubcommand((subcommand) =>
      subcommand
        .setName("status")
        .setDescription("Check your delivery-point setup status")
    )
    .addSubcommand((subcommand) =>
      subcommand
        .setName("cancel")
        .setDescription("Cancel your active delivery-point setup")
    ),

  async execute(interaction) {
    await interaction.deferReply({ flags: 64 });

    const discordId = interaction.user.id;
    const action = interaction.options.getSubcommand();

    const [players] = await db.query(
      `SELECT discord_id, xbox_gamertag
       FROM players
       WHERE discord_id = ?
       LIMIT 1`,
      [discordId]
    );

    if (!players.length || !players[0].xbox_gamertag) {
      return interaction.editReply({
        content: "❌ Link your Discord account to an Xbox gamertag using **/link** first.",
      });
    }

    if (action === "begin") {
      const setup = await beginSetup(discordId);

      const embed = new EmbedBuilder()
        .setTitle("🦉 T.O.W.L — Delivery Point Setup")
        .setColor("#B77B47")
        .setDescription(
          [
            "**Status: WAITING FOR FIREPLACE**",
            "",
            "1. Join the T.O.W.L DayZ server.",
            "2. Travel to the safe location where you want future Trader deliveries.",
            "3. Place **one fireplace**.",
            "4. Wait for the T.O.W.L Discord DM.",
            "5. Confirm the detected location.",
            "",
            `This setup expires in **${SETUP_MINUTES} minutes**.`,
          ].join("\n")
        )
        .addFields({
          name: "Tip",
          value:
            "Place the fireplace somewhere safe inside your base. Future deliveries will arrive there after you queue a loadout and the server restarts.",
        })
        .setFooter({
          text: "Normal fireplaces are ignored unless you deliberately begin setup.",
        });

      return interaction.editReply({ embeds: [embed] });
    }

    if (action === "cancel") {
      const cancelled = await cancelSetup(discordId);

      return interaction.editReply({
        content: cancelled
          ? "✅ Delivery-point setup cancelled."
          : "There is no active delivery-point setup to cancel.",
      });
    }

    const status = await getStatus(discordId);
    const mapKey = await activeMap();

    const [spawns] = await db.query(
      `SELECT last_updated
       FROM shop_spawns
       WHERE discord_id = ? AND map_key = ?
       LIMIT 1`,
      [discordId, mapKey]
    );

    if (!status) {
      return interaction.editReply({
        content: spawns.length
          ? "✅ Your delivery point is active. Use **/shopspawn begin** whenever you want to replace it."
          : "No delivery point is configured. Use **/shopspawn begin** to start setup.",
      });
    }

    const labels = {
      waiting: "WAITING FOR FIREPLACE",
      detected: "FIREPLACE DETECTED — CHECK YOUR DMs",
      confirmed: "DELIVERY POINT ACTIVE",
      expired: "SETUP EXPIRED",
      cancelled: "SETUP CANCELLED",
    };

    return interaction.editReply({
      content: [
        `**Status:** ${labels[status.status] || status.status}`,
        ["waiting", "detected"].includes(status.status)
          ? `**Time remaining:** ${formatRemaining(status.expires_at)}`
          : null,
        status.status === "confirmed"
          ? "Your delivery point is ready for future loadout deliveries."
          : null,
      ]
        .filter(Boolean)
        .join("\n"),
    });
  },
};
