const {
    SlashCommandBuilder,
    PermissionFlagsBits,
    EmbedBuilder,
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle
} = require("discord.js");

const db = require("../database.js");
const { LEVELS } = require("../quests/levels.js");

module.exports = {
    data: new SlashCommandBuilder()
        .setName("set-level")
        .setDescription("Admin: Set a player's level")
        .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
        .addUserOption(option =>
            option
                .setName("user")
                .setDescription("The Discord user")
                .setRequired(true)
        )
        .addStringOption(option =>
            option
                .setName("level")
                .setDescription("New level (Bronze, Silver, Gold, Platinum, Diamond, Legendary)")
                .setRequired(true)
        ),

    async execute(interaction) {
        await interaction.deferReply({ flags: 64 });

        const targetUser = interaction.options.getUser("user");
        const newLevelRaw = interaction.options.getString("level");
        const newLevel = newLevelRaw.charAt(0).toUpperCase() + newLevelRaw.slice(1).toLowerCase();

        // VALIDATE LEVEL
        if (!LEVELS.includes(newLevel)) {
            return interaction.editReply({
                content: `❌ Invalid level.\nValid levels: **${LEVELS.join(", ")}**`
            });
        }

        // CHECK IF PLAYER EXISTS
        const [rows] = await db.query(
            "SELECT * FROM players WHERE discord_id = ?",
            [targetUser.id]
        );

        if (!rows.length) {
            return interaction.editReply({
                content: `❌ ${targetUser.username} is not linked to the bot.`
            });
        }

        // CONFIRMATION EMBED
        const embed = new EmbedBuilder()
            .setTitle("⚠ Confirm Level Change")
            .setColor("#ffaa00")
            .setDescription(
                `Are you sure you want to set **${targetUser.username}** to level **${newLevel}**?`
            );

        const row = new ActionRowBuilder().addComponents(
            new ButtonBuilder()
                .setCustomId(`setlevel:yes:${targetUser.id}:${newLevel}`)
                .setLabel("Confirm")
                .setStyle(ButtonStyle.Success),

            new ButtonBuilder()
                .setCustomId("setlevel:no")
                .setLabel("Cancel")
                .setStyle(ButtonStyle.Danger)
        );

        return interaction.editReply({
            embeds: [embed],
            components: [row]
        });
    },

    async handleButton(interaction) {
        if (!interaction.customId.startsWith("setlevel:")) return;

        const parts = interaction.customId.split(":");
        const action = parts[1];

        if (action === "no") {
            return interaction.reply({
                content: "❌ Level change cancelled.",
                flags: 64
            });
        }

        if (action === "yes") {
            const discordId = parts[2];
            const newLevel = parts[3];

            try {
                // UPDATE LEVEL IN DATABASE
                await db.query(
                    "UPDATE players SET level = ? WHERE discord_id = ?",
                    [newLevel, discordId]
                );

                // UPDATE DISCORD ROLES
                const guild = interaction.guild;
                const member = await guild.members.fetch(discordId).catch(() => null);

                if (member) {
                    // Remove all level roles
                    for (const lvl of LEVELS) {
                        const role = guild.roles.cache.find(r => r.name.toLowerCase() === lvl.toLowerCase());
                        if (role) await member.roles.remove(role).catch(() => {});
                    }

                    // Add new level role
                    const newRole = guild.roles.cache.find(r => r.name.toLowerCase() === newLevel.toLowerCase());
                    if (newRole) await member.roles.add(newRole).catch(() => {});
                }

                // DM THE USER
                const user = await interaction.client.users.fetch(discordId).catch(() => null);
                if (user) {
                    user.send(`⚠️ An admin has set your level to **${newLevel}**.`).catch(() => {});
                }

                return interaction.reply({
                    content: `✅ Level updated to **${newLevel}**.`,
                    flags: 64
                });

            } catch (err) {
                console.error("❌ Level update error:", err);
                return interaction.reply({
                    content: "❌ Failed to update level.",
                    flags: 64
                });
            }
        }
    }
};
