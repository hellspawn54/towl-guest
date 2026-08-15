const db = require("../database.js");

const PANEL_URL = process.env.APP_BASE_URL || process.env.PANEL_URL || "https://panel.towldayz.com";
const ADMIN_CHANNEL_ID = process.env.SAFE_AUTOMATION_ADMIN_CHANNEL_ID || process.env.ADMIN_COMMAND_CHANNEL_ID || "1528714159317979328";
const NZ_TIME_ZONE = "Pacific/Auckland";

class SafeAutomationService {
  constructor() {
    this.client = null;
    this.started = false;
    this.lastDailyDate = null;
    this.lastHealthAlertAt = 0;
    this.lastStaleDeliveryAlertAt = 0;
  }

  setClient(client) {
    this.client = client;
  }

  start() {
    if (this.started) return;
    this.started = true;
    setTimeout(() => this.runCycle().catch(error => console.error("[SAFE AUTO]", error.message)), 45000);
    setInterval(() => this.runCycle().catch(error => console.error("[SAFE AUTO]", error.message)), 10 * 60 * 1000).unref();
  }

  async runCycle() {
    await this.ensureSchema();
    await this.sendDailySummaryIfDue();
    await this.sendHealthAlertIfNeeded();
    await this.sendStaleDeliveryAlertIfNeeded();
    await this.sendFactionInviteDms();
  }

  async ensureSchema() {
    await this.ensureColumn("faction_invites", "dm_sent_at", "DATETIME NULL");
  }

  async ensureColumn(table, column, definition) {
    const [rows] = await db.query(
      `SELECT COLUMN_NAME FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=? AND COLUMN_NAME=? LIMIT 1`,
      [table, column]
    ).catch(() => [[]]);
    if (!rows.length) {
      await db.query(`ALTER TABLE \`${table}\` ADD COLUMN \`${column}\` ${definition}`).catch(() => {});
    }
  }

  nzDateParts() {
    const parts = new Intl.DateTimeFormat("en-NZ", {
      timeZone: NZ_TIME_ZONE,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      hour12: false,
    }).formatToParts(new Date());
    return Object.fromEntries(parts.map(part => [part.type, part.value]));
  }

  async sendDailySummaryIfDue() {
    const parts = this.nzDateParts();
    const hour = Number(parts.hour);
    const key = `${parts.year}-${parts.month}-${parts.day}`;
    if (hour < Number(process.env.SAFE_AUTOMATION_DAILY_HOUR_NZ || 9)) return;
    if (this.lastDailyDate === key) return;

    const [players, orders, deliveries, guard, feedback, factions, missions, topXp, topKills, activeMap] = await Promise.all([
      db.query(`SELECT COUNT(*) total,
        COALESCE(SUM(xbox_gamertag IS NOT NULL AND xbox_gamertag<>''),0) linked,
        COALESCE(SUM(last_connected_at>=DATE_SUB(NOW(),INTERVAL 24 HOUR)),0) active24
        FROM players`).catch(() => [[{total:0,linked:0,active24:0}]]),
      db.query("SELECT COUNT(*) total, COALESCE(SUM(total_token_cost),0) tokens FROM quartermaster_requests WHERE created_at>=DATE_SUB(NOW(),INTERVAL 24 HOUR)").catch(() => [[{total:0,tokens:0}]]),
      db.query("SELECT status,COUNT(*) count FROM delivery_queue GROUP BY status").catch(() => [[]]),
      db.query("SELECT COUNT(*) bounties FROM guard_bounties WHERE status='active' AND expires_at>NOW()").catch(() => [[{bounties:0}]]),
      db.query("SELECT COUNT(*) open_reports FROM tester_feedback WHERE status IN ('new','reviewing','needs_info')").catch(() => [[{open_reports:0}]]),
      db.query("SELECT COUNT(*) wars FROM faction_wars WHERE status IN ('declared','active') AND (ends_at IS NULL OR ends_at>NOW())").catch(() => [[{wars:0}]]),
      db.query("SELECT COUNT(*) missions FROM director_mission_offers WHERE status IN ('available','active')").catch(() => [[{missions:0}]]),
      db.query("SELECT xbox_gamertag,xp FROM players WHERE xbox_gamertag IS NOT NULL AND xbox_gamertag<>'' ORDER BY xp DESC LIMIT 1").catch(() => [[]]),
      db.query("SELECT xbox_gamertag,kills FROM players WHERE xbox_gamertag IS NOT NULL AND xbox_gamertag<>'' ORDER BY kills DESC,headshots DESC LIMIT 1").catch(() => [[]]),
      db.query("SELECT setting_value FROM server_settings WHERE setting_key='active_map' LIMIT 1").catch(() => [[]]),
    ]);

    const deliveryLine = (deliveries[0] || [])
      .map(row => `${row.status}: ${row.count}`)
      .join(", ") || "none";
    const playerSummary = players[0][0] || {};
    const topXpRow = topXp[0][0] || null;
    const topKillsRow = topKills[0][0] || null;
    const activeMapLabel = activeMap[0][0]?.setting_value || "unknown";

    await this.sendAdmin(
      [
        "🦉 **T.O.W.L DAILY COMMAND BRIEF**",
        "━━━━━━━━━━━━━━━━━━━━",
        `**Date:** ${key} NZ`,
        `**Active Map:** ${activeMapLabel}`,
        "",
        `**Players:** ${Number(playerSummary.total || 0)} total`,
        `**Linked Gamertags:** ${Number(playerSummary.linked || 0)}`,
        `**Active Last 24h:** ${Number(playerSummary.active24 || 0)}`,
        topXpRow ? `**Top XP:** ${topXpRow.xbox_gamertag} (${Number(topXpRow.xp || 0)} XP)` : null,
        topKillsRow ? `**Top Hunter:** ${topKillsRow.xbox_gamertag} (${Number(topKillsRow.kills || 0)} kills)` : null,
        `**Shop Requests:** ${Number(orders[0][0]?.total || 0)} (${Number(orders[0][0]?.tokens || 0)} tokens)`,
        `**Delivery Queue:** ${deliveryLine}`,
        `**Active Bounties:** ${Number(guard[0][0]?.bounties || 0)}`,
        `**Open Feedback:** ${Number(feedback[0][0]?.open_reports || 0)}`,
        `**Faction Wars:** ${Number(factions[0][0]?.wars || 0)}`,
        `**Director Missions:** ${Number(missions[0][0]?.missions || 0)}`,
        "",
        `**Panel:** ${PANEL_URL}`,
      ].join("\n")
    );
    this.lastDailyDate = key;
  }

