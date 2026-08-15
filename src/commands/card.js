const { SlashCommandBuilder, AttachmentBuilder } = require("discord.js");
const db = require("../database.js");
const ACHIEVEMENTS = require("../achievements/achievements.js");
const { buildCard } = require("../cards/card.js");

module.exports = {
    data: new SlashCommandBuilder()
        .setName("card")
        .setDescription("Generate your T.O.W.L survivor card."),

    async execute(interaction) {
        await interaction.deferReply({ flags: 0 });

        const [players] = await db.query(
            "SELECT * FROM players WHERE discord_id = ?",
            [interaction.user.id]
        );

        if (!players.length) {
            return interaction.editReply("You must link your account first using `/link`.");
        }

        const [achRows] = await db.query(
            "SELECT COUNT(*) AS total FROM player_achievements WHERE discord_id = ?",
            [interaction.user.id]
        );

        const avatarUrl = interaction.user.displayAvatarURL({
            extension: "png",
            size: 512
        });

        const buffer = await buildCard(
            players[0],
            achRows[0].total,
            ACHIEVEMENTS.length,
            avatarUrl
        );

        const file = new AttachmentBuilder(buffer, {
            name: "towl-survivor-card.png"
        });

        return interaction.editReply({
            content: "**T.O.W.L Survivor Card**",
            files: [file]
        });
    }
};
