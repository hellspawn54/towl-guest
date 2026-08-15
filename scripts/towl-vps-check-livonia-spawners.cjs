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

async function exists(client, remotePath) {
  try {
    await client.size(remotePath);
    return true;
  } catch {
    try {
      await client.list(remotePath);
      return true;
    } catch {
      return false;
    }
  }
}

async function listNames(client, dir) {
  try {
    const rows = await client.list(dir);
    return rows.map((row) => `${row.isDirectory ? "dir " : "file"} ${row.name}`);
  } catch (error) {
    return [`LIST_FAILED ${error.code || error.message}`];
  }
}

function objectCount(payload) {
  if (Array.isArray(payload)) return payload.length;
  if (Array.isArray(payload.Objects)) return payload.Objects.length;
  if (Array.isArray(payload.objects)) return payload.objects.length;
  return 0;
}

async function main() {
  const serviceId = process.env.NITRADO_SERVICE_ID;
  const gameserver = (await apiGet(`/services/${serviceId}/gameservers`)).data.gameserver;
  const mission = gameserver?.settings?.config?.mission || gameserver?.query?.map || "unknown";

  const client = new ftp.Client(30000);
  try {
    await client.access({
      host: process.env.FTP_HOST,
      port: Number(process.env.FTP_PORT || 21),
      user: process.env.FTP_USER,
      password: process.env.FTP_PASS,
      secure: String(process.env.FTP_SECURE).toLowerCase() === "true",
    });

    const roots = [
      "/dayzxb_missions/dayzOffline.enoch",
      "/dayzxb_missions/dayzOffline.livonia",
      "/dayzxb_missions/dayzOffline.sakhal",
      "/dayzxb_missions/dayzOffline.chernarusplus",
    ];
    const rootStatus = {};
    for (const root of roots) rootStatus[root] = await exists(client, root);
    const root = rootStatus["/dayzxb_missions/dayzOffline.enoch"]
      ? "/dayzxb_missions/dayzOffline.enoch"
      : roots.find((candidate) => rootStatus[candidate]);

    const gameplayPath = `${root}/cfggameplay.json`;
    const gameplayText = await downloadText(client, gameplayPath);
    const gameplay = JSON.parse(gameplayText);
    const spawners = gameplay.WorldsData?.objectSpawnersArr || [];
    const spawnerChecks = [];
    for (const rel of spawners) {
      const full = `${root}/${rel}`;
      const present = await exists(client, full);
      let count = null;
      let parseError = null;
      if (present) {
        try {
          count = objectCount(JSON.parse(await downloadText(client, full)));
        } catch (error) {
          parseError = error.message;
        }
      }
      spawnerChecks.push({ rel, full, present, objectCount: count, parseError });
    }

    const configRows = await client.list("/dayzxb/config");
    const latestScript = configRows
      .filter((row) => /^script_.*\.log$/i.test(row.name))
      .sort((a, b) => String(a.name).localeCompare(String(b.name)))
      .at(-1);
    const latestCrash = configRows
      .filter((row) => /^crash_.*\.log$/i.test(row.name))
      .sort((a, b) => String(a.name).localeCompare(String(b.name)))
      .at(-1);

    async function tail(name) {
      if (!name) return [];
      const text = await downloadText(client, `/dayzxb/config/${name}`);
      return text.split(/\r?\n/).filter((line) =>
        /SpawnObjects|objectspawner|cfgGameplay|customs|buildpak|TOWL-shop|does not exist|Exception/i.test(line)
      ).slice(-40);
    }

    console.log(JSON.stringify({
      mission,
      queryMap: gameserver?.query?.map,
      rootStatus,
      chosenRoot: root,
      customListing: await listNames(client, `${root}/custom`),
      customsListing: await listNames(client, `${root}/customs`),
      spawnGearPresetFiles: gameplay.PlayerData?.spawnGearPresetFiles || [],
      objectSpawnersArr: spawners,
      spawnerChecks,
      latestScriptLog: latestScript?.name || null,
      latestScriptRelevantLines: await tail(latestScript?.name),
      latestCrashLog: latestCrash?.name || null,
      latestCrashRelevantLines: await tail(latestCrash?.name),
    }, null, 2));
  } finally {
    client.close();
  }
}

main().catch((error) => {
  console.error(error?.stack || error?.message || error);
  process.exit(1);
});
