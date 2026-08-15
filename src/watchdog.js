function startWatchdog() {
  console.log("🛡️ Watchdog started");

  setInterval(() => {
    const lastAdmCheck = global.lastAdmCheck || 0;
    const age = Date.now() - lastAdmCheck;

    if (age > 5 * 60 * 1000) {
      console.warn(
        `[WATCHDOG] ADM has not updated for ${Math.round(age / 1000)} seconds. Bot will keep running.`
      );
    }
  }, 60 * 1000);
}

module.exports = { startWatchdog };
