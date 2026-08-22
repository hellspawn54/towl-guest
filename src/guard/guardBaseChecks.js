const {
  normalizeGamertag,
  normalizeMapKey,
  sqlNormalizeGamertag
} = require("./guardIdentity.js");
const crypto = require("node:crypto");

const SAME_FLAG_TOLERANCE_METERS = 10;

function guardBaseCreationLockKey({ gamertag, mapKey, x, y }) {
  const raw = [
    normalizeGamertag(gamertag),
    normalizeMapKey(mapKey),
    Math.round(Number(x)),
    Math.round(Number(y))
  ].join(":");
  return `towl:guard:create:${crypto.createHash("sha1").update(raw).digest("hex")}`;
}

async function acquireGuardBaseCreationLock(queryable, options) {
  const lockKey = guardBaseCreationLockKey(options);
  const [rows] = await queryable.query("SELECT GET_LOCK(?,10) AS lock_acquired", [lockKey]);
  if (Number(rows?.[0]?.lock_acquired) !== 1) {
    const error = new Error("Could not lock Guard base creation request.");
    error.code = "GUARD_BASE_CREATE_LOCK_TIMEOUT";
    error.lockKey = lockKey;
    throw error;
  }
  return lockKey;
}

async function releaseGuardBaseCreationLock(queryable, lockKey) {
  if (!lockKey) return;
  await queryable.query("SELECT RELEASE_LOCK(?) AS lock_released", [lockKey]);
}

async function activeBaseMembershipForPlayer(queryable, gamertag, mapKey, excludeBaseId = null) {
  const params = [normalizeGamertag(gamertag), normalizeMapKey(mapKey)];
  let excludeSql = "";
  if (excludeBaseId) {
    excludeSql = " AND b.id<>?";
    params.push(excludeBaseId);
  }
  const [rows] = await queryable.query(
    `SELECT b.id,b.name,b.map_key,m.member_role,m.xbox_gamertag
     FROM guard_base_members m
     JOIN guard_bases b ON b.id=m.guard_base_id
     WHERE ${sqlNormalizeGamertag("m.xbox_gamertag")}=?
       AND b.map_key=?
       AND b.status='active'
       AND m.member_role<>'ignored'
       ${excludeSql}
     LIMIT 1`,
    params
  );
  return rows[0] || null;
}

async function pendingBaseSetupForPlayer(queryable, gamertag, mapKey) {
  const [rows] = await queryable.query(
    `SELECT id,map_key,xbox_gamertag,world_x,world_y,world_z
     FROM guard_pending_base_setups
     WHERE ${sqlNormalizeGamertag("xbox_gamertag")}=?
       AND map_key=?
       AND expires_at>NOW()
     ORDER BY created_at DESC
     LIMIT 1`,
    [normalizeGamertag(gamertag), normalizeMapKey(mapKey)]
  );
  return rows[0] || null;
}

async function activeBaseAtFlagLocation(queryable, mapKey, x, y, radius = SAME_FLAG_TOLERANCE_METERS) {
  const tolerance = SAME_FLAG_TOLERANCE_METERS;
  const [rows] = await queryable.query(
    `SELECT id,name,map_key,owner_gamertag,world_x,world_y,world_z,radius
     FROM guard_bases
     WHERE map_key=?
       AND status='active'
       AND ABS(world_x-?)<=?
       AND ABS(world_y-?)<=?
     LIMIT 50`,
    [normalizeMapKey(mapKey), Number(x), tolerance, Number(y), tolerance]
  );
  return rows.find((base) => {
    const bx = Number(base.world_x);
    const by = Number(base.world_y);
    return Number.isFinite(bx) &&
      Number.isFinite(by) &&
      Math.hypot(bx - Number(x), by - Number(y)) <= tolerance;
  }) || null;
}

async function assertCanCreateBase(queryable, { gamertag, mapKey, x, y, radius }) {
  const membership = await activeBaseMembershipForPlayer(queryable, gamertag, mapKey);
  if (membership) {
    return { ok: false, reason: "PLAYER_ALREADY_HAS_ACTIVE_BASE_ON_MAP", base: membership };
  }
  const existingFlagBase = await activeBaseAtFlagLocation(queryable, mapKey, x, y, radius);
  if (existingFlagBase) {
    return { ok: false, reason: "ACTIVE_BASE_ALREADY_EXISTS_AT_FLAG_LOCATION", base: existingFlagBase };
  }
  return { ok: true };
}

module.exports = {
  SAME_FLAG_TOLERANCE_METERS,
  acquireGuardBaseCreationLock,
  activeBaseAtFlagLocation,
  activeBaseMembershipForPlayer,
  assertCanCreateBase,
  guardBaseCreationLockKey,
  pendingBaseSetupForPlayer,
  releaseGuardBaseCreationLock
};
