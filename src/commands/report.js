const { SlashCommandBuilder, EmbedBuilder } = require("discord.js");

const PANEL_URL = process.env.APP_BASE_URL || "https://panel.towldayz.com";

module.exports = {
  data: new SlashCommandBuilder()
    .setName("report")
    .setDescription("Get the T.O.W.L feedback report link"),

  async execute(interaction) {
    const embed = new EmbedBuilder()
      .setTitle("Report A T.O.W.L Issue")
      .setColor("#d4a74f")
      .setDescription(
        [
          "Use the panel feedback page for anything broken, confusing, private, stale or missing.",
          "",
          `${PANEL_URL}/feedback`,
        ].join("\n")
      )
      .addFields({
        name: "Good Reports Include",
        value: "Page or command, player name, rough time, what happened, and what you expected.",
      });

    return interaction.reply({ embeds: [embed], flags: 64 });
  },
};
