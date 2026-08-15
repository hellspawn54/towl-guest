const intelligencePhase3 = require("./intelligence/intelligencePhase3Service.js");
const stats = require("./stats/statsEngine.js");
const achievements = require("./achievements/engine.js");
const handleFireplaceDM = require("./fireplaceHandler.js");
const questEngine = require("./quests/engine.js");
const db = require("./database.js");
const { addXP } = require("./quests/levelEngine.js");
const { checkPlayerPosition } = require("./discovery/liveDiscoveryService.js");
const guardService = require("./guard/guardService.js");
const baseStructures = require("./baseStructures/baseStructureService.js");
const intelligenceCore=require("./intelligence/intelligenceCoreService.js");
const exploitWatch=require("./intelligence/exploitWatchService.js");
const factionAutomation=require("./factions/factionAutomationService.js");
const discordFeeds=require("./discord/feedService.js");

const COMBAT_CREDIT_WINDOW_MS = Math.max(
    30,
    Number(process.env.KILL_CREDIT_WINDOW_SECONDS || 180)
) * 1000;
const GENERIC_DEATH_DELAY_MS = 2500;
const SESSION_CASH_INTERVAL_MINUTES = Math.max(
    1,
    Number(process.env.CONNECTION_CASH_INTERVAL_MINUTES || 5)
);
const SESSION_CASH_PER_INTERVAL = Math.max(
    0,
    Number(process.env.CONNECTION_CASH_PER_INTERVAL || 50)
);

class EventDispatcher {
    constructor(client) {
        this.client = client;
        guardService.setClient(client);
        exploitWatch.setClient(client);
        this.EVENT_CHANNEL = process.env.EVENT_CHANNEL_ID || "1517701634732593202";
        this.KILLFEED_CHANNEL = process.env.KILLFEED_CHANNEL_ID || "1528243702714339449";
        this.KILLFEED_CHANNEL_NAME = process.env.KILLFEED_CHANNEL_NAME || "towl-killfeed";
        this.PVE_DEATHS_CHANNEL = process.env.PVE_DEATHS_CHANNEL_ID || null;
        this.PVE_DEATHS_CHANNEL_NAME = process.env.PVE_DEATHS_CHANNEL_NAME || "pve-deaths";
        this.CONNECTIONS_CHANNEL = process.env.CONNECTIONS_CHANNEL_ID || this.EVENT_CHANNEL;
        this.CONNECTIONS_CHANNEL_NAME = process.env.CONNECTIONS_CHANNEL_NAME || "connections";
        this.lastPositions = new Map();
        this.activeSessions = new Map();
        this.recentCombat = new Map();
        this.pendingPveDeaths = new Map();
    }

    async resolveChannel(channelId, fallbackName = null) {
        if (channelId) {
            const cached = this.client.channels.cache.get(channelId);
            if (cached) return cached;
            const fetched = await this.client.channels.fetch(channelId).catch(() => null);
            if (fetched) return fetched;
        }

        if (!fallbackName) return null;
        const needle = String(fallbackName).toLowerCase();
        const cachedByName = this.client.channels.cache.find(channel =>
            String(channel?.name || "").toLowerCase().includes(needle)
        );
        if (cachedByName) return cachedByName;

        for (const guild of this.client.guilds.cache.values()) {
            const channels = await guild.channels.fetch().catch(() => null);
            const found = channels?.find(channel =>
                String(channel?.name || "").toLowerCase().includes(needle)
            );
            if (found) return found;
        }

        return null;
    }

    sendToChannel(message) {
        const channel = this.client.channels.cache.get(this.EVENT_CHANNEL);
        if (channel) {
            channel.send(message).catch(error => {
                console.warn(`[DISCORD] Failed to send to event channel ${this.EVENT_CHANNEL}: ${error.message}`);
            });
            return;
        }

        this.client.channels.fetch(this.EVENT_CHANNEL)
            .then(fetched => fetched?.send(message))
            .catch(error => {
                console.warn(`[DISCORD] Event channel ${this.EVENT_CHANNEL} unavailable: ${error.message}`);
            });
    }

