function getPlayer(line) {
    const m = line.match(/Player\s+"([^"]+)"/i);
    return m ? m[1] : null;
}

function getPos(line) {
    const m = line.match(/pos=<([\d.\-]+),\s*([\d.\-]+),\s*([\d.\-]+)>/);
    if (!m) return null;

    return {
        x: parseFloat(m[1]),
        y: parseFloat(m[2]),
        z: parseFloat(m[3])
    };
}

module.exports = {
    parse(line) {
        const events = [];

        if (
            !line ||
            line.includes("AdminLog started") ||
            line.includes("#####") ||
            line.includes("[PLAYER LIST]") ||
            line.includes("Active Players")
        ) {
            return events;
        }

        const player = getPlayer(line);
        const pos = getPos(line);

        // CONNECT
        if (/\b(?:connected|is connected|has connected)\b/i.test(line) && !/\bdisconnected\b/i.test(line)) {
            if (player && pos) {
                events.push({ type: "connect", player, ...pos });
                events.push({ type: "position", player, ...pos });
            } else if (player) {
                events.push({ type: "connect", player });
            }
            return events;
        }

        // DISCONNECT
        if (/\b(?:disconnected|has been disconnected|lost connection)\b/i.test(line)) {
            if (player) events.push({ type: "disconnect", player, ...(pos || {}) });
            return events;
        }

        // PLAYER LIST POSITION
        if (line.includes("pos=<") && !line.includes("hit by") && !line.includes("placed") && !line.includes("built") && !line.includes("dismantled") && !line.includes("killed") && !line.includes("raised") && !line.includes("lowered") && !line.includes("folded") && !line.includes("packed") && !line.includes("committed suicide") && !line.includes("bled out") && !line.includes(" died.") && !line.includes("is unconscious")) {
            if (player && pos) events.push({ type: "position", player, ...pos });
            return events;
        }

        // PLACEMENT / FIREPLACE
        if (line.includes(" placed ")) {
            if (player && pos) {
                const m = line.match(/placed\s+(.+?)(?:<[^>]+>)?$/);
                const object = m ? m[1].trim() : "Unknown";

                events.push({
                    type: object.toLowerCase().includes("fireplace") ? "fireplace" : "placement",
                    player,
                    object,
                    ...pos
                });
            }
            return events;
        }

        // BUILD
        if (line.includes(" built ")) {
            if (player && pos) {
                const m = line.match(/built\s+(.+?)(?:\s+with\s+(.+))?$/);
                events.push({
                    type: "build",
                    player,
                    object: m ? m[1].trim() : "Unknown",
                    tool: m && m[2] ? m[2].trim() : null,
                    ...pos
                });
            }
            return events;
        }

        // FLAG RAISED / LOWERED
        if (line.includes(" raised ") || line.includes(" lowered ")) {
            if (player && pos) {
                const raised = line.includes(" raised ");
                const m = line.match(/(?:raised|lowered)\s+([A-Za-z0-9_]+)(?:\s+on\s+TerritoryFlag|\s+at\s+pos|$)/i);
                const flag = m ? m[1].trim() : "Unknown";

                events.push({
                    type: raised ? "flagRaised" : "flagLowered",
                    player,
                    flag,
                    object: flag,
                    ...pos
                });
            }
            return events;
        }

        // DISMANTLE
        if (line.includes(" dismantled ")) {
            if (player && pos) {
                const m = line.match(/dismantled\s+(.+?)(?:\s+with\s+(.+))?$/);
                events.push({
                    type: "dismantle",
                    player,
                    object: m ? m[1].trim() : "Unknown",
                    tool: m && m[2] ? m[2].trim() : null,
                    ...pos
                });
            }
            return events;
        }

        // FOLD / PACK
        if (line.includes(" folded ") || line.includes(" packed ")) {
            if (player && pos) {
                const m = line.match(/(?:folded|packed)\s+(.+?)(?:\s+with\s+(.+?))?(?:\s+at\s+pos|$)/i);
                events.push({
                    type: "folded",
                    player,
                    object: m ? m[1].trim() : "Unknown",
                    tool: m && m[2] ? m[2].trim() : null,
                    ...pos
                });
            }
            return events;
        }

        // UNCONSCIOUS
        if (line.includes("is unconscious")) {
            if (player) events.push({ type: "unconscious", player, ...(pos || {}) });
            return events;
        }

        // CONSCIOUS
        if (line.includes("regained consciousness")) {
            if (player) events.push({ type: "conscious", player, ...(pos || {}) });
            return events;
        }

        // PLAYER HIT OLD FORMAT
        if (line.includes("hit Player")) {
            const m = line.match(/Player\s+"([^"]+)".*hit Player\s+"([^"]+)".*for\s+([\d.\-]+)\s+damage.*with\s+(.+?)(?:\s+from|$)/);
            if (m) {
                const hitLocation = line.match(/\b(?:into|in)\s+(Head|Torso|LeftArm|RightArm|LeftLeg|RightLeg|Brain|Neck)\b/i);
                events.push({
                    type: "hit",
                    attacker: m[1],
                    victim: m[2],
                    damage: parseFloat(m[3]),
                    weapon: m[4].trim(),
                    hitLocation: hitLocation ? hitLocation[1] : null,
                    ...(pos || {})
                });
            }
            return events;
        }

        // PLAYER HIT ADM FORMAT
        if (line.includes(" hit by ")) {
            const m = line.match(/Player\s+"([^"]+)".*\[HP:\s*([\d.\-]+)\]\s+hit by Player\s+"([^"]+)".*?(?:into\s+([A-Za-z]+)\(\d+\)\s+)?for\s+([\d.\-]+)\s+damage\s+\(([^)]+)\)(?:\s+with\s+(.+?))?(?:\s+from\s+([\d.\-]+)\s+meters?)?(?:\s+at\s+pos|$)/i);
            if (m) {
                events.push({
                    type: "hit",
                    victim: m[1],
                    hp: parseFloat(m[2]),
                    attacker: m[3],
                    hitLocation: m[4] || null,
                    damage: parseFloat(m[5]),
                    ammo: m[6],
                    weapon: m[7] || "Unknown",
                    distance: m[8] ? parseFloat(m[8]) : null,
                    ...(pos || {})
                });
            }
            return events;
        }

        // INFECTED KILL
        if (line.includes(" killed ") && !line.includes(" killed by ") && /infected|zombie/i.test(line)) {
            const m = line.match(/Player\s+"([^"]+)".*killed\s+(.+?)(?:\s+with\s+(.+?))?(?:\s+from\s+[\d.\-]+\s+meters?|\s+at\s+pos|$)/i);
            if (m) {
                events.push({
                    type: "infectedKill",
                    killer: m[1],
                    infected: m[2].trim(),
                    weapon: m[3] ? m[3].trim() : "Unknown"
                });
            }
            return events;
        }

        // PLAYER KILL OLD FORMAT
        if (line.includes("killed Player")) {
            const m = line.match(/Player\s+"([^"]+)".*killed Player\s+"([^"]+)".*with\s+(.+?)(?:\s+at\s+pos|$)/);
            if (m) {
                events.push({
                    type: "kill",
                    killer: m[1],
                    victim: m[2],
                    weapon: m[3].trim(),
                    ...(pos || {})
                });
            }
            return events;
        }

        // PVE DEATH ADM FORMAT
        if (line.includes(" killed by ") && !line.includes("killed by Player")) {
            const m = line.match(/Player\s+"([^"]+)".*killed by\s+(.+?)(?:\s+with\s+(.+?))?(?:\s+from\s+[\d.\-]+\s+meters?|\s+at\s+pos|$)/i);
            if (m) {
                events.push({
                    type: "death",
                    player: m[1],
                    cause: m[2].trim(),
                    weapon: m[3] ? m[3].trim() : null,
                    ...(pos || {})
                });
            }
            return events;
        }

        // PLAYER KILL ADM FORMAT
        if (line.includes(" killed by ")) {
            const m = line.match(/Player\s+"([^"]+)".*killed by Player\s+"([^"]+)".*with\s+(.+?)(?:\s+from\s+([\d.\-]+)\s+meters?|\s+at\s+pos|$)/i);
            if (m && m[1] && m[2]) {
                events.push({
                    type: "kill",
                    victim: m[1],
                    killer: m[2],
                    weapon: m[3].trim(),
                    distance: m[4] ? parseFloat(m[4]) : null,
                    ...(pos || {})
                });
            }
            return events;
        }

        // ANIMAL KILL
        if (line.includes(" killed ") && !line.includes(" killed Player") && !line.includes(" killed by ")) {
            const m = line.match(/Player\s+"([^"]+)".*killed\s+(.+?)(?:\s+with\s+(.+?))?(?:\s+at\s+pos|$)/i);
            if (m) {
                events.push({
                    type: "animalKill",
                    killer: m[1],
                    animal: m[2].trim(),
                    weapon: m[3] ? m[3].trim() : "Unknown"
                });
            }
            return events;
        }

        // SUICIDE
        if (line.includes("committed suicide")) {
            if (player) events.push({ type: "suicide", player, ...(pos || {}) });
            return events;
        }

        // BLED OUT
        if (line.includes("bled out")) {
            if (player) events.push({ type: "bledOut", player, ...(pos || {}) });
            return events;
        }

        // GENERIC DEATH
        if (line.includes(" died.") || line.includes(" killed by Infected")) {
            if (player) events.push({ type: "death", player, cause: line.includes("killed by Infected") ? "Infected" : "unknown", ...(pos || {}) });
            return events;
        }

        return events;
    }
};
