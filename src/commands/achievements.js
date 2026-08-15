const { SlashCommandBuilder, EmbedBuilder } = require("discord.js");
const db = require("../database.js");
const ACHIEVEMENTS = require("../achievements/achievements.js");

function progressBar(current, target, size = 10) {
    const pct = Math.min(Number(current || 0) / Number(target || 1), 1);
    const filled = Math.round(pct * size);
    return "#".repeat(filled) + "-".repeat(size - filled);
}

module.exports = {
    data: new SlashCommandBuilder()
        .setName("achievements")
        .setDescription("View your T.O.W.L achievements."),

    async execute(interaction) {
        await interaction.deferReply({ flags: 64 });

        const [players] = await db.query(
            "SELECT * FROM players WHERE discord_id = ?",
            [interaction.user.id]
        );

        if (!players.length) {
            return interaction.editReply("You must link your account first using `/link`.");
        }

        const player = players[0];

        const [completedRows] = await db.query(
            "SELECT achievement_code FROM player_achievements WHERE discord_id = ?",
            [interaction.user.id]
        );

        const completed = new Set(completedRows.map((row) => row.achievement_code));
        const completedCount = completed.size;
        const totalCount = ACHIEVEMENTS.length;

        const embed = new EmbedBuilder()
            .setTitle("T.O.W.L Achievements")
            .setColor("#d4af37")
            .setDescription(
                `Survivor: **${player.xbox_gamertag}**\n` +
                `Completed: **${completedCount}/${totalCount}**\n\n` +
                "Your story continues..."
            )
            .setTimestamp();

        const lines = [];

        for (const achievement of ACHIEVEMENTS) {
            const value = Number(player[achievement.stat] || 0);
            const done = completed.has(achievement.code);
            const bar = progressBar(value, achievement.target);

            lines.push(
                `${done ? "[DONE]" : "[TODO]"} **${achievement.name}**\n` +
                `${bar} ${Math.min(value, achievement.target)}/${achievement.target}\n` +
                `Reward: ${achievement.xp} XP - ${achievement.tokens} Tokens`
            );
        }

        const chunks = [];
        let chunk = "";

        for (const line of lines) {
            if ((chunk + "\n\n" + line).length > 1000) {
                chunks.push(chunk);
                chunk = line;
            } else {
                chunk += chunk ? "\n\n" + line : line;
            }
        }

        if (chunk) chunks.push(chunk);

        chunks.slice(0, 5).forEach((section, index) => {
            embed.addFields({
                name: index === 0 ? "Progress" : `Progress ${index + 1}`,
                value: section,
                inline: false
            });
        });

        return interaction.editReply({ embeds: [embed] });
    }
};
