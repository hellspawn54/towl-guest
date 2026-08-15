const {
    SlashCommandBuilder,
    PermissionFlagsBits,
    EmbedBuilder,
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle
} = require("discord.js");

module.exports = {
    data: new SlashCommandBuilder()
        .setName("admin-panel")
        .setDescription("Admin: Open the control panel")
        .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),

    async execute(interaction) {
        await interaction.deferReply({ flags: 64 });

        const embed = new EmbedBuilder()
            .setTitle("Admin Control Panel")
            .setColor("#ffaa00")
            .setDescription("Choose an admin action below.")
            .setFooter({ text: "TOWL Admin Tools" });

        const row = new ActionRowBuilder().addComponents(
            new ButtonBuilder()
                .setCustomId("admin:wipe")
                .setLabel("Wipe Player")
                .setStyle(ButtonStyle.Danger),

            new ButtonBuilder()
                .setCustomId("admin:tokens")
                .setLabel("Give Tokens")
                .setStyle(ButtonStyle.Primary),

            new ButtonBuilder()
                .setCustomId("admin:inject")
                .setLabel("Inject Shop")
                .setStyle(ButtonStyle.Success),

            new ButtonBuilder()
                .setCustomId("admin:leaderboard")
                .setLabel("Leaderboard")
                .setStyle(ButtonStyle.Secondary)
        );

        return interaction.editReply({
            embeds: [embed],
            components: [row]
        });
    },

    async handleButton(interaction) {
        if (!interaction.customId.startsWith("admin:")) return;

        const action = interaction.customId.split(":")[1];

        if (action === "wipe") {
            return interaction.reply({
                content: "Use **/wipe-player** to wipe a player.",
                flags: 64
            });
        }

        if (action === "tokens") {
            return interaction.reply({
                content: "Use **/give-tokens** to grant tokens.",
                flags: 64
            });
        }

        if (action === "inject") {
            return interaction.reply({
                content: "Use **/inject-now** to inject shop items.",
                flags: 64
            });
        }

        if (action === "leaderboard") {
            return interaction.reply({
                content: "Use **/leaderboard** to view top players.",
                flags: 64
            });
        }
    }
};