    async sendToChannelId(channelId, message, fallbackName = null) {
        const channel = await this.resolveChannel(channelId, fallbackName);
        if (!channel) {
            console.warn(`[DISCORD] Channel not found for ${fallbackName || channelId || "unknown target"}`);
            return;
        }
        await channel.send(message).catch(error => {
            console.warn(`[DISCORD] Failed to send to ${channelId || fallbackName}: ${error.message}`);
        });
    }

    async sendKillfeed(message) {
        await this.sendToChannelId(this.KILLFEED_CHANNEL, message, this.KILLFEED_CHANNEL_NAME);
    }

    async sendPveDeath(message) {
        await this.sendToChannelId(this.PVE_DEATHS_CHANNEL, message, this.PVE_DEATHS_CHANNEL_NAME);
    }

    async sendConnectionFeed(message) {
        await this.sendToChannelId(this.CONNECTIONS_CHANNEL, message, this.CONNECTIONS_CHANNEL_NAME);
    }

    primaryGuild() {
        return this.client.guilds.cache.first() || null;
    }

    async sendFeedEvent(type, event, publicKey, privateKey = null, fallbackPosition = null) {
        const guild = this.primaryGuild();
        if (!guild) return false;
        const publicEmbed = await discordFeeds.eventEmbed(guild, type, event, { fallbackPosition });
        const publicSent = await discordFeeds.send(guild, publicKey, { embeds: [publicEmbed] }).catch(error => {
            console.warn(`[DISCORD FEED] ${publicKey}: ${error.message}`);
            return false;
        });
        if (privateKey) {
            const privateEmbed = await discordFeeds.eventEmbed(guild, type, event, { privateRecord: true, fallbackPosition });
            await discordFeeds.send(guild, privateKey, { embeds: [privateEmbed] }).catch(error => {
                console.warn(`[DISCORD FEED] ${privateKey}: ${error.message}`);
            });
        }
        return publicSent;
    }

    fieldPost(title, lines = []) {
        return [
            title,
            "━━━━━━━━━━━━━━━━━━━━",
            ...lines.filter(Boolean)
        ].join("\n");
    }

    formatKillfeed(killer, victim, weapon, note = null) {
        return this.fieldPost("☠️ **T.O.W.L KILL CONFIRMED**", [
            `**Hunter:** ${killer}`,
            `**Fallen:** ${victim}`,
            `**Weapon:** ${weapon || "Unknown"}`,
            note ? `**Signal Note:** ${note}` : "**Signal Note:** Clean combat credit",
        ]);
    }

    formatPveDeath(player, cause = null) {
        const known = String(cause || "").trim();
        return this.fieldPost("🧟 **T.O.W.L SURVIVOR LOST**", [
            `**Survivor:** ${player}`,
            `**Cause:** ${known && known !== "unknown" ? known : "Unknown field hazard"}`,
            "**Location:** Withheld",
        ]);
    }

    formatWorldFeed(title, rows) {
        return this.fieldPost(title, rows);
    }

    async checkDiscordChannels() {
        const checks = [
            ["event", this.EVENT_CHANNEL, null],
            ["killfeed", this.KILLFEED_CHANNEL, this.KILLFEED_CHANNEL_NAME],
            ["pve-deaths", this.PVE_DEATHS_CHANNEL, this.PVE_DEATHS_CHANNEL_NAME],
            ["connections", this.CONNECTIONS_CHANNEL, this.CONNECTIONS_CHANNEL_NAME],
        ];

        const results = [];
        for (const [label, channelId, fallbackName] of checks) {
            const channel = await this.resolveChannel(channelId, fallbackName);
            if (!channel) {
                console.warn(`[DISCORD] ${label} channel not found (${channelId || fallbackName || "not configured"})`);
                results.push({
                    label,
                    configured: channelId || fallbackName || null,
                    ok: false,
                    can_view: false,
                    can_send: false,
                    name: null,
                    id: null,
                    error: "channel_not_found"
                });
                continue;
            }

            const permissions = channel.guild?.members?.me
                ? channel.permissionsFor(channel.guild.members.me)
                : null;
            const canSend = permissions ? permissions.has("SendMessages") : true;
            const canView = permissions ? permissions.has("ViewChannel") : true;
            console.log(`[DISCORD] ${label} channel OK: #${channel.name || channel.id} view=${canView} send=${canSend}`);
            if (!canView || !canSend) {
                console.warn(`[DISCORD] ${label} channel permissions need attention: #${channel.name || channel.id}`);
            }
            results.push({
                label,
                configured: channelId || fallbackName || null,
                ok: Boolean(canView && canSend),
                can_view: Boolean(canView),
                can_send: Boolean(canSend),
                name: channel.name || null,
                id: channel.id || null,
                error: canView && canSend ? null : "permission_warning"
            });
        }

        global.towlDiscordChannels = {
            checked_at: new Date().toISOString(),
            total: results.length,
            ok: results.filter(result => result.ok).length,
            channels: results
        };
    }

