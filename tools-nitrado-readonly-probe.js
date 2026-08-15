require("dotenv").config();
const axios = require("axios");

const API_BASE = "https://api.nitrado.net";

function required(name) {
  const value = process.env[name];
  if (!value) throw new Error(`${name}_MISSING`);
  return value;
}

async function apiGet(path, params) {
  const response = await axios.get(`${API_BASE}${path}`, {
    headers: { Authorization: `Bearer ${required("NITRADO_API_TOKEN")}` },
    params,
    timeout: 30000,
  });
  return response.data;
}

async function list(serviceId, dir) {
  try {
    const json = await apiGet(`/services/${serviceId}/gameservers/file_server/list`, { dir });
    const entries = json.data?.entries || json.data || [];
    const compact = Array.isArray(entries)
      ? entries.slice(0, 80).map((entry) => ({
          path: entry.path,
          name: entry.name,
          type: entry.type,
          size: entry.size,
        }))
      : entries;
    console.log(`\nLIST ${dir}`);
    console.log(JSON.stringify(compact, null, 2));
  } catch (error) {
    console.log(`\nERR ${dir}`);
    console.log(error.response?.status || error.message);
    if (error.response?.data) console.log(JSON.stringify(error.response.data).slice(0, 1000));
  }
}

async function main() {
  const serviceId = required("NITRADO_SERVICE_ID");
  const gameServer = (await apiGet(`/services/${serviceId}/gameservers`)).data.gameserver;
  const base = gameServer.game_specific?.path || "/";
  console.log(JSON.stringify({
    serviceId,
    game: gameServer.game,
    status: gameServer.status,
    base,
  }, null, 2));

  await list(serviceId, base);
  await list(serviceId, "/games/ni12933128_1/noftp");
  await list(serviceId, "/games/ni12933128_1/noftp/dayzxb_missions");
  await list(serviceId, "/games/ni12933128_1/noftp/dayzxb_missions/dayzOffline.chernarusplus");
  await list(serviceId, "/games/ni12933128_1/noftp/dayzxb_missions/dayzOffline.chernarusplus/db");
  await list(serviceId, "/games/ni12933128_1/noftp/dayzxb_missions/dayzOffline.chernarusplus/custom");
  await list(serviceId, "/games/ni12933128_1/noftp/dayzxb/config");
  await list(serviceId, "/games/ni12933128_1/noftp/dayzxb/config/db");
  await list(serviceId, "/games/ni12933128_1/noftp/dayzxb/config/custom");
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
