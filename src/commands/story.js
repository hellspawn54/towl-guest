const { SlashCommandBuilder, EmbedBuilder } = require("discord.js");
const db = require("../database.js");

module.exports = {
    data: new SlashCommandBuilder()
        .setName("story")
        .setDescription("View your T.O.W.L survivor story."),

    async execute(interaction) {
        await interaction.deferReply({ flags: 64 });

        const [rows] = await db.query(
            "SELECT * FROM players WHERE discord_id = ?",
            [interaction.user.id]
        );

        if (!rows.length) {
            return interaction.editReply("You must link your account first using `/link`.");
        }

        const p = rows[0];
        const distanceKm = (Number(p.distance_travelled || 0) / 1000).toFixed(2);
        const timePlayedHours = (Number(p.time_played_seconds || 0) / 3600).toFixed(1);

        const moments = [];

        if ((p.kills || 0) > 0) moments.push(`Survived battle and claimed **${p.kills}** player kills.`);
        if ((p.headshots || 0) > 0) moments.push(`Landed **${p.headshots}** recorded headshots.`);
        if ((p.deaths || 0) > 0) moments.push(`Fell **${p.deaths}** times, but the story continued.`);
        if ((p.infected_killed || 0) > 0) moments.push(`Cleared **${p.infected_killed}** infected from the world.`);
        if ((p.structures_built || 0) > 0) moments.push(`Built **${p.structures_built}** structures into the world.`);
        if ((p.fireplaces || 0) > 0) moments.push(`Lit **${p.fireplaces}** fires for warmth and survival.`);
        if ((p.wolves_killed || 0) > 0) moments.push(`Hunted **${p.wolves_killed}** wolves.`);
        if ((p.bears_killed || 0) > 0) moments.push(`Defeated **${p.bears_killed}** bears.`);
        if ((p.distance_travelled || 0) > 0) moments.push(`Travelled **${distanceKm} km** through danger and silence.`);
        if ((p.time_played_seconds || 0) > 0) moments.push(`Survived for **${timePlayedHours} hours** of recorded time.`);
        if ((p.tokens || 0) > 0) moments.push(`Earned **${Number(p.tokens).toLocaleString()}** tokens along the way.`);

        if (!moments.length) {
            moments.push("Your story has only just begun.");
        }

        const embed = new EmbedBuilder()
            .setTitle("T.O.W.L Survivor Story")
            .setColor("#c99a3d")
            .setDescription(
                `**${p.xbox_gamertag}**\n` +
                `Rank: **${p.level || "Bronze"}**\n\n` +
                moments.slice(0, 8).join("\n\n") +
                `\n\n*Your story continues...*`
            )
            .setFooter({ text: "More chapters will be written as you survive." })
            .setTimestamp();

        return interaction.editReply({ embeds: [embed] });
    }
};
