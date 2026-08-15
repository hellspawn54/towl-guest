require("dotenv").config({ path: "/root/towl-guest/.env" });
const ftp = require("basic-ftp");
const { Writable } = require("stream");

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

function objectList(json) {
  if (Array.isArray(json)) return json;
  if (Array.isArray(json.Objects)) return json.Objects;
  if (Array.isArray(json.objects)) return json.objects;
  return [];
}

function sampleObject(obj) {
  if (!obj) return null;
  const picked = {};
  for (const key of Object.keys(obj)) {
    if (["name", "pos", "ypr", "scale", "enableCEPersistency"].includes(key)) {
      picked[key] = obj[key];
    }
  }
  return { keys: Object.keys(obj), picked };
}

function summarize(label, json) {
  const objects = objectList(json);
  console.log(`\n[${label}]`);
  console.log(`shape=${Array.isArray(json) ? "array" : "object"} keys=${Array.isArray(json) ? "(array)" : Object.keys(json).join(",")}`);
  console.log(`objects=${objects.length}`);
  console.log(JSON.stringify(sampleObject(objects[0]), null, 2));
}

async function main() {
  const client = new ftp.Client(30000);
  try {
    await client.access({
      host: process.env.FTP_HOST,
      port: Number(process.env.FTP_PORT || 21),
      user: process.env.FTP_USER,
      password: process.env.FTP_PASS,
      secure: false,
    });

    const root = "/dayzxb_missions/dayzOffline.sakhal";
    const gameplay = JSON.parse(await downloadText(client, `${root}/cfggameplay.json`));
    const loadout = JSON.parse(await downloadText(client, `${root}/custom/vanillaplus_loadout.json`));
    const base = JSON.parse(await downloadText(client, `${root}/custom/bases/base-00004.json`));
    const working = JSON.parse(await downloadText(client, `${root}/custom/sakhalbuildspots.json`));

    console.log("[cfggameplay]");
    console.log(`version=${gameplay.version}`);
    console.log(`spawnGearPresetFiles=${JSON.stringify(gameplay.PlayerData?.spawnGearPresetFiles || null)}`);
    console.log(`objectSpawnersArr=${JSON.stringify(gameplay.WorldsData?.objectSpawnersArr || null)}`);
    console.log(`playerRestrictedAreaFiles=${JSON.stringify(gameplay.WorldsData?.playerRestrictedAreaFiles || null)}`);
    summarize("vanillaplus_loadout", loadout);
    summarize("base-00004", base);
    summarize("sakhalbuildspots-working", working);
  } finally {
    client.close();
  }
}

main().catch((error) => {
  console.error(error?.stack || error?.message || error);
  process.exit(1);
});