  async sendHealthAlertIfNeeded() {
    const now = Date.now();
    if (now - this.lastHealthAlertAt < 30 * 60 * 1000) return;

    const problems = [];
    const failCount = Number(global.lastAdmFailCount || 0);
    if (failCount >= 5) problems.push(`ADM source has failed ${failCount} polls in a row.`);

    const channelStatus = global.towlDiscordChannels;
    if (channelStatus && Number(channelStatus.ok || 0) < Number(channelStatus.total || 0)) {
      problems.push("One or more Discord output channels may have missing view/send permissions.");
    }

    const [heartbeats] = await db.query(`
      SELECT service_name,status,last_seen_at
      FROM service_heartbeats
      WHERE last_seen_at<DATE_SUB(NOW(),INTERVAL 5 MINUTE)
         OR status<>'healthy'
      ORDER BY last_seen_at ASC
      LIMIT 10
    `).catch(() => [[]]);
    for (const row of heartbeats) {
      problems.push(`${row.service_name} heartbeat is ${row.status}, last seen ${row.last_seen_at}.`);
    }

    if (!problems.length) return;
    await this.sendAdmin([
      "🚨 **T.O.W.L SYSTEM HEALTH ALERT**",
      "━━━━━━━━━━━━━━━━━━━━",
      ...problems.map(p => `**Issue:** ${p}`),
      "",
      `**Admin Panel:** ${PANEL_URL}/admin`
    ].join("\n"));
    this.lastHealthAlertAt = now;
  }

  async sendStaleDeliveryAlertIfNeeded() {
    const now = Date.now();
    if (now - this.lastStaleDeliveryAlertAt < 60 * 60 * 1000) return;
    const [rows] = await db.query(`
      SELECT q.id,q.display_name,q.quantity,q.status,q.queued_at,p.xbox_gamertag
      FROM delivery_queue q
      LEFT JOIN players p ON p.discord_id=q.discord_id
      WHERE q.status IN ('queued','validated','uploaded','waiting_restart','restart_seen')
        AND q.queued_at<DATE_SUB(NOW(),INTERVAL ? HOUR)
      ORDER BY q.queued_at ASC
      LIMIT 10
    `, [Number(process.env.STALE_DELIVERY_HOURS || 4)]).catch(() => [[]]);
    if (!rows.length) return;

    await this.sendAdmin(
      [
        "📦 **T.O.W.L DELIVERY QUEUE ALERT**",
        "━━━━━━━━━━━━━━━━━━━━",
        "These deliveries have been waiting longer than expected. Review before requeueing.",
        "",
        ...rows.map(row => `#${row.id} ${row.xbox_gamertag || "Unknown"} - ${row.display_name} x${row.quantity} - ${row.status}`),
        "",
        `**Deliveries:** ${PANEL_URL}/admin/deliveries`,
      ].join("\n")
    );
    this.lastStaleDeliveryAlertAt = now;
  }

  async sendFactionInviteDms() {
    const [rows] = await db.query(`
      SELECT fi.id,fi.discord_id,fi.role,fi.message,fi.expires_at,f.name faction_name
      FROM faction_invites fi
      JOIN factions f ON f.id=fi.faction_id
      WHERE fi.status='pending'
        AND fi.dm_sent_at IS NULL
        AND (fi.expires_at IS NULL OR fi.expires_at>NOW())
      ORDER BY fi.created_at ASC
      LIMIT 10
    `).catch(() => [[]]);

    for (const invite of rows) {
      const user = await this.client?.users.fetch(invite.discord_id).catch(() => null);
      const sent = await user?.send(
        [
          "🤝 **T.O.W.L FACTION INVITE**",
          "━━━━━━━━━━━━━━━━━━━━",
          `**Faction:** ${invite.faction_name}`,
          `**Role:** ${invite.role}`,
          invite.message ? `**Message:** ${invite.message}` : null,
          invite.expires_at ? `**Expires:** ${new Date(invite.expires_at).toLocaleString("en-NZ")}` : null,
          "",
          `Open the panel to accept or decline: ${PANEL_URL}/factions`,
        ].filter(Boolean).join("\n")
      ).then(() => true).catch(() => false);

      await db.query(
        "UPDATE faction_invites SET dm_sent_at=NOW() WHERE id=?",
        [invite.id]
      ).catch(() => {});

      if (!sent) {
        await this.sendAdmin(`Faction invite DM could not be sent to <@${invite.discord_id}> for ${invite.faction_name}. They may have DMs closed.`);
      }
    }
  }

  async sendAdmin(message) {
    if (!this.client || !ADMIN_CHANNEL_ID) return;
    const channel = await this.client.channels.fetch(ADMIN_CHANNEL_ID).catch(() => null);
    await channel?.send(message).catch(() => {});
  }
}

module.exports = new SafeAutomationService();
