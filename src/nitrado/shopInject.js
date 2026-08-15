const db = require("../database");
const ftpReader = require("../ftpReader");

async function getActiveMap() {
  const [rows] = await db.query(
    "SELECT setting_value FROM server_settings WHERE setting_key='active_map' LIMIT 1"
  );
  return String(rows[0]?.setting_value || "chernarusplus").toLowerCase();
}

function missionRoot(mapKey) {
  const key = String(mapKey || "chernarusplus").toLowerCase();
  if (key === "sakhal") return "/dayzxb_missions/dayzOffline.sakhal";
  if (key === "livonia" || key === "enoch") return "/dayzxb_missions/dayzOffline.enoch";
  return "/dayzxb_missions/dayzOffline.chernarusplus";
}

async function remoteShopPath() {
  return `${missionRoot(await getActiveMap())}/custom/TOWL-shop.json`;
}

async function buildDeliveryPayload() {
  const [rows] = await db.query(`
    SELECT
      p.id,
      p.discord_id,
      p.item_name,
      p.quantity,
      s.x,
      s.y,
      s.z
    FROM pending_shop_items p
    INNER JOIN shop_spawns s
      ON s.discord_id = p.discord_id
      AND s.map_key = (SELECT setting_value FROM server_settings WHERE setting_key='active_map' LIMIT 1)
    ORDER BY p.id ASC
  `);

  return {
    deliveries: rows.map(row => ({
      discord_id: row.discord_id,
      item_name: row.item_name,
      quantity: Number(row.quantity),
      x: Number(row.x),
      y: Number(row.y),
      z: Number(row.z)
    })),
    deliveredIds: rows.map(row => row.id)
  };
}

async function clearDeliveredRows(deliveredIds) {
  if (!deliveredIds.length) return;

  await db.query(
    `DELETE FROM pending_shop_items WHERE id IN (${deliveredIds.map(() => "?").join(",")})`,
    deliveredIds
  );
}

async function injectShopItems() {
  try {
    console.log("Building delivery JSON from pending shop items...");

    const { deliveries, deliveredIds } = await buildDeliveryPayload();
    const payload = { deliveries };
    const path = await remoteShopPath();

    console.log(`Uploading ${deliveries.length} deliveries to Nitrado...`);
    await ftpReader.uploadJson(path, payload);

    await clearDeliveredRows(deliveredIds);

    return {
      success: true,
      message: `Uploaded ${deliveries.length} deliveries to ${path}.`
    };
  } catch (err) {
    console.error("Shop injection failed:", err);
    return {
      success: false,
      message: "Injection failed: " + err.message
    };
  }
}

module.exports = { injectShopItems };
