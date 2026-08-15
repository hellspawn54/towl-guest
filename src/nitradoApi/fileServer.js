const axios = require("axios");

const API_BASE = "https://api.nitrado.net";

function required(name) {
  const value = process.env[name];
  if (!value) throw new Error(`${name}_MISSING`);
  return value;
}

async function apiRequest(method, path, data = null, params = null) {
  const token = required("NITRADO_API_TOKEN");
  const response = await axios({
    method,
    url: `${API_BASE}${path}`,
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    data,
    params,
    timeout: 30000,
  });

  if (response.data?.status && response.data.status !== "success") {
    throw new Error(`NITRADO_API_ERROR: ${JSON.stringify(response.data)}`);
  }

  return response.data;
}

function splitRemotePath(fullPath) {
  const full = String(fullPath || "").replace(/\\/g, "/");
  const slash = full.lastIndexOf("/");
  if (slash < 1) throw new Error("NITRADO_REMOTE_PATH_INVALID");
  return { full, path: full.slice(0, slash), name: full.slice(slash + 1) };
}

async function downloadRemoteText(fullPath) {
  try {
    const serviceId = required("NITRADO_SERVICE_ID");
    const json = await apiRequest(
      "GET",
      `/services/${serviceId}/gameservers/file_server/download`,
      null,
      { file: fullPath }
    );
    const token = json.data?.token;
    if (!token?.url) return "";
    const response = await axios.get(token.url, {
      params: { token: token.token },
      timeout: 30000,
      responseType: "text",
    });
    return String(response.data || "");
  } catch (error) {
    if (String(error.response?.status) === "404") return "";
    if (/not found|does not exist/i.test(error.message)) return "";
    throw error;
  }
}

async function uploadRemoteText(path, name, content) {
  const serviceId = required("NITRADO_SERVICE_ID");
  const json = await apiRequest(
    "POST",
    `/services/${serviceId}/gameservers/file_server/upload`,
    null,
    { path, file: name }
  );
  const upload = json.data?.token;
  if (!upload?.url || !upload?.token) throw new Error("NITRADO_UPLOAD_TOKEN_MISSING");

  await axios.post(upload.url, Buffer.from(content, "utf8"), {
    headers: {
      "content-type": "application/binary",
      token: upload.token,
    },
    timeout: 30000,
    maxBodyLength: Infinity,
  });
}

module.exports = {
  splitRemotePath,
  downloadRemoteText,
  uploadRemoteText,
};
