const { SlashCommandBuilder, EmbedBuilder } = require("discord.js");

module.exports = {
    data: new SlashCommandBuilder()
        .setName("profile")
        .setDescription("View your T.O.W.L survivor profile."),

    async execute(interaction, { db }) {
        const discordId = interaction.user.id;

        const [rows] = await db.query(
            `SELECT *
             FROM players
             WHERE discord_id = ?`,
            [discordId]
        );

        if (!rows.length) {
            return interaction.reply({
                content: "You are not linked yet. Use `/link` first.",
                flags: 64
            });
        }

        const p = rows[0];
        const distanceKm = (Number(p.distance_travelled || 0) / 1000).toFixed(2);
        const timePlayedHours = (Number(p.time_played_seconds || 0) / 3600).toFixed(1);

        const embed = new EmbedBuilder()
            .setTitle("T.O.W.L Survivor Profile")
            .setDescription(
                `**${p.xbox_gamertag}**\n\n` +
                `Rank: **${p.level || "Bronze"}**\n` +
                `XP: **${Number(p.xp || 0).toLocaleString()}**\n` +
                `Tokens: **${Number(p.tokens || 0).toLocaleString()}**\n` +
                `Time Played: **${timePlayedHours}h**\n\n` +
                `Your journey continues...`
            )
            .setColor("#ffaa00")
            .addFields(
                {
                    name: "Combat",
                    value:
                        `Kills: **${p.kills || 0}**\n` +
                        `Deaths: **${p.deaths || 0}**\n` +
                        `Headshots: **${p.headshots || 0}**`,
                    inline: true
                },
                {
                    name: "Survival",
                    value:
                        `Distance: **${distanceKm} km**\n` +
                        `Infected: **${p.infected_killed || 0}**\n` +
                        `Wolves: **${p.wolves_killed || 0}**\n` +
                        `Bears: **${p.bears_killed || 0}**`,
                    inline: true
                },
                {
                    name: "Building",
                    value:
                        `Placed: **${p.placements || 0}**\n` +
                        `Built: **${p.structures_built || 0}**\n` +
                        `Dismantled: **${p.structures_dismantled || 0}**`,
                    inline: true
                }
            )
            .setFooter({ text: "Another chapter of your story has been written." })
            .setTimestamp();

        return interaction.reply({ embeds: [embed] });
    }
};
