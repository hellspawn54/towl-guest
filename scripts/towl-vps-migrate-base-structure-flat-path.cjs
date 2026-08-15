require("dotenv").config({ path: "/root/towl-guest/.env" });
const ftp = require("basic-ftp");
const mysql = require("mysql2/promise");
const { Readable, Writable } = require("stream");

const root = "/dayzxb_missions/dayzOffline.sakhal";
const oldRelative = "custom/bases/base-00004.json";
const newRelative = "custom/base-00004.json";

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

async function migrateFtp() {
  const client = new ftp.Client(30000);
  try {
    await client.access({
      host: process.env.FTP_HOST,
      port: Number(process.env.FTP_PORT || 21),
      user: process.env.FTP_USER,
      password: process.env.FTP_PASS,
      secure: false,
    });

    const oldPath = `${root}/${oldRelative}`;
    const newPath = `${root}/${newRelative}`;
    const gameplayPath = `${root}/cfggameplay.json`;
    const baseContent = await downloadText(client, oldPath);
    JSON.parse(baseContent);
    await uploadText(client, newPath, baseContent);

    const gameplay = JSON.parse(await downloadText(client, gameplayPath));
    const worlds = gameplay.WorldsData || {};
    gameplay.WorldsData = worlds;
    const spawners = Array.isArray(worlds.objectSpawnersArr) ? worlds.objectSpawnersArr : [];
    worlds.objectSpawnersArr = spawners
      .filter((path) => path !== oldRelative)
      .concat(spawners.includes(newRelative) ? [] : [newRelative]);

    await uploadText(client, `${gameplayPath}.towl-flat-base-backup-${Date.now()}`, JSON.stringify(gameplay, null, 2));
    await uploadText(client, gameplayPath, JSON.stringify(gameplay, null, 2));

    return { newPath, objectSpawnersArr: worlds.objectSpawnersArr };
  } finally {
    client.close();
  }
}

async function migrateDb() {
  const connection = await mysql.createConnection({
    host: process.env.DB_HOST || "localhost",
    user: process.env.DB_USER || "root",
    password: process.env.DB_PASS || "",
    database: process.env.DB_NAME || "towl",
  });
  try {
    const [install] = await connection.execute(
      "UPDATE base_structure_installations SET json_path=? WHERE json_path=?",
      [newRelative, oldRelative]
    );
    return {
      installsChanged: install.affectedRows,
    };
  } finally {
    await connection.end();
  }
}

async function main() {
  const ftpResult = await migrateFtp();
  const dbResult = await migrateDb();
  console.log(JSON.stringify({ ftpResult, dbResult }, null, 2));
}

main().catch((error) => {
  console.error(error?.stack || error?.message || error);
  process.exit(1);
});
