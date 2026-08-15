const db = require("./database.js");

async function writeHeartbeat(status = "healthy", details = {}) {
  await db.query(
    `
    INSERT INTO service_heartbeats
      (service_name,service_version,status,details_json,last_seen_at)
    VALUES ('towl-bot','towl-quests-1.0.0',?,?,NOW())
    ON DUPLICATE KEY UPDATE
      service_version=VALUES(service_version),
      status=VALUES(status),
      details_json=VALUES(details_json),
      last_seen_at=VALUES(last_seen_at)
  `,
    [status, JSON.stringify(details)]
  );
}

function startHeartbeat(client) {
  async function beat() {
    try {
      const lastAdmCheck = global.lastAdmCheck || null;
      const lastNitradoApiOk = global.lastNitradoApiOk || null;
      const lastNitradoApiError = global.lastNitradoApiError || null;
      const lastNitradoFtpOk = global.lastNitradoFtpOk || null;

      await writeHeartbeat("healthy", {
        pid: process.pid,
        user: client.user?.tag || null,
        guilds: client.guilds?.cache?.size || 0,
        adm: {
          source: global.lastAdmSource || null,
          fail_count: global.lastAdmFailCount || 0,
          last_check_at: lastAdmCheck ? new Date(lastAdmCheck).toISOString() : null,
          age_seconds: lastAdmCheck ? Math.floor((Date.now() - lastAdmCheck) / 1000) : null
        },
        nitrado: {
          api_last_ok_at: lastNitradoApiOk ? new Date(lastNitradoApiOk).toISOString() : null,
          api_last_error_at: lastNitradoApiError ? new Date(lastNitradoApiError).toISOString() : null,
          api_error: global.lastNitradoApiErrorMessage || null,
          ftp_last_ok_at: lastNitradoFtpOk ? new Date(lastNitradoFtpOk).toISOString() : null
        },
        discord_channels: global.towlDiscordChannels || null
      });
    } catch (error) {
      console.error("[HEARTBEAT]", error.message);
    }
  }

  beat();
  setInterval(beat, 60 * 1000).unref();
}

module.exports = { startHeartbeat, writeHeartbeat };
