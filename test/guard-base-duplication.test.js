const test = require("node:test");
const assert = require("node:assert/strict");

const {
  normalizeGamertag,
  normalizeMapKey
} = require("../src/guard/guardIdentity.js");
const {
  acquireGuardBaseCreationLock,
  activeBaseAtFlagLocation,
  activeBaseMembershipForPlayer,
  assertCanCreateBase,
  guardBaseCreationLockKey,
  pendingBaseSetupForPlayer,
  releaseGuardBaseCreationLock
} = require("../src/guard/guardBaseChecks.js");

function gtKey(value) {
  return normalizeGamertag(value);
}

function fakeDb({ bases = [], members = [], pending = [] } = {}) {
  return {
    async query(sql, params) {
      if (sql.includes("FROM guard_pending_base_setups")) {
        const [gamertagKey, mapKey] = params;
        return [pending.filter((row) =>
          gtKey(row.xbox_gamertag) === gamertagKey &&
          normalizeMapKey(row.map_key) === mapKey &&
          row.active !== false
        ).slice(0, 1)];
      }

      if (sql.includes("FROM guard_base_members")) {
        const [gamertagKey, mapKey, excludeBaseId] = params;
        const rows = members
          .filter((member) => gtKey(member.xbox_gamertag) === gamertagKey)
          .filter((member) => member.member_role !== "ignored")
          .map((member) => ({
            ...member,
            ...bases.find((base) => base.id === member.guard_base_id)
          }))
          .filter((row) => row?.status === "active")
          .filter((row) => normalizeMapKey(row.map_key) === mapKey)
          .filter((row) => !excludeBaseId || row.id !== excludeBaseId);
        return [rows.slice(0, 1)];
      }

      if (sql.includes("FROM guard_bases")) {
        const [mapKey, x, toleranceX, y, toleranceY] = params;
        return [bases.filter((base) =>
          normalizeMapKey(base.map_key) === mapKey &&
          base.status === "active" &&
          Math.abs(Number(base.world_x) - Number(x)) <= Number(toleranceX) &&
          Math.abs(Number(base.world_y) - Number(y)) <= Number(toleranceY)
        ).slice(0, 50)];
      }

      throw new Error(`Unexpected SQL in fake DB: ${sql}`);
    }
  };
}

function createLockingFakeConnection(state) {
  const waiters = state.waiters || (state.waiters = new Map());
  const locks = state.locks || (state.locks = new Set());

  async function acquire(lockKey) {
    while (locks.has(lockKey)) {
      await new Promise((resolve) => {
        const queue = waiters.get(lockKey) || [];
        queue.push(resolve);
        waiters.set(lockKey, queue);
      });
    }
    locks.add(lockKey);
    return 1;
  }

  function release(lockKey) {
    locks.delete(lockKey);
    const queue = waiters.get(lockKey) || [];
    const next = queue.shift();
    if (queue.length) waiters.set(lockKey, queue);
    else waiters.delete(lockKey);
    if (next) next();
    return 1;
  }

  return {
    async beginTransaction() {},
    async commit() {},
    async rollback() {},
    async query(sql, params) {
      if (sql.includes("GET_LOCK")) return [[{ lock_acquired: await acquire(params[0]) }]];
      if (sql.includes("RELEASE_LOCK")) return [[{ lock_released: release(params[0]) }]];
      if (sql.includes("INSERT INTO guard_bases")) {
        const insertId = ++state.nextBaseId;
        state.bases.push({
          id: insertId,
          name: `${params[2]}'s Base`,
          map_key: params[0],
          owner_gamertag: params[2],
          world_x: params[6],
          world_y: params[7],
          world_z: params[8],
          radius: params[9],
          status: "active"
        });
        return [{ insertId }];
      }
      if (sql.includes("INSERT INTO guard_base_members")) {
        state.members.push({
          guard_base_id: params[0],
          discord_id: params[1],
          xbox_gamertag: params[2],
          member_role: "owner"
        });
        return [{}];
      }
      return fakeDb(state).query(sql, params);
    }
  };
}

async function simulatedSave(connection, pending) {
  let lockKey = null;
  try {
    lockKey = await acquireGuardBaseCreationLock(connection, pending);
    await connection.beginTransaction();
    const canCreate = await assertCanCreateBase(connection, pending);
    if (!canCreate.ok) {
      await connection.commit();
      return canCreate;
    }
    const [result] = await connection.query(
      `INSERT INTO guard_bases
       (map_key,name,owner_discord_id,owner_gamertag,rule_key,flag_classname,
        world_x,world_y,world_z,radius,status)
       VALUES (?,?,?,?,?,?,?,?,?,?,'active')`,
      [
        pending.mapKey,
        `${pending.gamertag}'s Base`,
        "discord-1",
        pending.gamertag,
        "standard",
        "TerritoryFlag",
        pending.x,
        pending.y,
        0,
        pending.radius
      ]
    );
    await connection.query(
      `INSERT INTO guard_base_members
       (guard_base_id,discord_id,xbox_gamertag,member_role,added_by_discord_id)
       VALUES (?,?,?,'owner',?)`,
      [result.insertId, "discord-1", pending.gamertag, "discord-1"]
    );
    await connection.commit();
    return { ok: true, baseId: result.insertId };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    await releaseGuardBaseCreationLock(connection, lockKey);
  }
}

