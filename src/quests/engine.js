const db = require("../database.js");
const { QUESTS } = require("./quests.js");
const { LEVELS } = require("./levels.js");
const { addXP } = require("./levelEngine.js");

async function getPlayer(discordId) {
    const [rows] = await db.query(
        "SELECT * FROM players WHERE discord_id = ?",
        [discordId]
    );
    return rows[0];
}

function getQuestByCode(code) {
    return QUESTS.find(q => q.code === code);
}

async function startQuest(discordId, questCode) {
    const quest = getQuestByCode(questCode);
    if (!quest) return { error: "Quest not found." };

    const player = await getPlayer(discordId);
    if (!player) return { error: "Player not found." };

    const playerLevelIndex = LEVELS.indexOf(player.level);
    const requiredLevel = quest.required_level || "Bronze";
    const requiredLevelIndex = LEVELS.indexOf(requiredLevel);

    if (playerLevelIndex < requiredLevelIndex) {
        return { error: `You must be **${requiredLevel}** to start this quest.` };
    }

    await db.query(
        `INSERT INTO quest_progress (player_id, quest_id, status, progress, target)
         SELECT ?, id, 'in_progress', 0, ?
         FROM quests WHERE code = ?
         ON DUPLICATE KEY UPDATE status='in_progress', progress=0, target=?`,
        [player.id, quest.target, questCode, quest.target]
    );

    return { success: true, quest };
}

async function updateQuestProgress(discordId, questCode, amount, client) {
    const player = await getPlayer(discordId);
    if (!player) return;

    const quest = getQuestByCode(questCode);
    if (!quest) return;

    await db.query(
        `INSERT INTO quest_progress (player_id, quest_id, status, progress, target)
         SELECT ?, id, 'in_progress', 0, ?
         FROM quests WHERE code = ?
         ON DUPLICATE KEY UPDATE
           status = IF(status='not_started','in_progress',status),
           target = VALUES(target)`,
        [player.id, quest.target, questCode]
    );

    const [rows] = await db.query(
        `SELECT qp.*, q.reward_tokens, q.reward_role
         FROM quest_progress qp
         JOIN quests q ON q.id = qp.quest_id
         WHERE qp.player_id = ? AND q.code = ?`,
        [player.id, questCode]
    );

    const progress = rows[0];
    if (!progress || progress.status !== "in_progress") return;

    const newProgress = progress.progress + amount;

    if (newProgress >= progress.target) {
    const [result] = await db.query(
        `UPDATE quest_progress
         SET status='completed', progress=target
         WHERE id=? AND status='in_progress'`,
        [progress.id]
    );

    if (result.affectedRows === 0) {
        return;
    }

        const xpReward = progress.reward_tokens * 2;

        if (Number(progress.reward_tokens) > 0) {
            await db.query(
                "UPDATE players SET tokens = tokens + ? WHERE discord_id = ?",
                [Number(progress.reward_tokens), discordId]
            );
        }

        await addXP(discordId, xpReward, client, `Quest Complete: ${questCode}`);

        return {
            completed: true,
            reward_tokens: progress.reward_tokens,
            xp_reward: xpReward,
            reward_role: progress.reward_role
        };
    }

    await db.query(
        `UPDATE quest_progress SET progress=? WHERE id=?`,
        [newProgress, progress.id]
    );

    return { completed: false, progress: newProgress };
}

module.exports = {
    getPlayer,
    getQuestByCode,
    startQuest,
    updateQuestProgress
};
