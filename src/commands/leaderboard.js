const { SlashCommandBuilder, EmbedBuilder } = require("discord.js");
const db = require("../database.js");

const BOARDS = {
    xp: {
        label: "XP",
        title: "XP Leaderboard",
        column: "xp",
        format: value => `${Number(value || 0).toLocaleString()} XP`
    },
    kills: {
        label: "Player Kills",
        title: "Player Kill Leaderboard",
        column: "kills",
        format: value => `${Number(value || 0).toLocaleString()} kills`
    },
    infected: {
        label: "Infected",
        title: "Infected Kill Leaderboard",
        column: "infected_killed",
        format: value => `${Number(value || 0).toLocaleString()} infected`
    },
    distance: {
        label: "Distance",
        title: "Distance Leaderboard",
        column: "distance_travelled",
        format: value => `${(Number(value || 0) / 1000).toFixed(1)} km`
    },
    time: {
        label: "Time Played",
        title: "Time Played Leaderboard",
        column: "time_played_seconds",
        format: value => `${(Number(value || 0) / 3600).toFixed(1)}h`
    }
};

module.exports = {
    data: new SlashCommandBuilder()
        .setName("leaderboard")
        .setDescription("View T.O.W.L leaderboards.")
        .addStringOption(option =>
            option
                .setName("type")
                .setDescription("Leaderboard type")
                .setRequired(false)
                .addChoices(
                    { name: "XP", value: "xp" },
                    { name: "Player Kills", value: "kills" },
                    { name: "Infected", value: "infected" },
                    { name: "Distance", value: "distance" },
                    { name: "Time Played", value: "time" }
                )
        ),

    async execute(interaction) {
        await interaction.deferReply({ flags: 64 });

        const type = interaction.options.getString("type") || "xp";
        const board = BOARDS[type] || BOARDS.xp;

        const [rows] = await db.query(
            `SELECT xbox_gamertag, level, ${board.column} AS score
             FROM players
             ORDER BY ${board.column} DESC, xp DESC
             LIMIT 10`
        );

        if (!rows.length) {
            return interaction.editReply({ content: "No players found." });
        }

        const embed = new EmbedBuilder()
            .setTitle(board.title)
            .setColor("#ffaa00")
            .setFooter({ text: `Leaderboard type: ${board.label}` })
            .setTimestamp();

        rows.forEach((p, i) => {
            embed.addFields({
                name: `${i + 1}. ${p.xbox_gamertag}`,
                value: `Rank: **${p.level || "Bronze"}**\nScore: **${board.format(p.score)}**`,
                inline: false
            });
        });

        return interaction.editReply({ embeds: [embed] });
    }
};
