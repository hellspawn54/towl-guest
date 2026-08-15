require("dotenv").config({ path: "/root/towl-guest/.env" });
const ftp = require("basic-ftp");
const { Readable, Writable } = require("stream");

const root = "/dayzxb_missions/dayzOffline.enoch";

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

async function exists(client, remotePath) {
  try {
    await client.size(remotePath);
    return true;
  } catch {
    return false;
  }
}

async function main() {
  const client = new ftp.Client(30000);
  try {
    await client.access({
      host: process.env.FTP_HOST,
      port: Number(process.env.FTP_PORT || 21),
      user: process.env.FTP_USER,
      password: process.env.FTP_PASS,
      secure: String(process.env.FTP_SECURE).toLowerCase() === "true",
    });

    const gameplayPath = `${root}/cfggameplay.json`;
    const gameplay = JSON.parse(await downloadText(client, gameplayPath));
    const worlds = gameplay.WorldsData || {};
    gameplay.WorldsData = worlds;

    const wanted = ["custom/buildpaklavonia.json", "custom/TOWL-shop.json"];
    const current = Array.isArray(worlds.objectSpawnersArr) ? worlds.objectSpawnersArr : [];
    worlds.objectSpawnersArr = [
      ...new Set(
        current
          .map((entry) => entry === "customs/buildpaklavonia.json" ? "custom/buildpaklavonia.json" : entry)
          .filter((entry) => entry !== "custom/base-00004.json")
          .concat(wanted)
      ),
    ];

    await uploadText(
      client,
      `${gameplayPath}.towl-livonia-spawner-backup-${Date.now()}`,
      JSON.stringify(gameplay, null, 2)
    );
    await uploadText(client, gameplayPath, JSON.stringify(gameplay, null, 2));

    const shopPath = `${root}/custom/TOWL-shop.json`;
    if (!(await exists(client, shopPath))) {
      await uploadText(client, shopPath, JSON.stringify({ Objects: [] }, null, 2));
    }

    const buildpak = JSON.parse(await downloadText(client, `${root}/custom/buildpaklavonia.json`));
    const shop = JSON.parse(await downloadText(client, shopPath));
    console.log(JSON.stringify({
      objectSpawnersArr: worlds.objectSpawnersArr,
      buildpakExists: true,
      buildpakObjects: Array.isArray(buildpak.Objects) ? buildpak.Objects.length : null,
      shopExists: true,
      shopObjects: Array.isArray(shop.Objects) ? shop.Objects.length : null,
    }, null, 2));
  } finally {
    client.close();
  }
}

main().catch((error) => {
  console.error(error?.stack || error?.message || error);
  process.exit(1);
});
