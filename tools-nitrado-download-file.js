require("dotenv").config();
const fs = require("node:fs");
const path = require("node:path");
const axios = require("axios");

const API_BASE = "https://api.nitrado.net";

function required(name) {
  const value = process.env[name];
  if (!value) throw new Error(`${name}_MISSING`);
  return value;
}

async function main() {
  const [remoteFile, outFile] = process.argv.slice(2);
  if (!remoteFile || !outFile) throw new Error("Usage: node nitrado-download-file.js <remote> <out>");
  const serviceId = required("NITRADO_SERVICE_ID");
  const token = required("NITRADO_API_TOKEN");

  const json = await axios.get(`${API_BASE}/services/${serviceId}/gameservers/file_server/download`, {
    headers: { Authorization: `Bearer ${token}` },
    params: { file: remoteFile },
    timeout: 30000,
  });
  const ticket = json.data?.data?.token;
  if (!ticket?.url) throw new Error("DOWNLOAD_TOKEN_MISSING");
  const response = await axios.get(ticket.url, {
    params: { token: ticket.token },
    timeout: 60000,
    responseType: "arraybuffer",
  });
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  fs.writeFileSync(outFile, Buffer.from(response.data));
  console.log(JSON.stringify({ remoteFile, outFile, bytes: Buffer.byteLength(Buffer.from(response.data)) }, null, 2));
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
