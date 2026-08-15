const { SlashCommandBuilder, EmbedBuilder } = require("discord.js");
const db = require("../database.js");

module.exports = {
    data: new SlashCommandBuilder()
        .setName("stats")
        .setDescription("View your lifetime T.O.W.L stats."),

    async execute(interaction) {
        await interaction.deferReply({ flags: 64 });

        const [rows] = await db.query(
            `SELECT *
             FROM players
             WHERE discord_id = ?`,
            [interaction.user.id]
        );

        if (!rows.length) {
            return interaction.editReply("You must link your account first using `/link`.");
        }

        const p = rows[0];
        const distanceKm = (Number(p.distance_travelled || 0) / 1000).toFixed(2);
        const timePlayedHours = (Number(p.time_played_seconds || 0) / 3600).toFixed(1);

        const embed = new EmbedBuilder()
            .setTitle(`T.O.W.L Stats - ${p.xbox_gamertag}`)
            .setColor("#00aaff")
            .addFields(
                {
                    name: "Combat",
                    value:
                        `Kills: **${p.kills || 0}**\n` +
                        `Deaths: **${p.deaths || 0}**\n` +
                        `Headshots: **${p.headshots || 0}**\n` +
                        `Damage Dealt: **${Math.round(p.damage_dealt || 0)}**\n` +
                        `Damage Taken: **${Math.round(p.damage_taken || 0)}**`,
                    inline: true
                },
                {
                    name: "Survival",
                    value:
                        `Distance: **${distanceKm} km**\n` +
                        `Time Played: **${timePlayedHours}h**\n` +
                        `Infected: **${p.infected_killed || 0}**\n` +
                        `Fireplaces: **${p.fireplaces || 0}**\n` +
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
            .setFooter({ text: "Your story continues..." })
            .setTimestamp();

        return interaction.editReply({ embeds: [embed] });
    }
};
