const crypto = require("node:crypto");
const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
} = require("discord.js");
const db = require("../database.js");
const {
  validateTemplate,
  transformTemplate,
  maxDistanceFrom,
  baseJsonPath,
  localTemplatePath,
  normalisePlacementType,
  requiredMarkerKeys,
} = require("./structureEngine.js");
const { appendObjects } = require("./nitradoStructureDeploy.js");

const STAGES = {
  awaiting_back: {
    key: "back",
    label: "BACK",
    next: "awaiting_heading",
    nextInstruction: "Back marker captured. Reply in this DM with the in-game map degree you want the structure to face. Use 0-359.",
  },
  awaiting_centre: {
    key: "centre",
    label: "CENTRE",
    next: "awaiting_heading",
    nextInstruction: "Centre marker captured. Reply in this DM with the in-game map degree you want the structure to face. Use 0-359.",
  },
  awaiting_front: {
    key: "front",
    label: "FRONT",
    next: "ready_to_install",
    nextInstruction: "Both anchors are captured. T.O.W.L is preparing the installation.",
  },
};

function placementTypeFor(row) {
  return normalisePlacementType(row?.placement_type || row?.template_placement_type);
}

function firstStageForPlacementType(placementType) {
  return placementTypeFor({ placement_type: placementType }) === "three_anchor"
    ? "awaiting_back"
    : "awaiting_centre";
}

function placementInstructions(template = {}) {
  return placementTypeFor(template) === "three_anchor"
    ? [
        "Go to your base and place fireworks at the BACK edge of where the structure should anchor.",
        "Then wait for the DM instructions.",
        "",
        "T.O.W.L uses the BACK marker and the map degree you reply with for direction.",
      ]
    : [
        "Go to your base and place fireworks where the CENTRE of the structure should be.",
        "Then wait for the DM instructions.",
        "T.O.W.L uses the CENTRE marker and the map degree you reply with for direction.",
      ];
}

function rankValue(rank) {
  return {
    Bronze: 1,
    Silver: 2,
    Gold: 3,
    Platinum: 4,
    Diamond: 5,
    Legendary: 6,
  }[rank || "Bronze"] || 0;
}

function point(row, prefix) {
  return {
    x: Number(row[`${prefix}_x`]),
    y: Number(row[`${prefix}_y`]),
    z: Number(row[`${prefix}_z`]),
  };
}

function hasPoint(row, prefix) {
  const p = point(row, prefix);
  return [p.x, p.y, p.z].every(Number.isFinite);
}

function vector(from, to) {
  return {
    x: Number(to.x) - Number(from.x),
    y: Number(to.y) - Number(from.y),
  };
}

function vectorLength(v) {
  return Math.hypot(v.x, v.y);
}

function headingPoint(anchor, degrees, distance = 10) {
  const radians = Number(degrees) * Math.PI / 180;
  return {
    x: Number(anchor.x) + Math.sin(radians) * distance,
    y: Number(anchor.y) + Math.cos(radians) * distance,
    z: Number(anchor.z),
  };
}

function markerForwardOffsetMeters() {
  const value = Number(process.env.STRUCTURE_FIREWORK_ANCHOR_FORWARD_OFFSET_METERS ?? 2.5);
  return Number.isFinite(value) ? value : 2.5;
}

function correctedMarkerAnchor(marker, heading) {
  return headingPoint(marker, heading, markerForwardOffsetMeters());
}

function parseHeadingDegrees(content) {
  const match = String(content || "").trim().match(/^(\d{1,3})(?:\.\d+)?(?:\s*(?:deg|degree|degrees))?$/i);
  if (!match) return null;
  const value = Number(match[1]);
  if (!Number.isFinite(value) || value < 0 || value > 359) return null;
  return value;
}

