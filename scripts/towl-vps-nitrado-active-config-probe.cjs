require("dotenv").config({ path: "/root/towl-guest/.env" });
const axios = require("axios");
const ftp = require("basic-ftp");
const { Writable } = require("stream");

const API_BASE = "https://api.nitrado.net";

async function apiGet(path) {
  const response = await axios.get(`${API_BASE}${path}`, {
    headers: { Authorization: `Bearer ${process.env.NITRADO_API_TOKEN}` },
    timeout: 30000,
  });
  return response.data;
}

async function downloadText(client, remotePath) {
  const chunks = [];
  const writable = new Writable({
    write(chunk, encoding, callback) {
      chunks.push(Buffer.from(chunk));
      callback();
    },
  });
  await client.downloadTo(writable, remotePath);
  return Buffer.concat(chunks).toString("utf8");
}

async function tryRead(client, remotePath) {
  try {
    const text = await downloadText(client, remotePath);
    return text.slice(0, 2000);
  } catch (error) {
    return `READ_FAILED: ${error.code || error.message}`;
  }
}

async function list(client, dir) {
  try {
    const entries = await client.list(dir);
    return entries.map((entry) => `${entry.isDirectory ? "dir " : "file"} ${entry.name}`).slice(0, 80);
  } catch (error) {
    return [`LIST_FAILED: ${error.code || error.message}`];
  }
}

async function main() {
  const serviceId = process.env.NITRADO_SERVICE_ID;
  const gameserver = await apiGet(`/services/${serviceId}/gameservers`);
  console.log("[gameserver]");
  const gs = gameserver.data?.gameserver || {};
  console.log(JSON.stringify({
    status: gs.status,
    game: gs.game,
    query: gs.query,
    settings: gs.settings,
  }, null, 2).slice(0, 4000));

  const client = new ftp.Client(30000);
  try {
    await client.access({
      host: process.env.FTP_HOST,
      port: Number(process.env.FTP_PORT || 21),
      user: process.env.FTP_USER,
      password: process.env.FTP_PASS,
      secure: false,
    });
    console.log("\n[/]");
    console.log((await list(client, "/")).join("\n"));
    console.log("\n[/dayzxb_missions]");
    console.log((await list(client, "/dayzxb_missions")).join("\n"));
    console.log("\n[server config guesses]");
    for (const remote of [
      "/games/ni12933128_1/noftp/dayzxb/config/serverDZ.cfg",
      "/dayzxb/config/serverDZ.cfg",
      "/config/serverDZ.cfg",
      "/serverDZ.cfg",
    ]) {
      const text = await tryRead(client, remote);
      console.log(`--- ${remote} ---`);
      console.log(text);
    }
  } finally {
    client.close();
  }
}

main().catch((error) => {
  console.error(error?.stack || error?.message || error);
  process.exit(1);
});
