const db = require("../database.js");

async function increment(discordId, field, amount = 1) {
    await db.query(
        `UPDATE players
         SET ${field} = ${field} + ?
         WHERE discord_id = ?`,
        [amount, discordId]
    );
}

module.exports = {
    addKill: (discordId) => increment(discordId, "kills"),
    addDeath: (discordId) => increment(discordId, "deaths"),
    addHeadshot: (discordId) => increment(discordId, "headshots"),
    addInfectedKill: (discordId) => increment(discordId, "infected_killed"),
    addDamageDealt: (discordId, dmg) => increment(discordId, "damage_dealt", dmg),
    addDamageTaken: (discordId, dmg) => increment(discordId, "damage_taken", dmg),
    addWolfKill: (discordId) => increment(discordId, "wolves_killed"),
    addBearKill: (discordId) => increment(discordId, "bears_killed"),
    addFireplace: (discordId) => increment(discordId, "fireplaces"),
    addPlacement: (discordId) => increment(discordId, "placements"),
    addBuild: (discordId) => increment(discordId, "structures_built"),
    addDismantle: (discordId) => increment(discordId, "structures_dismantled"),
    addDistance: (discordId, meters) => increment(discordId, "distance_travelled", meters),
    markConnected: async (discordId) => {
        await db.query(
            "UPDATE players SET last_connected_at = NOW() WHERE discord_id = ?",
            [discordId]
        );
    },
    markDisconnected: async (discordId) => {
        await db.query(
            `UPDATE players
             SET time_played_seconds = time_played_seconds + GREATEST(0, TIMESTAMPDIFF(SECOND, last_connected_at, NOW())),
                 last_connected_at = NULL
             WHERE discord_id = ?
               AND last_connected_at IS NOT NULL`,
            [discordId]
        );
    }
};