function validatePlacementHeading(templatePath, placement) {
  const placementType = placementTypeFor(placement);
  validateTemplate(templatePath, placementType);
  const placedFront = placementType === "three_anchor"
    ? vector(placement.back, placement.front)
    : vector(placement.centre, placement.front);

  const minimumDistance = placementType === "three_anchor" ? 1.5 : 0.5;
  if (vectorLength(placedFront) < minimumDistance) {
    throw new Error(placementType === "three_anchor" ? "BACK_FRONT_MARKERS_TOO_CLOSE" : "FRONT_MARKER_TOO_CLOSE_TO_CENTRE");
  }
}

function toRemoteBasePath(baseId) {
  return baseJsonPath(baseId);
}

async function activeBaseForPlayer(connection, gamertag) {
  const [[mapSetting] = []] = await connection.query(
    "SELECT setting_value FROM server_settings WHERE setting_key='active_map' LIMIT 1"
  );
  const mapKey = mapSetting?.setting_value || "chernarusplus";
  const [rows] = await connection.query(
    `SELECT b.*,m.member_role
     FROM guard_base_members m
     JOIN guard_bases b ON b.id=m.guard_base_id
     WHERE LOWER(m.xbox_gamertag)=LOWER(?)
       AND b.map_key=?
       AND b.status='active'
     ORDER BY CASE WHEN m.member_role='owner' THEN 0 ELSE 1 END, b.id ASC
     LIMIT 1`,
    [gamertag, mapKey]
  );
  return rows[0] || null;
}

async function templateForShopItem(connection, item) {
  if (item.structure_template_id) {
    const [rows] = await connection.query(
      "SELECT * FROM base_structure_templates WHERE id=? AND active=1 LIMIT 1",
      [item.structure_template_id]
    );
    return rows[0] || null;
  }

  const [rows] = await connection.query(
    "SELECT * FROM base_structure_templates WHERE LOWER(display_name)=LOWER(?) AND active=1 LIMIT 1",
    [item.name]
  );
  return rows[0] || null;
}

async function createPendingPurchase(connection, { player, item, template, base, price }) {
  const purchaseKey = `BSP-${crypto.randomUUID()}`;
  const firstStage = firstStageForPlacementType(template.placement_type);
  await connection.query(
    `INSERT INTO base_structure_purchases
     (purchase_key,discord_id,xbox_gamertag,guard_base_id,template_id,shop_item_id,price_paid,status,placement_stage)
     VALUES (?,?,?,?,?,?,?,'pending_placement',?)`,
    [purchaseKey, player.discord_id, player.xbox_gamertag, base.id, template.id, item.id, price, firstStage]
  );
  return purchaseKey;
}

async function buyStructure({ connection, player, item, quantity }) {
  if (quantity !== 1) {
    return { ok: false, message: "Custom base structures must be bought one at a time." };
  }
  if (!player.xbox_gamertag) {
    return { ok: false, message: "You must link your Xbox gamertag before buying base structures." };
  }

  const template = await templateForShopItem(connection, item);
  if (!template) {
    return { ok: false, message: "That structure shop item is missing its template setup." };
  }

  const playerRank = player.level || "Bronze";
  const requiredRank = template.required_level || item.required_level || "Bronze";
  if (rankValue(playerRank) < rankValue(requiredRank)) {
    return { ok: false, message: `**${template.display_name}** requires **${requiredRank}** rank.` };
  }

  const base = await activeBaseForPlayer(connection, player.xbox_gamertag);
  if (!base) {
    return {
      ok: false,
      message: "No active Guard base found for your gamertag. Save a Guard base first, or ask the base owner to add you to their flag/base list.",
    };
  }

  const templatePath = localTemplatePath(template.template_file);
  const validation = validateTemplate(templatePath, placementTypeFor(template));
  const price = Number(item.cost || template.price || 0);

  const purchaseKey = await createPendingPurchase(connection, {
    player,
    item,
    template: { ...template, object_count: validation.objectCount },
    base,
    price,
  });

  await connection.query(
    "UPDATE base_structure_templates SET object_count=?, imported_at=COALESCE(imported_at,NOW()) WHERE id=?",
    [validation.objectCount, template.id]
  );

  return { ok: true, purchaseKey, template, base, objectCount: validation.objectCount };
}

