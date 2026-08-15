const ftp = require("basic-ftp");
const { Readable, Writable } = require("stream");

function missionRoot(mapKey) {
  const key = String(mapKey || "chernarusplus").toLowerCase();
  if (key === "sakhal") return "/dayzxb_missions/dayzOffline.sakhal";
  if (key === "livonia" || key === "enoch") return "/dayzxb_missions/dayzOffline.enoch";
  return "/dayzxb_missions/dayzOffline.chernarusplus";
}

async function withClient(fn) {
  const client = new ftp.Client(30000);
  client.ftp.verbose = false;
  try {
    await client.access({
      host: process.env.FTP_HOST,
      port: Number(process.env.FTP_PORT || 21),
      user: process.env.FTP_USER,
      password: process.env.FTP_PASS,
      secure: false,
    });
    return await fn(client);
  } finally {
    client.close();
  }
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

async function uploadText(client, remotePath, content) {
  await client.uploadFrom(Readable.from([content]), remotePath);
}

async function ensureRemoteDir(client, remoteDir) {
  const current = await client.pwd();
  await client.ensureDir(remoteDir);
  await client.cd(current);
}

async function readJsonOrDefault(client, remotePath, fallback) {
  try {
    return JSON.parse(await downloadText(client, remotePath));
  } catch (error) {
    if (String(error.code || error.message).includes("550")) return fallback;
    return fallback;
  }
}

function objectArray(payload) {
  if (Array.isArray(payload)) return payload;
  if (Array.isArray(payload.Objects)) return payload.Objects;
  if (Array.isArray(payload.objects)) return payload.objects;
  payload.Objects = [];
  return payload.Objects;
}

async function ensureGameplaySpawner(client, mapKey, relativeJsonPath) {
  const root = missionRoot(mapKey);
  const gameplayPath = `${root}/cfggameplay.json`;
  const gameplay = JSON.parse(await downloadText(client, gameplayPath));
  const worlds = gameplay.WorldsData || gameplay.worldsData || {};
  gameplay.WorldsData = worlds;
  const spawners = Array.isArray(worlds.objectSpawnersArr)
    ? worlds.objectSpawnersArr
    : [];

  if (!spawners.includes(relativeJsonPath)) {
    const backupContent = JSON.stringify(gameplay, null, 2);
    spawners.push(relativeJsonPath);
    worlds.objectSpawnersArr = spawners;
    const backupPath = `${gameplayPath}.towl-structure-backup-${Date.now()}`;
    await uploadText(client, backupPath, backupContent);
    await uploadText(client, gameplayPath, JSON.stringify(gameplay, null, 2));
    return { changed: true, backupPath };
  }

  return { changed: false, backupPath: null };
}

async function appendObjects({ mapKey, relativeJsonPath, objects }) {
  const root = missionRoot(mapKey);
  const remotePath = `${root}/${relativeJsonPath}`;
  const remoteDir = remotePath.split("/").slice(0, -1).join("/");

  return withClient(async (client) => {
    await ensureRemoteDir(client, remoteDir);

    const existing = await readJsonOrDefault(client, remotePath, { Objects: [] });
    const backupContent = JSON.stringify(existing, null, 2);
    const list = objectArray(existing);
    const before = list.length;
    list.push(...objects);

    const backupPath = `${remotePath}.towl-structure-backup-${Date.now()}`;
    await uploadText(client, backupPath, backupContent);
    await uploadText(client, remotePath, JSON.stringify(existing, null, 2));
    const gameplay = await ensureGameplaySpawner(client, mapKey, relativeJsonPath);

    return {
      remotePath,
      backupPath,
      before,
      added: objects.length,
      after: list.length,
      gameplay,
    };
  });
}

module.exports = {
  appendObjects,
  missionRoot,
};
