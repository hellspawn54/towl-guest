const EventEmitter = require("events");
const { getLatestAdmLog } = require("./nitradoApi/admSource");
const parser = require("./logParser");
const fs = require("fs");
const path = require("path");

class LogWatcher extends EventEmitter {
  constructor(interval = 10000, dispatcher = null) {
    super();

    this.interval = interval;
    this.dispatcher = dispatcher;
    this.timer = null;
    this.lastLineCount = 0;
    this.lastSource = null;
    this.stateFile = path.join(__dirname, "..", ".adm-watcher-state.json");

    this.failCount = 0;
    this.maxFailsBeforeWarning = 5;
  }

  loadState() {
    try {
      if (!fs.existsSync(this.stateFile)) return null;
      return JSON.parse(fs.readFileSync(this.stateFile, "utf8"));
    } catch (err) {
      console.warn("[ADM] Could not read watcher state:", err.message);
      return null;
    }
  }

  saveState() {
    try {
      fs.writeFileSync(
        this.stateFile,
        JSON.stringify({
          source: this.lastSource,
          lineCount: this.lastLineCount,
          checkedAt: new Date().toISOString()
        })
      );
    } catch (err) {
      console.warn("[ADM] Could not save watcher state:", err.message);
    }
  }

  async start() {
    console.log("[ADM] LogWatcher started");

    try {
      const { source, content } = await getLatestAdmLog();
      const lines = content.split(/\r?\n/).filter(Boolean);
      const state = this.loadState();

      this.lastSource = source;
      this.lastLineCount = state && state.source === source
        ? Math.min(Number(state.lineCount) || 0, lines.length)
        : lines.length;
      global.lastAdmCheck = Date.now();
      global.lastAdmSource = source;
      global.lastAdmFailCount = 0;
      this.saveState();

      if (state && state.source === source) {
        console.log(`[ADM] Resuming ${source} at line ${this.lastLineCount}/${lines.length}`);
      } else {
        console.log(`[ADM] Starting at end of current log ${source} (${this.lastLineCount} lines skipped)`);
      }
    } catch (err) {
      console.error("[ADM] Startup sync failed:", err.message);
    }

    this.timer = setInterval(() => this.poll(), this.interval);
  }

  stop() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  async poll() {
    try {
      const { source, content } = await getLatestAdmLog();

      this.failCount = 0;
      global.lastAdmFailCount = 0;

      const lines = content.split(/\r?\n/).filter(Boolean);
      let startLine = this.lastLineCount;

      if (source !== this.lastSource) {
        console.log(`[ADM] New ADM log detected: ${source}`);
        this.lastSource = source;
        global.lastAdmSource = source;
        startLine = 0;
      } else if (lines.length < this.lastLineCount) {
        console.log("[ADM] Log rotated/reset detected inside current ADM source");
        startLine = 0;
      }

      if (lines.length > startLine) {
        const newLines = lines.slice(startLine);
        this.lastLineCount = lines.length;

        global.lastAdmCheck = Date.now();
        global.lastAdmSource = source;
        this.saveState();

        console.log(`[ADM] ${newLines.length} new lines (${source})`);

        for (const line of newLines) {
          const events = parser.parse(line);

          for (const event of events) {
            if (this.dispatcher && typeof this.dispatcher.dispatch === "function") {
              await this.dispatcher.dispatch(event);
            } else {
              this.emit("event", event);
            }
          }
        }
      } else {
        this.lastLineCount = lines.length;
        global.lastAdmCheck = Date.now();
        global.lastAdmSource = source;
        this.saveState();
      }
    } catch (err) {
      this.failCount++;
      global.lastAdmFailCount = this.failCount;

      console.error(`[ADM] Poll error (${this.failCount} fails):`, err.message);

      global.lastAdmCheck = Date.now();

      if (this.failCount === this.maxFailsBeforeWarning) {
        console.warn("[ADM] Warning: ADM API/FTP failing repeatedly. Will keep retrying...");
      }
    }
  }
}

module.exports = LogWatcher;