async function importTemplate({
  templateKey,
  displayName,
  description = null,
  requiredLevel = "Bronze",
  price = 0,
  templateFile,
  shopItem = true,
  placementType = "two_anchor",
}) {
  const templatePath = localTemplatePath(templateFile);
  const mode = normalisePlacementType(placementType);
  const validation = validateTemplate(templatePath, mode);
  const connection = await db.getConnection();

  try {
    await connection.beginTransaction();
    const [result] = await connection.query(
      `INSERT INTO base_structure_templates
       (template_key,display_name,description,required_level,price,template_file,placement_type,object_count,active,imported_at)
       VALUES (?,?,?,?,?,?,?,?,1,NOW())
       ON DUPLICATE KEY UPDATE
         display_name=VALUES(display_name),
         description=VALUES(description),
         required_level=VALUES(required_level),
         price=VALUES(price),
         template_file=VALUES(template_file),
         placement_type=VALUES(placement_type),
         object_count=VALUES(object_count),
         active=1,
         imported_at=NOW()`,
      [
        templateKey,
        displayName,
        description,
        requiredLevel,
        price,
        templateFile,
        mode,
        validation.objectCount,
      ]
    );

    const [templates] = await connection.query(
      "SELECT id FROM base_structure_templates WHERE template_key=? LIMIT 1",
      [templateKey]
    );
    const templateId = templates[0]?.id || result.insertId;

    if (shopItem) {
      const [existingItems] = await connection.query(
        "SELECT id FROM shop_items WHERE LOWER(name)=LOWER(?) LIMIT 1",
        [displayName]
      );

      if (existingItems.length) {
        await connection.query(
          `UPDATE shop_items
           SET description=?,tier=?,cost=?,required_level=?,item_type='structure',
               structure_template_id=?,placement_type=?,object_count=?
           WHERE id=?`,
          [
            description || "Custom base structure",
            requiredLevel,
            price,
            requiredLevel,
            templateId,
            mode,
            validation.objectCount,
            existingItems[0].id,
          ]
        );
      } else {
        await connection.query(
          `INSERT INTO shop_items
           (name,description,tier,cost,required_level,item_type,structure_template_id,placement_type,object_count)
           VALUES (?,?,?,?,?,'structure',?,?,?)`,
          [
            displayName,
            description || "Custom base structure",
            requiredLevel,
            price,
            requiredLevel,
            templateId,
            mode,
            validation.objectCount,
          ]
        );
      }

      const quartermasterClass = `TOWL_STRUCTURE_${templateKey}`;
      const [qmTables] = await connection.query("SHOW TABLES LIKE 'quartermaster_items'");
      if (qmTables.length) {
        const [existingQm] = await connection.query(
          "SELECT id FROM quartermaster_items WHERE item_class=? LIMIT 1",
          [quartermasterClass]
        );
        if (existingQm.length) {
          await connection.query(
            `UPDATE quartermaster_items
             SET display_name=?,description=?,category='builder',quartermaster_rank='Builder',
                 required_rank=?,token_cost=?,cache_slots=0,builder_storage=0,storable=0,
                 deliverable=0,daily_limit=1,base_quantity=1,active=1
             WHERE id=?`,
            [
              displayName,
              description || "Custom base structure",
              requiredLevel,
              price,
              existingQm[0].id,
            ]
          );
        } else {
          await connection.query(
            `INSERT INTO quartermaster_items
             (item_class,display_name,description,category,quartermaster_rank,required_rank,
              token_cost,cache_slots,builder_storage,storable,deliverable,daily_limit,base_quantity,active,sort_order)
             VALUES (?,?,?,'builder','Builder',?, ?,0,0,0,0,1,1,1,0)`,
            [
              quartermasterClass,
              displayName,
              description || "Custom base structure",
              requiredLevel,
              price,
            ]
          );
        }
      }
    }

    await connection.commit();
    return {
      ok: true,
      templateId,
      objectCount: validation.objectCount,
      markers: validation.markers,
      placementType: mode,
    };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

async function sendPlacementStart(client, discordId, template, base) {
  const user = await client.users.fetch(discordId).catch(() => null);
  if (!user) return false;

  await user.send({
    embeds: [
      new EmbedBuilder()
        .setTitle("T.O.W.L Structure Placement Started")
        .setColor("#b77b47")
        .setDescription(
          [
            `Structure: **${template.display_name}**`,
            `Base: **${base.name || `${base.owner_gamertag}'s Base`}**`,
            "",
            ...placementInstructions(template),
          ].join("\n")
        ),
    ],
  }).catch(() => {});

  return true;
}

function startMaintenance(client) {
  const cycle = async () => {
    try {
      const [rows] = await db.query(
        `SELECT p.id,p.discord_id,t.display_name,t.placement_type,b.name,b.owner_gamertag
         FROM base_structure_purchases p
         JOIN base_structure_templates t ON t.id=p.template_id
         JOIN guard_bases b ON b.id=p.guard_base_id
         WHERE p.status='pending_placement'
           AND p.placement_stage IN ('awaiting_back','awaiting_centre')
           AND p.placement_notice_sent_at IS NULL
         ORDER BY p.id ASC
         LIMIT 10`
      );

      for (const row of rows) {
        await sendPlacementStart(
          client,
          row.discord_id,
          { display_name: row.display_name, placement_type: row.placement_type },
          { name: row.name, owner_gamertag: row.owner_gamertag }
        );
        await db.query(
          "UPDATE base_structure_purchases SET placement_notice_sent_at=NOW() WHERE id=?",
          [row.id]
        );
      }
    } catch (error) {
      console.warn("[BASE STRUCTURE] Placement notice worker failed:", error.message);
    }
  };

  setTimeout(cycle, 15000).unref();
  setInterval(cycle, 60000).unref();
}

async function detectFireplaceForGamertag(gamertag, x, y, z, client) {
  return { matched: false, reason: "structure_markers_use_fireworks" };
}

async function detectFieldMarkerForGamertag(gamertag, object, x, y, z, client) {
  if (!String(object || "").toLowerCase().includes("firework")) {
    return { matched: false, reason: "not_structure_marker" };
  }

  const connection = await db.getConnection();
  try {
    await connection.beginTransaction();
    const [rows] = await connection.query(
      `SELECT p.*,t.display_name,t.placement_type,b.name AS base_name
       FROM base_structure_purchases p
       JOIN base_structure_templates t ON t.id=p.template_id
       JOIN guard_bases b ON b.id=p.guard_base_id
       WHERE LOWER(p.xbox_gamertag)=LOWER(?)
         AND p.status='pending_placement'
         AND p.placement_stage IN ('awaiting_back','awaiting_centre','awaiting_front')
       ORDER BY p.id ASC
       LIMIT 1
       FOR UPDATE`,
      [gamertag]
    );

    if (!rows.length) {
      await connection.rollback();
      return { matched: false, reason: "not_waiting" };
    }

    const purchase = rows[0];
    const stage = STAGES[purchase.placement_stage];
    if (!stage) {
      await connection.rollback();
      return { matched: false, reason: "bad_stage" };
    }

    await connection.query(
      `UPDATE base_structure_purchases
       SET ${stage.key}_x=?,${stage.key}_y=?,${stage.key}_z=?,
           placement_stage=?
       WHERE id=?`,
      [x, y, z, `${stage.key}_detected`, purchase.id]
    );
    await connection.commit();

    await sendMarkerConfirm(client, purchase, stage, { x, y, z });
    return { matched: true, discordId: purchase.discord_id, stage: stage.key };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

async function sendMarkerConfirm(client, purchase, stage, pos) {
  const user = await client.users.fetch(purchase.discord_id).catch(() => null);
  if (!user) return false;

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`base-structure:confirm:${purchase.purchase_key}:${stage.key}`)
      .setLabel(`Confirm ${stage.label}`)
      .setStyle(ButtonStyle.Success),
    new ButtonBuilder()
      .setCustomId(`base-structure:cancel:${purchase.purchase_key}:${stage.key}`)
      .setLabel("Cancel")
      .setStyle(ButtonStyle.Secondary)
  );

  await user.send({
    embeds: [
      new EmbedBuilder()
        .setTitle(`T.O.W.L ${stage.label} Marker Detected`)
        .setColor("#b77b47")
        .setDescription(
          [
            `Structure: **${purchase.display_name}**`,
            `Base: **${purchase.base_name || "Registered Guard Base"}**`,
            "",
            "Confirm this fireworks marker if it is correct.",
          ].join("\n")
        )
        .addFields(
          { name: "X", value: Number(pos.x).toFixed(2), inline: true },
          { name: "Y", value: Number(pos.y).toFixed(2), inline: true },
          { name: "Z", value: Number(pos.z).toFixed(2), inline: true }
        ),
    ],
    components: [row],
  }).catch(() => {});

  return true;
}

async function handleButton(interaction) {
  if (!interaction.isButton() || !interaction.customId.startsWith("base-structure:")) return false;

  const [, action, purchaseKey, marker] = interaction.customId.split(":");
  const connection = await db.getConnection();

  try {
    await connection.beginTransaction();
    const [rows] = await connection.query(
      `SELECT p.*,t.display_name,t.template_file,t.placement_type,b.map_key,b.radius,b.world_x,b.world_y,b.world_z,
              b.owner_gamertag,b.name AS base_name
       FROM base_structure_purchases p
       JOIN base_structure_templates t ON t.id=p.template_id
       JOIN guard_bases b ON b.id=p.guard_base_id
       WHERE p.purchase_key=? AND p.discord_id=?
       LIMIT 1
       FOR UPDATE`,
      [purchaseKey, interaction.user.id]
    );

    if (!rows.length) {
      await connection.rollback();
      await interaction.reply({ content: "That structure placement request was not found.", flags: 64 });
      return true;
    }

    const purchase = rows[0];
    if (action === "cancel") {
      await connection.query(
        "UPDATE base_structure_purchases SET status='cancelled',placement_stage='cancelled' WHERE id=?",
        [purchase.id]
      );
      await connection.commit();
      await interaction.reply({ content: "Structure placement cancelled. Tokens were already spent, so ask admin if this was accidental.", flags: 64 });
      return true;
    }

    const detectedStage = `${marker}_detected`;
    if (purchase.placement_stage !== detectedStage) {
      await connection.rollback();
      await interaction.reply({ content: "That marker is not the current placement step anymore.", flags: 64 });
      return true;
    }

    const current = Object.values(STAGES).find(stage => stage.key === marker);
    if (!current) {
      await connection.rollback();
      await interaction.reply({ content: "Unknown structure marker.", flags: 64 });
      return true;
    }

    if (current.next === "awaiting_heading") {
      const updates = ["placement_stage=?"];
      const params = [current.next];
      if (marker === "back") {
        updates.push("centre_x=?,centre_y=?,centre_z=?");
        params.push(purchase.back_x, purchase.back_y, purchase.back_z);
      }
      params.push(purchase.id);
      await connection.query(
        `UPDATE base_structure_purchases SET ${updates.join(",")} WHERE id=?`,
        params
      );
      await connection.commit();
      await interaction.reply({ content: current.nextInstruction, flags: 64 });
      return true;
    }

    if (current.next !== "ready_to_install") {
      await connection.query(
        "UPDATE base_structure_purchases SET placement_stage=? WHERE id=?",
        [current.next, purchase.id]
      );
      await connection.commit();
      await interaction.reply({ content: current.nextInstruction, flags: 64 });
      return true;
    }

    await connection.query(
      "UPDATE base_structure_purchases SET placement_stage='installing' WHERE id=?",
      [purchase.id]
    );
    await connection.commit();

    await interaction.reply({ content: "All markers confirmed. T.O.W.L is generating and deploying the base structure JSON now.", flags: 64 });
    const result = await installPurchase(purchase.id);
    await interaction.followUp({ content: result.message, flags: 64 }).catch(() => {});
    return true;
  } catch (error) {
    await connection.rollback();
    console.error("[BASE STRUCTURE] Button failed:", error);
    await interaction.reply({ content: `Structure placement failed: ${error.message}`, flags: 64 }).catch(() => {});
    return true;
  } finally {
    connection.release();
  }
}

async function handleHeadingMessage(message) {
  if (!message || message.author?.bot) return false;
  const channel = message.channel;
  const isDm = channel?.type === 1 || channel?.isDMBased?.();
  if (!isDm) return false;

  const heading = parseHeadingDegrees(message.content);
  if (heading == null) return false;

  const connection = await db.getConnection();
  try {
    await connection.beginTransaction();
    const [rows] = await connection.query(
      `SELECT p.*,t.display_name,t.placement_type
       FROM base_structure_purchases p
       JOIN base_structure_templates t ON t.id=p.template_id
       WHERE p.discord_id=?
         AND p.status='pending_placement'
         AND p.placement_stage='awaiting_heading'
       ORDER BY p.id ASC
       LIMIT 1
       FOR UPDATE`,
      [message.author.id]
    );

    if (!rows.length) {
      await connection.rollback();
      return false;
    }

    const purchase = rows[0];
    const placementType = placementTypeFor(purchase);
    const anchorKey = placementType === "three_anchor" ? "back" : "centre";
    if (!hasPoint(purchase, anchorKey)) throw new Error(`MISSING_${anchorKey.toUpperCase()}_MARKER`);

    const marker = point(purchase, anchorKey);
    const anchor = correctedMarkerAnchor(marker, heading);
    const front = headingPoint(anchor, heading);
    const updates = [
      `${anchorKey}_x=?`,
      `${anchorKey}_y=?`,
      `${anchorKey}_z=?`,
      "front_x=?",
      "front_y=?",
      "front_z=?",
      "placement_stage='installing'",
    ];
    const params = [anchor.x, anchor.y, anchor.z, front.x, front.y, front.z];
    if (placementType === "three_anchor" && !hasPoint(purchase, "centre")) {
      updates.push("centre_x=?","centre_y=?","centre_z=?");
      params.push(anchor.x, anchor.y, anchor.z);
    }
    params.push(purchase.id);

    await connection.query(
      `UPDATE base_structure_purchases SET ${updates.join(",")} WHERE id=?`,
      params
    );
    await connection.commit();

    await message.reply(`Heading **${heading} degrees** saved. T.O.W.L adjusted the firework marker ${markerForwardOffsetMeters()}m forward to line up with the placed marker, then generated and deployed the structure JSON.`).catch(() => {});
    const result = await installPurchase(purchase.id);
    await message.reply(result.message).catch(() => {});
    return true;
  } catch (error) {
    await connection.rollback().catch(() => {});
    console.error("[BASE STRUCTURE] Heading message failed:", error);
    await message.reply(`Structure placement failed: ${error.message}`).catch(() => {});
    return true;
  } finally {
    connection.release();
  }
}

async function installPurchase(purchaseId) {
  const connection = await db.getConnection();
  try {
    await connection.beginTransaction();
    const [rows] = await connection.query(
      `SELECT p.*,t.display_name,t.template_file,t.placement_type,b.map_key,b.radius,b.world_x,b.world_y,b.world_z,
              b.owner_gamertag,b.name AS base_name
       FROM base_structure_purchases p
       JOIN base_structure_templates t ON t.id=p.template_id
       JOIN guard_bases b ON b.id=p.guard_base_id
       WHERE p.id=?
       LIMIT 1
       FOR UPDATE`,
      [purchaseId]
    );
    if (!rows.length) throw new Error("PURCHASE_NOT_FOUND");
    const purchase = rows[0];
    const placementType = placementTypeFor(purchase);

    for (const marker of requiredMarkerKeys(placementType)) {
      if (!hasPoint(purchase, marker)) throw new Error(`MISSING_${marker.toUpperCase()}_MARKER`);
    }

    const templatePath = localTemplatePath(purchase.template_file);
    const placement = {
      back: hasPoint(purchase, "back") ? point(purchase, "back") : null,
      centre: point(purchase, "centre"),
      front: point(purchase, "front"),
      placement_type: placementType,
    };
    validatePlacementHeading(templatePath, placement);
    const objects = transformTemplate(templatePath, placement, placementType);

    const radius = Number(purchase.radius || 30);
    const maxDistance = maxDistanceFrom(objects, {
      x: Number(purchase.world_x),
      y: Number(purchase.world_y),
    });

    if (maxDistance > radius) {
      const message = `${purchase.display_name} would extend ${maxDistance.toFixed(1)}m from the flag, outside the ${radius}m Guard radius. Move closer to the flag.`;
      await connection.query(
        "UPDATE base_structure_purchases SET status='rejected',placement_stage='rejected',error_message=? WHERE id=?",
        [message, purchase.id]
      );
      await connection.commit();
      return { ok: false, message };
    }

    const relativeJsonPath = toRemoteBasePath(purchase.guard_base_id);
    const installationKey = `BSI-${crypto.randomUUID()}`;
    const [installation] = await connection.query(
      `INSERT INTO base_structure_installations
       (installation_key,purchase_id,guard_base_id,template_id,purchased_by_discord_id,
        purchased_by_gamertag,base_owner_gamertag,map_key,json_path,object_count,
        centre_x,centre_y,centre_z,status)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,'deploying')`,
      [
        installationKey,
        purchase.id,
        purchase.guard_base_id,
        purchase.template_id,
        purchase.discord_id,
        purchase.xbox_gamertag,
        purchase.owner_gamertag,
        purchase.map_key,
        relativeJsonPath,
        objects.length,
        purchase.centre_x,
        purchase.centre_y,
        purchase.centre_z,
      ]
    );

    await connection.commit();

    const deploy = await appendObjects({
      mapKey: purchase.map_key,
      relativeJsonPath,
      objects,
    });

    await db.query(
      "UPDATE base_structure_purchases SET status='pending_restart',placement_stage='complete' WHERE id=?",
      [purchase.id]
    );
    await db.query(
      "UPDATE base_structure_installations SET status='pending_restart' WHERE id=?",
      [installation.insertId]
    );
    await db.query(
      `INSERT INTO base_structure_deploy_log
       (installation_id,guard_base_id,action,remote_path,status,message)
       VALUES (?,?,?,?,?,?)`,
      [
        installation.insertId,
        purchase.guard_base_id,
        "append_objects",
        deploy.remotePath,
        "ok",
        JSON.stringify(deploy),
      ]
    );

    return {
      ok: true,
      message:
        `Installed **${purchase.display_name}** into **${relativeJsonPath}**.\n` +
        `Objects added: **${objects.length}**.\n` +
        "It will appear after the next server restart.",
    };
  } catch (error) {
    await connection.rollback().catch(() => {});
    await db.query(
      "UPDATE base_structure_purchases SET status='failed',error_message=? WHERE id=?",
      [String(error.message || error).slice(0, 2000), purchaseId]
    ).catch(() => {});
    throw error;
  } finally {
    connection.release();
  }
}

module.exports = {
  importTemplate,
  startMaintenance,
  buyStructure,
  sendPlacementStart,
  detectFireplaceForGamertag,
  detectFieldMarkerForGamertag,
  handleButton,
  handleHeadingMessage,
  installPurchase,
};
