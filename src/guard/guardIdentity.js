function normalizeGamertag(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "");
}

function normalizeMapKey(value) {
  const key = String(value || "chernarusplus")
    .trim()
    .toLowerCase()
    .replace(/^dayzoffline\./, "")
    .replace(/^dayz_/, "")
    .replace(/[^a-z0-9]+/g, "");

  if (["chernarus", "chernarusplus", "chernarusplusgloom"].includes(key)) return "chernarusplus";
  if (["enoch", "livonia"].includes(key)) return "livonia";
  if (key === "sakhal") return "sakhal";
  return key || "chernarusplus";
}

function sqlNormalizeGamertag(columnSql) {
  return `REPLACE(LOWER(${columnSql}),' ','')`;
}

function sameFlagLocation(a, b, toleranceMeters = 10) {
  const ax = Number(a?.world_x ?? a?.x);
  const ay = Number(a?.world_y ?? a?.y);
  const bx = Number(b?.world_x ?? b?.x);
  const by = Number(b?.world_y ?? b?.y);
  if (![ax, ay, bx, by].every(Number.isFinite)) return false;
  return Math.hypot(ax - bx, ay - by) <= Number(toleranceMeters || 0);
}

module.exports = {
  normalizeGamertag,
  normalizeMapKey,
  sameFlagLocation,
  sqlNormalizeGamertag
};
