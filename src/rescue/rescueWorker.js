const { processRescues } = require("./rescueNitradoService");

function startRescueWorker() {
  const enabled = String(process.env.RESCUE_WORKER_ENABLED || "true").toLowerCase() !== "false";
  if (!enabled) return;

  let running = false;
  async function cycle() {
    if (running) return;
    running = true;
    try {
      await processRescues();
    } catch (error) {
      console.error("[RESCUE]", error.message);
    } finally {
      running = false;
    }
  }

  setTimeout(cycle, 30000);
  setInterval(cycle, Number(process.env.RESCUE_WORKER_INTERVAL_MS || 60000)).unref();
  console.log("[RESCUE] Rescue and Recovery worker started");
}

module.exports = { startRescueWorker };
