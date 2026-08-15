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
        .setName("quest")
        .setDescription("View your active quests"),

    async execute(interaction) {
        await interaction.deferReply({ flags: 64 });

        const discordId = interaction.user.id;

        const [playerRows] = await db.query(
            "SELECT id, xbox_gamertag FROM players WHERE discord_id = ?",
            [discordId]
        );

        if (!playerRows.length) {
            return interaction.editReply({
                content: "You must link your account first using /link."
            });
        }

        const playerId = playerRows[0].id;

        const [quests] = await db.query(
            `SELECT q.id, q.code, q.name, q.description, q.reward_tokens,
                    COALESCE(qp.progress, 0) AS progress,
                    COALESCE(qp.target, 1) AS target,
                    COALESCE(qp.status, 'not_started') AS status
             FROM quests q
             LEFT JOIN quest_progress qp
               ON qp.quest_id = q.id
              AND qp.player_id = ?
             ORDER BY q.id`,
            [playerId]
        );

        if (!quests.length) {
            return interaction.editReply({
                content: "No quests are configured yet."
            });
        }

        const embed = new EmbedBuilder()
            .setTitle("Your Quests")
            .setColor("#ffaa00")
            .setFooter({ text: "Keep surviving out there." });

        for (const quest of quests) {
            const current = Number(quest.progress || 0);
            const target = Number(quest.target || 1);
            const completed = quest.status === "completed" || current >= target;
            const statusText = String(quest.status || "not_started").replaceAll("_", " ");

            embed.addFields({
                name: `${completed ? "[Done]" : "[Active]"} ${quest.name}`,
                value:
                    `Progress: ${current}/${target}\n` +
                    `Status: ${statusText}\n` +
                    `Reward: ${quest.reward_tokens} tokens\n\n` +
                    `${quest.description || ""}`,
                inline: false
            });
        }

        const row = new ActionRowBuilder().addComponents(
            new ButtonBuilder()
                .setCustomId("quest:profile")
                .setLabel("View Profile")
                .setStyle(ButtonStyle.Success),

            new ButtonBuilder()
                .setCustomId("quest:shop")
                .setLabel("Open Shop")
                .setStyle(ButtonStyle.Primary)
        );

        return interaction.editReply({
            embeds: [embed],
            components: [row]
        });
    },

    async handleButton(interaction) {
        if (!interaction.customId.startsWith("quest:")) return;

        const action = interaction.customId.split(":")[1];

        if (action === "profile") {
            return interaction.reply({
                content: "Use /profile to view your stats.",
                flags: 64
            });
        }

        if (action === "shop") {
            return interaction.reply({
                content: "Use /shop to view all shop items.",
                flags: 64
            });
        }
    }
};
