const db = require("../database.js");
const ftp = require("basic-ftp");
const { Readable } = require("stream");
const {
  splitRemotePath,
  uploadRemoteText,
} = require("../nitradoApi/fileServer");

function defaultNitradoRoot() {
  const explicit = process.env.NITRADO_REMOTE_ROOT;
  if (explicit) return explicit.replace(/\/+$/, "");
  const banPath = String(process.env.NITRADO_BANLIST_REMOTE_PATH || "").replace(/\\/g, "/");
  const marker = "/dayzxb/";
  const index = banPath.indexOf(marker);
  if (index > 0) return banPath.slice(0, index).replace(/\/+$/, "");
  return "";
}

const NITRADO_ROOT = defaultNitradoRoot();
const RESCUE_CUSTOM_DIR =
  process.env.RESCUE_CUSTOM_DIR ||
  `${NITRADO_ROOT}/dayzxb_missions/dayzOffline.chernarusplus/custom`;
const FTP_RESCUE_CUSTOM_DIR =
  process.env.RESCUE_FTP_CUSTOM_DIR ||
  "/dayzxb_missions/dayzOffline.chernarusplus/custom";
const RESCUE_REFERENCE_PREFIX =
  process.env.RESCUE_REFERENCE_PREFIX ||
  "custom";
const RESCUE_BOX_SIZE = Number(process.env.RESCUE_BOX_SIZE || 6);
const RESCUE_BOX_HEIGHT = Number(process.env.RESCUE_BOX_HEIGHT || 8);

function num(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function rescueFileName(row) {
  return row.case_type === "admin_teleport"
    ? "towl-admin-teleport.json"
    : "towl-rescue.json";
}

function rescueReference(row) {
  return `${RESCUE_REFERENCE_PREFIX.replace(/\/+$/, "")}/${rescueFileName(row)}`;
}

function rescueRemotePath(row) {
  return `${RESCUE_CUSTOM_DIR.replace(/\/+$/, "")}/${rescueFileName(row)}`;
}

function rescueFtpPath(row) {
  return `${FTP_RESCUE_CUSTOM_DIR.replace(/\/+$/, "")}/${rescueFileName(row)}`;
}

async function withFtp(work) {
  const client = new ftp.Client();
  client.ftp.verbose = false;
  try {
    await client.access({
      host: process.env.FTP_HOST,
      port: Number(process.env.FTP_PORT || 21),
      user: process.env.FTP_USER,
      password: process.env.FTP_PASS,
      secure: false,
    });
    return await work(client);
  } finally {
    client.close();
  }
}

async function ftpUploadText(remotePath, content) {
  await withFtp((client) => client.uploadFrom(Readable.from([content]), remotePath));
}

function buildRescuePayload(row) {
  const current = [
    num(row.current_x, num(row.target_x)),
    num(row.current_z, num(row.target_z)),
    num(row.current_y, num(row.target_y)),
  ];
  const target = [
    num(row.target_x, num(row.current_x)),
    num(row.target_z, num(row.current_z)),
    num(row.target_y, num(row.current_y)),
  ];

  return {
    areaName: `TOWLRescue${row.id}`,
    PRABoxes: [
      [
        [RESCUE_BOX_SIZE, RESCUE_BOX_HEIGHT, RESCUE_BOX_SIZE],
        [0, 0, 0],
        current,
      ],
    ],
    safePositions3D: [target],
  };
}

function buildEmptyPayload(row) {
  return {
    areaName: row.case_type === "admin_teleport"
      ? "TOWLAdminTeleportEmpty"
      : "TOWLRescueEmpty",
    PRABoxes: [],
    safePositions3D: [],
  };
}

async function uploadPayload(row, payload) {
  const reference = rescueReference(row);
  const payloadText = `${JSON.stringify(payload, null, 2)}\n`;

  if (String(process.env.RESCUE_UPLOAD_MODE || "ftp").toLowerCase() === "ftp") {
    const ftpPath = rescueFtpPath(row);
    await ftpUploadText(ftpPath, payloadText);
    return { remotePath: ftpPath, reference, mode: "ftp" };
  }

  const remotePath = rescueRemotePath(row);
  const parts = splitRemotePath(remotePath);
  await uploadRemoteText(parts.path, parts.name, payloadText);

  return { remotePath, reference, mode: "api" };
}

async function uploadRescue(row) {
  if (row.target_x == null || row.target_y == null) throw new Error("RESCUE_TARGET_COORDINATES_REQUIRED");
  if (row.current_x == null || row.current_y == null) throw new Error("RESCUE_CURRENT_COORDINATES_REQUIRED");

  return uploadPayload(row, buildRescuePayload(row));
}

async function wipeRescue(row) {
  return uploadPayload(row, buildEmptyPayload(row));
}

async function processReadyRescues() {
  const [rows] = await db.query(
    `SELECT *
     FROM admin_rescue_requests
     WHERE status='ready'
       AND (admin_notes IS NULL OR admin_notes NOT LIKE '%Nitrado rescue file:%')
     ORDER BY updated_at ASC
     LIMIT 3`
  );

  for (const row of rows) {
    try {
      const result = await uploadRescue(row);
      await db.query(
        `UPDATE admin_rescue_requests
         SET admin_notes=CONCAT(COALESCE(admin_notes,''), ?)
         WHERE id=?`,
        [
          `\nNitrado rescue file: ${result.reference}\nRemote path: ${result.remotePath}\nUpload mode: ${result.mode}`,
          row.id,
        ]
      );
      console.log(`[RESCUE] Uploaded rescue #${row.id}: ${result.reference}`);
    } catch (error) {
      await db.query(
        `UPDATE admin_rescue_requests
         SET admin_notes=CONCAT(COALESCE(admin_notes,''), ?)
         WHERE id=?`,
        [`\nNitrado rescue upload failed: ${String(error.message || error).slice(0, 500)}`, row.id]
      ).catch(() => {});
      console.error(`[RESCUE] Upload failed for #${row.id}:`, error.message);
    }
  }
}

async function processFinishedRescues() {
  const [rows] = await db.query(
    `SELECT *
     FROM admin_rescue_requests
     WHERE status IN ('completed','rejected','cancelled')
       AND admin_notes NOT LIKE '%Nitrado rescue file wiped:%'
     ORDER BY updated_at ASC
     LIMIT 5`
  );

  for (const row of rows) {
    try {
      const result = await wipeRescue(row);
      await db.query(
        `UPDATE admin_rescue_requests
         SET admin_notes=CONCAT(COALESCE(admin_notes,''), ?)
         WHERE id=?`,
        [
          `\nNitrado rescue file wiped: ${result.reference}\nWipe path: ${result.remotePath}\nWipe mode: ${result.mode}`,
          row.id,
        ]
      );
      console.log(`[RESCUE] Wiped rescue #${row.id}: ${result.reference}`);
    } catch (error) {
      await db.query(
        `UPDATE admin_rescue_requests
         SET admin_notes=CONCAT(COALESCE(admin_notes,''), ?)
         WHERE id=?`,
        [`\nNitrado rescue wipe failed: ${String(error.message || error).slice(0, 500)}`, row.id]
      ).catch(() => {});
      console.error(`[RESCUE] Wipe failed for #${row.id}:`, error.message);
    }
  }
}

async function processRescues() {
  await processReadyRescues();
  await processFinishedRescues();
}

module.exports = {
  buildEmptyPayload,
  buildRescuePayload,
  processFinishedRescues,
  processRescues,
  uploadRescue,
  wipeRescue,
  processReadyRescues,
};