    async getDiscordId(gamertag) {
        const [rows] = await db.query(
            "SELECT discord_id FROM players WHERE LOWER(xbox_gamertag) = LOWER(?)",
            [gamertag]
        );

        return rows.length ? rows[0].discord_id : null;
    }

    rememberCombat(event) {
        if (!event.attacker || !event.victim) return;
        this.recentCombat.set(String(event.victim).toLowerCase(), {
            attacker: event.attacker,
            victim: event.victim,
            weapon: event.weapon || event.ammo || "Unknown",
            damage: event.damage || 0,
            hitLocation: event.hitLocation || null,
            at: Date.now()
        });
    }

    recentAttackerFor(player) {
        const key = String(player || "").toLowerCase();
        const combat = this.recentCombat.get(key);
        if (!combat) return null;
        if (Date.now() - combat.at > COMBAT_CREDIT_WINDOW_MS) {
            this.recentCombat.delete(key);
            return null;
        }
        return combat;
    }

    clearCombat(player) {
        this.recentCombat.delete(String(player || "").toLowerCase());
    }

    travelKey(player) {
        return String(player || "").trim().toLowerCase();
    }

    resetTravelBaseline(player) {
        const key = this.travelKey(player);
        if (key) this.lastPositions.delete(key);
    }

    sessionKey(player) {
        return String(player || "").trim().toLowerCase();
    }

    formatClock(date = new Date()) {
        return date.toLocaleTimeString("en-NZ", {
            hour: "numeric",
            minute: "2-digit",
            second: "2-digit",
            hour12: true,
            timeZone: process.env.TZ || "Pacific/Auckland"
        }).toLowerCase();
    }

    formatDuration(ms) {
        const totalSeconds = Math.max(0, Math.floor(Number(ms || 0) / 1000));
        const hours = Math.floor(totalSeconds / 3600);
        const minutes = Math.floor((totalSeconds % 3600) / 60);
        const seconds = totalSeconds % 60;
        return `${String(hours).padStart(2, "0")}H ${String(minutes).padStart(2, "0")}M ${String(seconds).padStart(2, "0")}S`;
    }

    displayedSessionCash(ms) {
        const minutes = Math.max(0, Number(ms || 0) / 60000);
        return Math.round(minutes / SESSION_CASH_INTERVAL_MINUTES) * SESSION_CASH_PER_INTERVAL;
    }

    eventPosition(event) {
        if ([event?.x, event?.y, event?.z].every(value => Number.isFinite(Number(value)))) {
            return {
                x: Number(event.x),
                y: Number(event.y),
                z: Number(event.z)
            };
        }
        return this.lastPositions.get(this.travelKey(event?.player)) || null;
    }

    formatLocation(position) {
        if (!position) return "Unknown";
        return `${Number(position.x).toFixed(1)};${Number(position.y).toFixed(1)};${Number(position.z || 0).toFixed(1)}`;
    }

    async activeMapLabel() {
        const key = await guardService.activeMap().catch(() => "unknown");
        return {
            chernarusplus: "ChernarusPlus",
            sakhal: "Sakhal",
            livonia: "Livonia",
            enoch: "Livonia",
        }[String(key).toLowerCase()] || String(key || "Unknown");
    }

