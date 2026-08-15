const LogWatcher = require("./logWatcher.js");
const createDispatcher = require("./eventDispatcher.js");

function startAdmWatcher(client, interval = 5000) {
  const watcher = new LogWatcher(interval, createDispatcher(client));
  watcher.start();
  return watcher;
}

module.exports = { startAdmWatcher };
