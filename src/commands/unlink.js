const {
    SlashCommandBuilder,
    EmbedBuilder,
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle
} = require("discord.js");

const db = require("../database.js");

module.exports = {
    data: new SlashCommandBuilder()
        .setName("unlink")
        .setDescription("Unlink your Discord account from the bot"),

    async execute(interaction) {
        await interaction.deferReply({ flags: 64 });

        const discordId = interaction.user.id;

        const [rows] = await db.query(
            "SELECT * FROM players WHERE discord_id = ?",
            [discordId]
        );

        if (!rows.length) {
            return interaction.editReply({
                content: "You are not linked."
            });
        }

        const embed = new EmbedBuilder()
            .setTitle("Confirm Unlink")
            .setColor("#ffaa00")
            .setDescription(
                "This removes your linked player record, quest progress, achievements, saved shop spawn and pending shop items. Only confirm if an admin has told you this is safe."
            );

        const row = new ActionRowBuilder().addComponents(
            new ButtonBuilder()
                .setCustomId("unlink:yes")
                .setLabel("Unlink")
                .setStyle(ButtonStyle.Danger),

            new ButtonBuilder()
                .setCustomId("unlink:no")
                .setLabel("Cancel")
                .setStyle(ButtonStyle.Secondary)
        );

        return interaction.editReply({
            embeds: [embed],
            components: [row]
        });
    },

    async handleButton(interaction) {
        if (!interaction.customId.startsWith("unlink:")) return;

        const action = interaction.customId.split(":")[1];
        const discordId = interaction.user.id;

        if (action === "no") {
            return interaction.reply({
                content: "Unlink cancelled.",
                flags: 64
            });
        }

        if (action === "yes") {
            const [players] = await db.query(
                "SELECT id FROM players WHERE discord_id = ?",
                [discordId]
            );

            if (!players.length) {
                return interaction.reply({
                    content: "You are not linked.",
                    flags: 64
                });
            }

            const playerId = players[0].id;

            await db.query("DELETE FROM quest_progress WHERE player_id = ?", [playerId]);
            await db.query("DELETE FROM player_achievements WHERE discord_id = ?", [discordId]);
            await db.query("DELETE FROM shop_spawns WHERE discord_id = ?", [discordId]);
            await db.query("DELETE FROM pending_shop_items WHERE discord_id = ?", [discordId]);
            await db.query("DELETE FROM players WHERE discord_id = ?", [discordId]);

            return interaction.reply({
                content: "Your account has been unlinked.",
                flags: 64
            });
        }
    }
};
