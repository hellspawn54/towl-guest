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

async function list(client, dir) {
  try {
    return await client.list(dir);
  } catch {
    return [];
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
      secure: false,
    });
    for (const dir of ["/dayzxb", "/dayzxb/config", "/dayzxb/profile", "/dayzxb/logs"]) {
      const entries = await list(client, dir);
      console.log(`\n[${dir}]`);
      for (const entry of entries.slice(0, 80)) {
        console.log(`${entry.isDirectory ? "dir " : "file"} ${entry.name} ${entry.size || ""}`);
      }
    }

    const configEntries = await list(client, "/dayzxb/config");
    const candidates = configEntries
      .filter((entry) => /\.(rpt|log|adm)$/i.test(entry.name))
      .sort((a, b) => Number(b.modifiedAt || 0) - Number(a.modifiedAt || 0))
      .slice(0, 5);
    for (const entry of candidates) {
      const remote = `/dayzxb/config/${entry.name}`;
      console.log(`\n[tail ${remote}]`);
      try {
        const text = await downloadText(client, remote);
        const lines = text.split(/\r?\n/).filter(Boolean).slice(-80);
        console.log(lines.join("\n"));
      } catch (error) {
        console.log(`READ_FAILED ${error.code || error.message}`);
      }
    }
  } finally {
    client.close();
  }
}

main().catch((error) => {
  console.error(error?.stack || error?.message || error);
  process.exit(1);
});
