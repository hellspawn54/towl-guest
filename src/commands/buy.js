const { SlashCommandBuilder, EmbedBuilder } = require("discord.js");
const db = require("../database.js");
const baseStructures = require("../baseStructures/baseStructureService.js");

const RANK_ORDER = {
  Bronze: 1,
  Silver: 2,
  Gold: 3,
  Platinum: 4,
  Diamond: 5,
  Legendary: 5,
};

function rankValue(rank) {
  return RANK_ORDER[rank || "Bronze"] || 0;
}

async function activeMap(connection) {
  const [rows] = await connection.query(
    "SELECT setting_value FROM server_settings WHERE setting_key='active_map' LIMIT 1"
  ).catch(() => [[]]);
  return rows[0]?.setting_value || "chernarusplus";
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName("buy")
    .setDescription("Buy an item from the T.O.W.L shop.")
    .addStringOption(option =>
      option
        .setName("item")
        .setDescription("The item you want to buy")
        .setRequired(true)
        .setAutocomplete(true)
    )
    .addIntegerOption(option =>
      option
        .setName("quantity")
        .setDescription("How many you want to buy")
        .setRequired(false)
        .setMinValue(1)
        .setMaxValue(100)
    ),

  async autocomplete(interaction) {
    const focused = interaction.options.getFocused().toLowerCase();

    const [items] = await db.query(
      "SELECT name FROM shop_items WHERE LOWER(name) LIKE ? ORDER BY name ASC LIMIT 25",
      [`%${focused}%`]
    );

    await interaction.respond(
      items.map(item => ({
        name: item.name,
        value: item.name,
      }))
    );
  },

  async execute(interaction) {
    await interaction.deferReply({ flags: 64 });

    const discordId = interaction.user.id;
    const itemName = interaction.options.getString("item");
    const quantity = interaction.options.getInteger("quantity") || 1;

    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 100) {
      return interaction.editReply("Quantity must be between 1 and 100.");
    }

    let connection;

    try {
      connection = await db.getConnection();
      await connection.beginTransaction();

      const [playerRows] = await connection.query(
        "SELECT * FROM players WHERE discord_id = ? LIMIT 1 FOR UPDATE",
        [discordId]
      );

      if (!playerRows.length) {
        await connection.rollback();
        return interaction.editReply("You must link your account first using `/link`.");
      }

      const player = playerRows[0];

      const [itemRows] = await connection.query(
        "SELECT * FROM shop_items WHERE LOWER(name) = LOWER(?) LIMIT 1",
        [itemName]
      );

      if (!itemRows.length) {
        await connection.rollback();
        return interaction.editReply(`Item **${itemName}** was not found in the shop.`);
      }

      const item = itemRows[0];
      const itemCost = Number(item.cost);
      const totalCost = itemCost * quantity;

      if (!Number.isFinite(itemCost) || itemCost < 0 || !Number.isFinite(totalCost)) {
        await connection.rollback();
        return interaction.editReply("That shop item has an invalid token cost.");
      }

      const playerRank = player.level || "Bronze";
      const requiredRank = item.required_level || "Bronze";

      if (rankValue(playerRank) < rankValue(requiredRank)) {
        await connection.rollback();
        return interaction.editReply(
          `**${item.name}** requires **${requiredRank}** rank.\n\n` +
          `Your current rank: **${playerRank}**`
        );
      }

      const isStructure = String(item.item_type || "").toLowerCase() === "structure";

      if (!isStructure) {
        const mapKey = await activeMap(connection);
        const [spawnRows] = await connection.query(
          "SELECT * FROM shop_spawns WHERE discord_id = ? AND map_key = ? LIMIT 1",
          [discordId, mapKey]
        );

        if (!spawnRows.length) {
          await connection.rollback();
          return interaction.editReply(
            `You do not have a shop spawn saved for **${mapKey}**.\nPlace a fireplace in-game or use \`/shopspawn\` on this map.`
          );
        }
      }

      const currentTokens = Number(player.tokens || 0);

      if (currentTokens < totalCost) {
        await connection.rollback();
        return interaction.editReply(
          `Not enough tokens.\n` +
          `Item cost: **${itemCost}**\n` +
          `Quantity: **${quantity}**\n` +
          `Total: **${totalCost}**\n` +
          `Your balance: **${currentTokens}**`
        );
      }

      await connection.query(
        "UPDATE players SET tokens = tokens - ? WHERE discord_id = ?",
        [totalCost, discordId]
      );

      let structurePurchase = null;
      if (isStructure) {
        structurePurchase = await baseStructures.buyStructure({
          connection,
          player,
          item,
          quantity,
        });

        if (!structurePurchase.ok) {
          await connection.rollback();
          return interaction.editReply(structurePurchase.message);
        }
      } else {
        await connection.query(
          `INSERT INTO pending_shop_items (discord_id, item_name, quantity)
           VALUES (?, ?, ?)`,
          [discordId, item.name, quantity]
        );
      }

      await connection.commit();

      const remainingTokens = currentTokens - totalCost;

      if (isStructure) {
        await baseStructures.sendPlacementStart(
          interaction.client,
          discordId,
          structurePurchase.template,
          structurePurchase.base
        );
        await db.query(
          "UPDATE base_structure_purchases SET placement_notice_sent_at=NOW() WHERE purchase_key=?",
          [structurePurchase.purchaseKey]
        );

        const embed = new EmbedBuilder()
          .setTitle("Structure Placement Started")
          .setColor("#b77b47")
          .setDescription("Your custom base structure is ready for fireworks marker placement.")
          .addFields(
            { name: "Structure", value: structurePurchase.template.display_name, inline: true },
            { name: "Base", value: structurePurchase.base.name || `${structurePurchase.base.owner_gamertag}'s Base`, inline: true },
            { name: "Objects", value: String(structurePurchase.objectCount), inline: true },
            { name: "Cost", value: `${totalCost} tokens`, inline: true },
            { name: "Remaining", value: `${remainingTokens} tokens`, inline: true }
          )
          .setFooter({
            text: String(structurePurchase.template.placement_type || "two_anchor") === "three_anchor"
              ? "Check your DMs. Place the BACK fireworks marker first."
              : "Check your DMs. Place the CENTRE fireworks marker first."
          })
          .setTimestamp();

        return interaction.editReply({ embeds: [embed] });
      }

      const embed = new EmbedBuilder()
        .setTitle("Purchase Queued")
        .setColor("#00ff99")
        .setDescription("Your item has been queued for the next shop injection.")
        .addFields(
          { name: "Item", value: item.name, inline: true },
          { name: "Quantity", value: String(quantity), inline: true },
          { name: "Cost", value: `${totalCost} tokens`, inline: true },
          { name: "Remaining", value: `${remainingTokens} tokens`, inline: true }
        )
        .setFooter({ text: "Items will be delivered to your saved shop spawn." })
        .setTimestamp();

      return interaction.editReply({ embeds: [embed] });
    } catch (err) {
      if (connection) {
        try {
          await connection.rollback();
        } catch (rollbackErr) {
          console.error("Buy rollback failed:", rollbackErr);
        }
      }

      console.error("Buy command failed:", err);
      return interaction.editReply("Purchase failed. Please try again in a moment.");
    } finally {
      if (connection) {
        connection.release();
      }
    }
  },
};