test("repeated flag scan before Save finds existing pending setup", async () => {
  const db = fakeDb({
    pending: [{ id: "pending-1", xbox_gamertag: "HELL SPAWN54", map_key: "Livonia", active: true }]
  });

  const row = await pendingBaseSetupForPlayer(db, "hellspawn54", "dayzOffline.enoch");

  assert.equal(row.id, "pending-1");
});

test("double-click or old Save button is blocked by active membership re-check", async () => {
  const db = fakeDb({
    bases: [{ id: 10, name: "HELLSPAWN54's Base", map_key: "livonia", status: "active", world_x: 1000, world_y: 2000 }],
    members: [{ guard_base_id: 10, xbox_gamertag: "Hell Spawn54", member_role: "owner" }]
  });

  const result = await assertCanCreateBase(db, {
    gamertag: "hellspawn54",
    mapKey: "enoch",
    x: 3000,
    y: 4000,
    radius: 30
  });

  assert.equal(result.ok, false);
  assert.equal(result.reason, "PLAYER_ALREADY_HAS_ACTIVE_BASE_ON_MAP");
  assert.equal(result.base.id, 10);
});

test("same player may have bases on two different maps", async () => {
  const db = fakeDb({
    bases: [{ id: 1, name: "Cherno Base", map_key: "chernarusplus", status: "active", world_x: 100, world_y: 100 }],
    members: [{ guard_base_id: 1, xbox_gamertag: "HELLSPAWN54", member_role: "owner" }]
  });

  const result = await assertCanCreateBase(db, {
    gamertag: "hell spawn54",
    mapKey: "sakhal",
    x: 5000,
    y: 5000,
    radius: 30
  });

  assert.equal(result.ok, true);
});

test("member added to existing base is not treated as another base on same canonical base", async () => {
  const db = fakeDb({
    bases: [{ id: 22, name: "Admins", map_key: "livonia", status: "active", world_x: 111, world_y: 222 }],
    members: [{ guard_base_id: 22, xbox_gamertag: "KAIJUZILLA6516", member_role: "member" }]
  });

  const otherBase = await activeBaseMembershipForPlayer(db, "kaijuzilla6516", "livonia", 22);

  assert.equal(otherBase, null);
});

test("member added to existing base is blocked from another active base on same map", async () => {
  const db = fakeDb({
    bases: [
      { id: 22, name: "Admins", map_key: "livonia", status: "active", world_x: 111, world_y: 222 },
      { id: 23, name: "Other Base", map_key: "livonia", status: "active", world_x: 333, world_y: 444 }
    ],
    members: [{ guard_base_id: 23, xbox_gamertag: "KAIJUZILLA6516", member_role: "member" }]
  });

  const otherBase = await activeBaseMembershipForPlayer(db, "kai juzilla6516", "dayzOffline.enoch", 22);

  assert.equal(otherBase.id, 23);
});

test("same physical flag rediscovered is matched by location tolerance", async () => {
  const db = fakeDb({
    bases: [{ id: 3, name: "Flag Base", map_key: "sakhal", status: "active", world_x: 8000, world_y: 9000 }]
  });

  const base = await activeBaseAtFlagLocation(db, "sakhal", 8006, 9004, 30);

  assert.equal(base.id, 3);
});

test("nearby separate flags outside physical tolerance are not collapsed", async () => {
  const db = fakeDb({
    bases: [{ id: 4, name: "Nearby Base", map_key: "sakhal", status: "active", world_x: 8000, world_y: 9000 }]
  });

  const base = await activeBaseAtFlagLocation(db, "sakhal", 8012, 9000, 30);

  assert.equal(base, null);
});

test("concurrent Save requests serialize before creating a Guard base", async () => {
  const state = { bases: [], members: [], nextBaseId: 0 };
  const pending = {
    gamertag: "HELL SPAWN54",
    mapKey: "dayzOffline.enoch",
    x: 3200.4,
    y: 10440.7,
    radius: 30
  };
  const first = simulatedSave(createLockingFakeConnection(state), pending);
  const second = simulatedSave(createLockingFakeConnection(state), {
    ...pending,
    gamertag: "hellspawn54"
  });

  const results = await Promise.all([first, second]);

  assert.equal(state.bases.length, 1);
  assert.equal(state.members.length, 1);
  assert.equal(results.filter((result) => result.ok).length, 1);
  assert.equal(results.filter((result) => result.reason === "PLAYER_ALREADY_HAS_ACTIVE_BASE_ON_MAP").length, 1);
});

test("Guard base creation lock key is stable for normalized player map and flag", () => {
  assert.equal(
    guardBaseCreationLockKey({ gamertag: "HELL SPAWN54", mapKey: "dayzOffline.enoch", x: 3200.4, y: 10440.7 }),
    guardBaseCreationLockKey({ gamertag: "hellspawn54", mapKey: "livonia", x: 3200.49, y: 10440.72 })
  );
});

test("gamertag spacing and case variants normalize to one identity", () => {
  assert.equal(normalizeGamertag(" HELL Spawn54 "), "hellspawn54");
  assert.equal(normalizeGamertag("hellspawn54"), "hellspawn54");
});

test("map key variants normalize to one canonical map identity", () => {
  assert.equal(normalizeMapKey("dayzOffline.enoch"), "livonia");
  assert.equal(normalizeMapKey("Livonia"), "livonia");
  assert.equal(normalizeMapKey("CHERNARUSPLUS"), "chernarusplus");
});
