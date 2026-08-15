const {
    SlashCommandBuilder,
    PermissionFlagsBits,
    EmbedBuilder,
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle
} = require("discord.js");

const db = require("../database.js");
const { wipeAllPlayerData } = require("./wipeData.js");

module.exports = {
    data: new SlashCommandBuilder()
        .setName("wipe-all")
        .setDescription("Admin: Wipe ALL player data from the server")
        .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),

    async execute(interaction) {
        await interaction.deferReply({ flags: 64 });

        const embed = new EmbedBuilder()
            .setTitle("⚠ GLOBAL WIPE CONFIRMATION")
            .setColor("#ff4444")
            .setDescription(
                "This will **WIPE THE ENTIRE SERVER**.\n\n" +
                "It will delete:\n" +
                "• All players\n" +
                "• All XP & levels\n" +
                "• All tokens\n" +
                "• All quest progress\n" +
                "• All shop spawns\n" +
                "• All pending shop items\n" +
                "• All stats\n\n" +
                "**This cannot be undone.**"
            );

        const row = new ActionRowBuilder().addComponents(
            new ButtonBuilder()
                .setCustomId("wipeall:yes")
                .setLabel("WIPE EVERYTHING")
                .setStyle(ButtonStyle.Danger),

            new ButtonBuilder()
                .setCustomId("wipeall:no")
                .setLabel("Cancel")
                .setStyle(ButtonStyle.Secondary)
        );

        return interaction.editReply({
            embeds: [embed],
            components: [row]
        });
    },

    async handleButton(interaction) {
        if (!interaction.customId.startsWith("wipeall:")) return;

        const action = interaction.customId.split(":")[1];

        if (action === "no") {
            return interaction.reply({
                content: "❌ Global wipe cancelled.",
                flags: 64
            });
        }

        if (action === "yes") {
            try {
                await wipeAllPlayerData(db);

                return interaction.reply({
                    content: "🧨 **ALL DATA HAS BEEN WIPED.**\nThe server is now clean.",
                    flags: 64
                });

            } catch (err) {
                console.error("❌ wipe-all error:", err);
                return interaction.reply({
                    content: "❌ Failed to wipe all data.",
                    flags: 64
                });
            }
        }
    }
};
