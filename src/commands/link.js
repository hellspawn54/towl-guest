const { SlashCommandBuilder, EmbedBuilder } = require("discord.js");
const db = require("../database.js");

function fieldGuideLine() {
    const fieldGuide = process.env.TOWL_FIELD_GUIDE_URL || process.env.PANEL_FIELD_GUIDE_URL || "";
    return fieldGuide
        ? `Field Guide and rules: ${fieldGuide}`
        : "Open the T.O.W.L panel and read the Field Guide before you play.";
}

const PANEL_URL = process.env.APP_BASE_URL || process.env.PANEL_URL || "https://panel.towldayz.com";

module.exports = {
    data: new SlashCommandBuilder()
        .setName("link")
        .setDescription("Link your Discord account to your Xbox gamertag.")
        .addStringOption(option =>
            option
                .setName("gamertag")
                .setDescription("Your Xbox gamertag")
                .setRequired(true)
        ),

    async execute(interaction) {
        await interaction.deferReply({ flags: 64 });

        const discordId = interaction.user.id;
        const gamertag = interaction.options.getString("gamertag").trim().replace(/\s+/g, " ");

        if (gamertag.length < 3 || gamertag.length > 50) {
            return interaction.editReply({
                content: "Gamertag must be between 3 and 50 characters."
            });
        }

        try {
            const [rows] = await db.query(
                "SELECT xbox_gamertag FROM players WHERE discord_id = ?",
                [discordId]
            );

            if (rows.length > 0) {
                return interaction.editReply({
                    content: `You are already linked as **${rows[0].xbox_gamertag}**.`
                });
            }

            const [gamertagRows] = await db.query(
                `SELECT discord_id, xbox_gamertag
                 FROM players
                 WHERE LOWER(xbox_gamertag) = LOWER(?)
                 LIMIT 1`,
                [gamertag]
            );

            if (gamertagRows.length > 0) {
                return interaction.editReply({
                    content: "That gamertag is already linked to another Discord account."
                });
            }

            await db.query(
                `INSERT INTO players (discord_id, xbox_gamertag, xp, level, tokens)
                 VALUES (?, ?, 0, 'Bronze', 0)`,
                [discordId, gamertag]
            );

            const embed = new EmbedBuilder()
                .setTitle("Account Linked")
                .setColor("#00ff99")
                .setDescription("Your Discord account is now linked to the DayZ bot.")
                .addFields(
                    { name: "Discord", value: `<@${discordId}>`, inline: true },
                    { name: "Gamertag", value: gamertag, inline: true },
                    { name: "Level", value: "Bronze", inline: true },
                    { name: "XP", value: "0", inline: true },
                    { name: "Tokens", value: "0", inline: true }
                )
                .setFooter({ text: "You can now use all bot features." });

            await interaction.user.send(
                [
                    "Welcome to T.O.W.L. Your Discord is now linked to your Xbox gamertag.",
                    "",
                    `Panel: ${PANEL_URL}`,
                    `Phone app: open the panel on your phone, then use Add to Home Screen.`,
                    "Quick commands: /shopspawn, /tokens, /report, /card",
                    `${fieldGuideLine()}`,
                    "",
                    "Start path:",
                    "1. Open the panel.",
                    "2. Read What Is T.O.W.L? and the Field Guide.",
                    "3. Set your delivery point with /shopspawn when ready.",
                    "4. Bring proof if you need admin help.",
                    "",
                    "Quick rule of thumb: play fair, keep raids legit, respect White/Baby Deer flags, and do not abuse teleports, vaults, bunkers or rescue support."
                ].join("\n")
            ).catch(() => {});

            return interaction.editReply({ embeds: [embed] });
        } catch (err) {
            console.error("Link command error:", err);
            return interaction.editReply({
                content: "Failed to link your account. Please try again later."
            });
        }
    }
};