    async handleConnection(event) {
        const now = Date.now();
        const key = this.sessionKey(event.player);
        if (key) {
            this.activeSessions.set(key, {
                connectedAt: now,
                player: event.player
            });
        }
        this.setTravelBaseline(event);
        const mapLabel = await this.activeMapLabel();
        const publicSent = await this.sendFeedEvent("connect", event, "connections", "guard_sessions", this.eventPosition(event));
        if (publicSent) return;
        await this.sendConnectionFeed(
            `🟢 **T.O.W.L FIELD LINK // ONLINE**\n` +
            `━━━━━━━━━━━━━━━━━━━━\n` +
            `**Survivor:** ${event.player}\n` +
            `**Signal:** Connected to the network\n` +
            `**Time:** ${this.formatClock(new Date(now))}\n` +
            `**Terrain:** ${mapLabel}\n` +
            `**Watch Status:** Tracking session`
        );
    }

    async handleDisconnection(event) {
        const now = Date.now();
        const key = this.sessionKey(event.player);
        const session = this.activeSessions.get(key);
        if (key) this.activeSessions.delete(key);
        const connectedAt = session?.connectedAt || now;
        const durationMs = Math.max(0, now - connectedAt);
        const position = this.eventPosition(event);
        const mapLabel = await this.activeMapLabel();
        const feedEvent = { ...event, session: this.formatDuration(durationMs) };
        const publicSent = await this.sendFeedEvent("disconnect", feedEvent, "connections", "guard_sessions", position);
        if (publicSent) {
            this.resetTravelBaseline(event.player);
            return;
        }
        await this.sendConnectionFeed(
            `🔴 **T.O.W.L FIELD LINK // OFFLINE**\n` +
            `━━━━━━━━━━━━━━━━━━━━\n` +
            `**Survivor:** ${event.player}\n` +
            `**Signal:** Disconnected from the network\n` +
            `**Time:** ${this.formatClock(new Date(now))}\n` +
            `**Terrain:** ${mapLabel}\n` +
            `**Session:** ${this.formatDuration(durationMs)}\n` +
            `**Last Ping:** ${this.formatLocation(position)}\n` +
            `**Patrol Credit:** ${this.displayedSessionCash(durationMs)}`
        );
        this.resetTravelBaseline(event.player);
    }

    setTravelBaseline(event) {
        if (!event || !event.player) return;
        const hasPosition = [event.x, event.y, event.z].every(value => Number.isFinite(Number(value)));
        if (!hasPosition) {
            this.resetTravelBaseline(event.player);
            return;
        }
        this.lastPositions.set(this.travelKey(event.player), {
            x: Number(event.x),
            y: Number(event.y),
            z: Number(event.z)
        });
    }

    cancelPendingPveDeath(player) {
        const key = String(player || "").toLowerCase();
        const pending = this.pendingPveDeaths.get(key);
        if (!pending) return false;
        clearTimeout(pending.timer);
        this.pendingPveDeaths.delete(key);
        return true;
    }

    schedulePveDeath(player, message, discordId = null) {
        if (!player) return;
        this.cancelPendingPveDeath(player);
        const key = String(player).toLowerCase();
        const timer = setTimeout(async () => {
            try {
                this.pendingPveDeaths.delete(key);
                if (discordId) await stats.addDeath(discordId);
                await this.sendPveDeath(message);
            } catch (error) {
                console.warn(`[PVE DEATH] Delayed death post failed for ${player}: ${error.message}`);
            }
        }, GENERIC_DEATH_DELAY_MS);
        this.pendingPveDeaths.set(key, { timer, message, discordId });
    }

