const {
    SlashCommandBuilder,
    PermissionFlagsBits,
    EmbedBuilder,
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle
} = require("discord.js");

const { injectShopItems } = require("../nitrado/shopInject");

module.exports = {
    data: new SlashCommandBuilder()
        .setName("inject-now")
        .setDescription("Admin: Force inject pending shop items into TOWL-shop.json")
        .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),

    async execute(interaction) {
        await interaction.deferReply({ flags: 64 });

        let result;
        try {
            result = await injectShopItems();
        } catch (err) {
            console.error("❌ Injection error:", err);
            result = {
                success: false,
                message: "❌ Injection failed. Check console for details."
            };
        }

        const embed = new EmbedBuilder()
            .setTitle("📤 Manual Injection Result")
            .setColor(result.success ? "#00ff99" : "#ff4444")
            .setDescription(result.message)
            .setTimestamp();

        const row = new ActionRowBuilder().addComponents(
            new ButtonBuilder()
                .setCustomId("inject-now:again")
                .setLabel("Run Again")
                .setStyle(ButtonStyle.Primary),

            new ButtonBuilder()
                .setCustomId("inject-now:pending")
                .setLabel("View Pending Items")
                .setStyle(ButtonStyle.Secondary)
        );

        return interaction.editReply({
            embeds: [embed],
            components: [row]
        });
    },

    async handleButton(interaction) {
        if (!interaction.customId.startsWith("inject-now:")) return;

        const action = interaction.customId.split(":")[1];

        if (action === "again") {
            return interaction.reply({
                content: "📤 Use **/inject-now** to run another manual injection.",
                flags: 64
            });
        }

        if (action === "pending") {
            return interaction.reply({
                content: "📦 Use **/profile** to view your pending shop items.",
                flags: 64
            });
        }
    }
};
