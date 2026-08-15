const {
    SlashCommandBuilder,
    PermissionFlagsBits,
    EmbedBuilder,
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle
} = require("discord.js");

const db = require("../database.js");
const { wipePlayerData } = require("./wipeData.js");

module.exports = {
    data: new SlashCommandBuilder()
        .setName("wipe-player")
        .setDescription("Admin: Completely wipe a player's data")
        .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
        .addUserOption(option =>
            option
                .setName("player")
                .setDescription("The Discord user to wipe")
                .setRequired(true)
        ),

    async execute(interaction) {
        await interaction.deferReply({ flags: 64 });

        const target = interaction.options.getUser("player");

        // Check if linked
        const [rows] = await db.query(
            "SELECT id, xbox_gamertag FROM players WHERE discord_id = ?",
            [target.id]
        );

        if (!rows.length) {
            return interaction.editReply({
                content: `❌ <@${target.id}> is **not linked**.`
            });
        }

        const embed = new EmbedBuilder()
            .setTitle("⚠ Confirm Player Wipe")
            .setColor("#ff4444")
            .setDescription(
                `Are you sure you want to **wipe ALL data** for **${rows[0].xbox_gamertag}**?\n\nThis includes:\n` +
                `• Player account\n` +
                `• XP & Level\n` +
                `• Tokens\n` +
                `• Quest progress\n` +
                `• Shop spawn\n` +
                `• Pending shop items\n` +
                `• Stats`
            );

        const row = new ActionRowBuilder().addComponents(
            new ButtonBuilder()
                .setCustomId(`wipe:yes:${target.id}`)
                .setLabel("Wipe Player")
                .setStyle(ButtonStyle.Danger),

            new ButtonBuilder()
                .setCustomId("wipe:no")
                .setLabel("Cancel")
                .setStyle(ButtonStyle.Secondary)
        );

        return interaction.editReply({
            embeds: [embed],
            components: [row]
        });
    },

    async handleButton(interaction) {
        if (!interaction.customId.startsWith("wipe:")) return;

        const parts = interaction.customId.split(":");
        const action = parts[1];

        if (action === "no") {
            return interaction.reply({
                content: "❌ Wipe cancelled.",
                flags: 64
            });
        }

        if (action === "yes") {
            const discordId = parts[2];

            try {
                const result = await wipePlayerData(db, discordId);
                if (result.notFound) {
                    return interaction.reply({
                        content: "❌ Player not found.",
                        flags: 64
                    });
                }

                return interaction.reply({
                    content: "🧹 Player has been **fully wiped**.",
                    flags: 64
                });

            } catch (err) {
                console.error("❌ Wipe error:", err);
                return interaction.reply({
                    content: "❌ Failed to wipe player.",
                    flags: 64
                });
            }
        }
    }
};
