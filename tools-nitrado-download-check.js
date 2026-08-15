require("dotenv").config();
const axios = require("axios");

const API_BASE = "https://api.nitrado.net";
const paths = process.argv.slice(2);

function required(name) {
  const value = process.env[name];
  if (!value) throw new Error(`${name}_MISSING`);
  return value;
}

async function main() {
  const serviceId = required("NITRADO_SERVICE_ID");
  const token = required("NITRADO_API_TOKEN");
  for (const file of paths) {
    try {
      const json = await axios.get(`${API_BASE}/services/${serviceId}/gameservers/file_server/download`, {
        headers: { Authorization: `Bearer ${token}` },
        params: { file },
        timeout: 30000,
      });
      const ticket = json.data?.data?.token;
      const response = await axios.get(ticket.url, {
        params: { token: ticket.token },
        timeout: 30000,
        responseType: "text",
      });
      console.log(JSON.stringify({
        file,
        ok: true,
        bytes: String(response.data || "").length,
        preview: String(response.data || "").slice(0, 300),
      }, null, 2));
    } catch (error) {
      console.log(JSON.stringify({
        file,
        ok: false,
        status: error.response?.status || null,
        message: error.response?.data || error.message,
      }, null, 2));
    }
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
