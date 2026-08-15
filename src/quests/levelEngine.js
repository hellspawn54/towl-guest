const db = require("../database.js");
const { LEVELS, PROGRESSION_LEVELS, LEVEL_XP } = require("./levels.js");

const tokenRewards = {
    Bronze: 10,
    Silver: 15,
    Gold: 20,
    Platinum: 40,
    Diamond: 60,
    Legendary: 0
};

async function addXP(discordId, amount, client, reason = "Unknown") {
    amount = Number(amount || 0);

    if (amount <= 0) {
        return;
    }

    console.log(`[XP] ${discordId} +${amount} XP (${reason})`);

    const [rows] = await db.query(
        "SELECT * FROM players WHERE discord_id = ?",
        [discordId]
    );

    if (!rows.length) return;

    const player = rows[0];
    const oldLevel = LEVELS.includes(player.level) ? player.level : "Bronze";
    const currentXP = Number(player.xp || 0);
    const newXP = currentXP + Number(amount || 0);

    let bestLevel = oldLevel;

    for (const level of PROGRESSION_LEVELS) {
        if (newXP >= LEVEL_XP[level]) {
            bestLevel = level;
        }
    }

    await db.query(
        "UPDATE players SET xp = ? WHERE discord_id = ?",
        [newXP, discordId]
    );

    if (bestLevel !== oldLevel) {
        await levelUp(discordId, bestLevel, client);
    }
}

async function levelUp(discordId, newLevel, client) {
    const [rows] = await db.query(
        "SELECT level FROM players WHERE discord_id = ?",
        [discordId]
    );

    if (!rows.length) return;

    const oldLevel = LEVELS.includes(rows[0].level) ? rows[0].level : "Bronze";

    const oldIndex = LEVELS.indexOf(oldLevel);
    const newIndex = LEVELS.indexOf(newLevel);

      if (newIndex <= oldIndex) {
          return;
        }

    await db.query(
        "UPDATE players SET level = ? WHERE discord_id = ?",
        [newLevel, discordId]
    );

    let totalReward = 0;

    for (let i = oldIndex + 1; i <= newIndex; i++) {
        totalReward += tokenRewards[LEVELS[i]] || 0;
    }

    if (totalReward > 0) {
        await db.query(
            "UPDATE players SET tokens = tokens + ? WHERE discord_id = ?",
            [totalReward, discordId]
        );
    }

    const guild = client.guilds.cache.get(process.env.GUILD_ID);
    if (!guild) return;

    const member = await guild.members.fetch(discordId).catch(() => null);
    if (member) {
        for (const lvl of LEVELS) {
            const role = guild.roles.cache.find(r => r.name.toLowerCase() === lvl.toLowerCase());
            if (role) await member.roles.remove(role).catch(() => {});
        }

        const newRole = guild.roles.cache.find(r => r.name.toLowerCase() === newLevel.toLowerCase());
        if (newRole) await member.roles.add(newRole).catch(() => {});
    }

    const user = await client.users.fetch(discordId).catch(() => null);
    if (user) {
        user.send(
            `══════════════════════\n\n` +
            `        T.O.W.L\n\n` +
            `  Another chapter\n` +
            `  of your story\n` +
            `  has been written.\n\n` +
            ` Rank Up\n\n` +
            `You are now **${newLevel}**\n\n` +
            `Reward\n\n` +
            `+${totalReward} Tokens\n\n` +
            `Your journey continues...\n\n` +
            `══════════════════════`
        ).catch(() => {});
    }

    console.log(`⬆️ ${discordId} ranked up from ${oldLevel} to ${newLevel} (+${totalReward} tokens)`);
}

module.exports = { addXP, levelUp };
