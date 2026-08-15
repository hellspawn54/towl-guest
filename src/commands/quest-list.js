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
        .setName("quest-list")
        .setDescription("View all available quests"),

    async execute(interaction) {
        await interaction.deferReply({ flags: 64 });

        const [quests] = await db.query(
            `SELECT code, name, description, required_level, reward_tokens
             FROM quests
             ORDER BY id`
        );

        if (!quests.length) {
            return interaction.editReply({
                content: "❌ No quests found."
            });
        }

        // BUILD EMBED
        const embed = new EmbedBuilder()
            .setTitle("📜 All Quests")
            .setColor("#ffaa00")
            .setDescription("Here are all quests available on the server.")
            .setFooter({ text: "Use /quest to view your personal progress." });

        for (const q of quests) {
            embed.addFields({
                name: `📝 ${q.name}`,
                value:
                    `**Rank:** ${q.required_level || "Bronze"}\n` +
                    `**Reward:** ${q.reward_tokens} tokens\n\n` +
                    `${q.description || ""}`,
                inline: false
            });
        }

        const row = new ActionRowBuilder().addComponents(
            new ButtonBuilder()
                .setCustomId("questlist:myquests")
                .setLabel("My Quests")
                .setStyle(ButtonStyle.Primary),

            new ButtonBuilder()
                .setCustomId("questlist:profile")
                .setLabel("View Profile")
                .setStyle(ButtonStyle.Success)
        );

        return interaction.editReply({
            embeds: [embed],
            components: [row]
        });
    },

    async handleButton(interaction) {
        if (!interaction.customId.startsWith("questlist:")) return;

        const action = interaction.customId.split(":")[1];

        if (action === "myquests") {
            return interaction.reply({
                content: "📜 Use **/quest** to view your active quests.",
                flags: 64
            });
        }

        if (action === "profile") {
            return interaction.reply({
                content: "👤 Use **/profile** to view your stats.",
                flags: 64
            });
        }
    }
};
