const { SlashCommandBuilder, EmbedBuilder } = require("discord.js");

module.exports = {
  data: new SlashCommandBuilder()
    .setName("tokens")
    .setDescription("Check your T.O.W.L token balance"),

  async execute(interaction, { db }) {
    const [rows] = await db.query(
      "SELECT xbox_gamertag, level, tokens FROM players WHERE discord_id = ? LIMIT 1",
      [interaction.user.id]
    );

    if (!rows.length) {
      return interaction.reply({
        content: "You are not linked yet. Use `/link` first.",
        flags: 64,
      });
    }

    const player = rows[0];
    const embed = new EmbedBuilder()
      .setTitle("T.O.W.L Tokens")
      .setColor("#d4a74f")
      .setDescription(`**${player.xbox_gamertag}** has **${Number(player.tokens || 0).toLocaleString()}** tokens.`)
      .addFields({ name: "Rank", value: player.level || "Bronze", inline: true });

    return interaction.reply({ embeds: [embed], flags: 64 });
  },
};