    async awardKill(killer, victim, weapon, reason = "Player Kill", message = null, sourceEvent = {}) {
        this.cancelPendingPveDeath(victim);
        const killerDiscordId = await this.getDiscordId(killer);
        const victimDiscordId = await this.getDiscordId(victim);

        if (killerDiscordId) {
            await addXP(killerDiscordId, 50, this.client, reason);
            await stats.addKill(killerDiscordId);
            await this.check(killerDiscordId);
            await questEngine.updateQuestProgress(killerDiscordId, "kill10players", 1, this.client);
            await questEngine.updateQuestProgress(killerDiscordId, "kill50players", 1, this.client);
        }

        if (victimDiscordId) {
            await stats.addDeath(victimDiscordId);
        }

        this.resetTravelBaseline(victim);
        this.clearCombat(victim);
        const killerPosition = this.lastPositions.get(this.travelKey(killer)) || null;
        const warReward = await factionAutomation.handleKill({
            killer,
            victim,
            weapon,
            position: killerPosition ? { ...killerPosition, mapKey: await guardService.activeMap() } : null,
            client: this.client
        }).catch(error => {
            console.warn(`[FACTION] War reward failed for ${killer}: ${error.message}`);
            return null;
        });
        if (warReward) {
            this.sendToChannel(this.formatWorldFeed("⚔️ **T.O.W.L FACTION WAR UPDATE**", [
                warReward.message
            ]));
        }
        const victimPosition = this.eventPosition({ ...sourceEvent, player: victim });
        const feedEvent = {
            ...sourceEvent, killer, victim, weapon,
            killerPosition,
            victimPosition
        };
        const publicSent = await this.sendFeedEvent("kill", feedEvent, "killfeed", "guard_combat", victimPosition);
        if (!publicSent) await this.sendKillfeed(message || this.formatKillfeed(killer, victim, weapon));
    }

    async handleUnfinishedCombatDeath(event, label) {
        const player = event.player || event.victim;
        if (!player) return false;

        const combat = this.recentAttackerFor(player);
        if (!combat || !combat.attacker || combat.attacker === player) return false;

        await this.awardKill(
            combat.attacker,
            player,
            combat.weapon,
            `Player Kill (${label})`,
            this.formatKillfeed(combat.attacker, player, combat.weapon, `Target was downed then ${label}`),
            event
        );
        return true;
    }

    async check(discordId) {
        if (discordId) {
            await achievements.checkAchievements(discordId, this.client);
        }
    }

