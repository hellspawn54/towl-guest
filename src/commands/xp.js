const {
    SlashCommandBuilder,
    EmbedBuilder
} = require("discord.js");

const db = require("../database.js");
const { LEVELS, PROGRESSION_LEVELS, LEVEL_XP } = require("../quests/levels.js");

module.exports = {
    data: new SlashCommandBuilder()
        .setName("xp")
        .setDescription("View your XP and level"),

    async execute(interaction) {
        await interaction.deferReply({ flags: 64 });

        const discordId = interaction.user.id;

        const [rows] = await db.query(
            "SELECT xp, level FROM players WHERE discord_id = ?",
            [discordId]
        );

        if (!rows.length) {
            return interaction.editReply({
                content: "You must link your account first using /link."
            });
        }

        const xp = Number(rows[0].xp || 0);
        const level = LEVELS.includes(rows[0].level) ? rows[0].level : "Bronze";
        const progressionIndex = PROGRESSION_LEVELS.indexOf(level);
        const nextLevel = progressionIndex >= 0 ? PROGRESSION_LEVELS[progressionIndex + 1] || null : null;
        const nextXP = nextLevel ? LEVEL_XP[nextLevel] : null;

        const embed = new EmbedBuilder()
            .setTitle("XP & Level")
            .setColor("#00aaff")
            .addFields(
                { name: "Level", value: level, inline: true },
                { name: "XP", value: xp.toString(), inline: true },
                {
                    name: "Next Level",
                    value: nextLevel ? `${nextLevel} at ${nextXP} XP` : "Max level reached",
                    inline: true
                }
            );

        return interaction.editReply({ embeds: [embed] });
    }
};
