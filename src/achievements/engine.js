const db = require("../database.js");
const ACHIEVEMENTS = require("./achievements.js");
const { addXP } = require("../quests/levelEngine.js");

async function checkAchievements(discordId, client) {
    const [players] = await db.query(
        "SELECT * FROM players WHERE discord_id = ?",
        [discordId]
    );

    if (!players.length) return [];

    const player = players[0];
    const unlocked = [];

    for (const achievement of ACHIEVEMENTS) {
        const currentValue = Number(player[achievement.stat] || 0);

        if (currentValue < achievement.target) continue;

        const [existing] = await db.query(
            `SELECT id FROM player_achievements
             WHERE discord_id = ? AND achievement_code = ?`,
            [discordId, achievement.code]
        );

        if (existing.length) continue;

        const [insertResult] = await db.query(
            `INSERT IGNORE INTO player_achievements
             (discord_id, achievement_code, completed, completed_at)
             VALUES (?, ?, 1, NOW())`,
            [discordId, achievement.code]
        );

        if (insertResult.affectedRows === 0) continue;

        if (achievement.tokens > 0) {
            await db.query(
                "UPDATE players SET tokens = tokens + ? WHERE discord_id = ?",
                [achievement.tokens, discordId]
            );
        }

        if (achievement.xp > 0) {
            await addXP(discordId, achievement.xp, client, `Achievement: ${achievement.name}`);
        }

        unlocked.push(achievement);

        const user = await client.users.fetch(discordId).catch(() => null);
        if (user) {
            await user.send(
                `━━━━━━━━━━━━━━━━━━━━━━\n\n` +
                `🏆 **ACHIEVEMENT UNLOCKED**\n\n` +
                `${achievement.name}\n\n` +
                `Reward\n` +
                `+${achievement.xp} XP\n` +
                `+${achievement.tokens} Tokens\n\n` +
                `Your story continues...\n\n` +
                `━━━━━━━━━━━━━━━━━━━━━━`
            ).catch(() => {});
        }
    }

    return unlocked;
}

module.exports = { checkAchievements };