    async dispatch(event) {
        try {
            if (!event || !event.type) return;

            if (event.type === "placement" && String(event.object || "").toLowerCase().includes("firework")) {
                const baseStructureMarker = await baseStructures
                    .detectFieldMarkerForGamertag(event.player, event.object, event.x, event.y, event.z, this.client)
                    .catch(error => {
                        console.error("[BASE STRUCTURE] Fireworks marker detection failed:", error.message);
                        return null;
                    });
                if (baseStructureMarker?.matched) {
                    console.log(`[BASE STRUCTURE] Fireworks marker captured for ${event.player}: ${baseStructureMarker.stage}`);
                    return;
                }
            }

            await guardService.handleEvent(event);
            const mapKey=await guardService.activeMap();
            await intelligenceCore.safeProcessEvent(event,{sourceSystem:"event_dispatcher",mapKey});
            await exploitWatch.handleEvent(event,{mapKey});
            if (event.type === "position") {
                try {
                    await intelligencePhase3.recordPresence(
                        event,
                        mapKey
                    );
                } catch (err) {
                    console.error("[CIS]", err.message);
                }
            }
            
            if (event.type === "fireplace") {
                await handleFireplaceDM(event.player, event.x, event.y, event.z, this.client);

                const discordId = await this.getDiscordId(event.player);

                if (discordId) {
                    await stats.addFireplace(discordId);
                    await this.check(discordId);
                    await questEngine.updateQuestProgress(discordId, "place10fireplaces", 1, this.client);
                }

                return;
            }

            if (event.type === "position") {
                await this.handleTravel(event);
                return;
            }

            if (event.type === "animalKill") {
                this.sendToChannel(this.formatWorldFeed("🐺 **T.O.W.L WILDERNESS CONTACT**", [
                    `**Survivor:** ${event.killer}`,
                    `**Threat:** ${event.animal}`,
                    `**Weapon:** ${event.weapon || "Unknown"}`
                ]));

                const discordId = await this.getDiscordId(event.killer);
                if (!discordId) return;

                const animal = String(event.animal || "").toLowerCase();

                if (animal.includes("wolf")) {
                    await stats.addWolfKill(discordId);
                    await this.check(discordId);
                    await questEngine.updateQuestProgress(discordId, "kill10wolves", 1, this.client);
                    await addXP(discordId, 20, this.client, "Wolf Kill");
                }

                if (animal.includes("bear")) {
                    await stats.addBearKill(discordId);
                    await this.check(discordId);
                    await questEngine.updateQuestProgress(discordId, "kill5bears", 1, this.client);
                    await addXP(discordId, 40, this.client, "Bear Kill");
                }

                return;
            }

            if (event.type === "infectedKill") {
                this.sendToChannel(this.formatWorldFeed("🧟 **T.O.W.L INFECTED CLEARED**", [
                    `**Survivor:** ${event.killer}`,
                    `**Infected:** ${event.infected}`,
                    `**Weapon:** ${event.weapon || "Unknown"}`
                ]));

                const discordId = await this.getDiscordId(event.killer);

                if (discordId) {
                    await stats.addInfectedKill(discordId);
                    await this.check(discordId);
                }

                return;
            }

            if (event.type === "kill") {
                await this.awardKill(event.killer, event.victim, event.weapon, "Player Kill", null, event);
                return;
            }

            if (event.type === "hit") {
                this.rememberCombat(event);
                await this.sendFeedEvent("hit", event, "combat", "guard_combat", this.eventPosition({ ...event, player: event.victim }));

                const attackerDiscordId = await this.getDiscordId(event.attacker);
                const victimDiscordId = await this.getDiscordId(event.victim);

                if (attackerDiscordId) {
                    await stats.addDamageDealt(attackerDiscordId, event.damage);
                    if (String(event.hitLocation || "").toLowerCase().includes("head")) {
                        await stats.addHeadshot(attackerDiscordId);
                        await this.check(attackerDiscordId);
                    }
                    await questEngine.updateQuestProgress(attackerDiscordId, "deal500damage", event.damage, this.client);
                }

                if (victimDiscordId) {
                    await stats.addDamageTaken(victimDiscordId, event.damage);
                }

                return;
            }

            if (event.type === "unconscious") {
                await this.sendFeedEvent("unconscious", event, "combat", "guard_combat", this.eventPosition(event));
                return;
            }

            if (event.type === "conscious") {
                await this.sendFeedEvent("conscious", event, "combat", "guard_combat", this.eventPosition(event));
                return;
            }

            if (event.type === "suicide") {
                this.cancelPendingPveDeath(event.player);
                this.resetTravelBaseline(event.player);
                if (await this.handleUnfinishedCombatDeath(event, "committed suicide")) return;
                const discordId = await this.getDiscordId(event.player);
                if (discordId) await stats.addDeath(discordId);
                if (!await this.sendFeedEvent("suicide", { ...event, cause: "Suicide" }, "survival", "guard_combat", this.eventPosition(event))) {
                    await this.sendPveDeath(this.formatPveDeath(event.player, "Suicide"));
                }
                return;
            }

            if (event.type === "bledOut") {
                this.cancelPendingPveDeath(event.player);
                this.resetTravelBaseline(event.player);
                if (await this.handleUnfinishedCombatDeath(event, "bled out")) return;
                const discordId = await this.getDiscordId(event.player);
                if (discordId) await stats.addDeath(discordId);
                if (!await this.sendFeedEvent("bledOut", { ...event, cause: "Bled out" }, "survival", "guard_combat", this.eventPosition(event))) {
                    await this.sendPveDeath(this.formatPveDeath(event.player, "Bled out"));
                }
                return;
            }

            if (event.type === "death") {
                this.resetTravelBaseline(event.player);
                if (await this.handleUnfinishedCombatDeath(event, "died")) return;
                const discordId = await this.getDiscordId(event.player);
                if (await this.sendFeedEvent("death", event, "survival", "guard_combat", this.eventPosition(event))) {
                    if (discordId) await stats.addDeath(discordId);
                    return;
                }
                this.schedulePveDeath(
                    event.player,
                    this.formatPveDeath(event.player, event.cause),
                    discordId
                );
                return;
            }

            if (event.type === "build") {
                const feedSent = await this.sendFeedEvent("build", event, "building", "guard_building", this.eventPosition(event));
                if (!feedSent) this.sendToChannel(this.formatWorldFeed("🔨 **T.O.W.L BUILD LOGGED**", [
                    `**Builder:** ${event.player}`,
                    `**Object:** ${event.object}`,
                    "**Status:** Structure activity recorded"
                ]));

                const discordId = await this.getDiscordId(event.player);

                if (discordId) {
                    await addXP(discordId, 10, this.client, "Build");
                    await stats.addBuild(discordId);
                    await this.check(discordId);
                    await questEngine.updateQuestProgress(discordId, "build25structures", 1, this.client);
                    await questEngine.updateQuestProgress(discordId, "build100structures", 1, this.client);
                }

                return;
            }

            if (event.type === "placement") {
                const feedSent = await this.sendFeedEvent("placement", event, "building", "guard_building", this.eventPosition(event));
                if (!feedSent) this.sendToChannel(this.formatWorldFeed("📦 **T.O.W.L PLACEMENT LOGGED**", [
                    `**Survivor:** ${event.player}`,
                    `**Object:** ${event.object}`,
                    "**Status:** Placement activity recorded"
                ]));

                const discordId = await this.getDiscordId(event.player);

                if (discordId) {
                    await stats.addPlacement(discordId);
                }

                return;
            }

            if (event.type === "dismantle") {
                const feedSent = await this.sendFeedEvent("dismantle", event, "building", "guard_building", this.eventPosition(event));
                if (!feedSent) this.sendToChannel(this.formatWorldFeed("🧰 **T.O.W.L DISMANTLE LOGGED**", [
                    `**Survivor:** ${event.player}`,
                    `**Object:** ${event.object}`,
                    "**Status:** Dismantle activity recorded"
                ]));

                const discordId = await this.getDiscordId(event.player);

                if (discordId) {
                    await stats.addDismantle(discordId);
                }

                return;
            }

            if (event.type === "connect") {
                await this.handleConnection(event);
                const discordId = await this.getDiscordId(event.player);
                if (discordId) await stats.markConnected(discordId);
                return;
            }

            if (event.type === "disconnect") {
                await this.handleDisconnection(event);
                const discordId = await this.getDiscordId(event.player);
                if (discordId) await stats.markDisconnected(discordId);
                return;
            }


            if (event.type === "emote") {
                this.sendToChannel(this.formatWorldFeed("📡 **T.O.W.L SURVIVOR SIGNAL**", [
                    `**Survivor:** ${event.player}`,
                    `**Action:** ${event.action}`
                ]));
                return;
            }
        } catch (err) {
            console.error("[DISPATCHER] Error handling event:", event, err);
        }
    }

    async handleTravel(event) {
        // T.O.W.L Discovery Engine: check this linked player against nearby unique discoveries.
        await checkPlayerPosition(event.player, event.x, event.y, event.z, this.client);

        const key = this.travelKey(event.player);
        const last = this.lastPositions.get(key);

        if (last) {
            const dx = event.x - last.x;
            const dy = event.y - last.y;
            const dz = event.z - last.z;
            const distance = Math.sqrt(dx * dx + dy * dy + dz * dz);

            const discordId = await this.getDiscordId(event.player);

            if (discordId && distance > 0) {
                await stats.addDistance(discordId, distance);
                await this.check(discordId);

                await questEngine.updateQuestProgress(discordId, "travel10000m", distance, this.client);
                await questEngine.updateQuestProgress(discordId, "travel50000m", distance, this.client);
            }
        }

        this.lastPositions.set(key, { x: Number(event.x), y: Number(event.y), z: Number(event.z) });
    }
}

module.exports = (client) => new EventDispatcher(client);
