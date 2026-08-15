const {
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
} = require("discord.js");

const {
  detectFireplaceForGamertag,
} = require("./delivery/deliveryPointSetupService.js");
const baseStructures = require("./baseStructures/baseStructureService.js");

module.exports = async function handleFireplaceDM(gamertag, x, y, z, client) {
  try {
    const structureDetection = await baseStructures.detectFireplaceForGamertag(
      gamertag,
      x,
      y,
      z,
      client
    );

    if (structureDetection.matched) {
      console.log(`[BASE STRUCTURE] Fireplace marker captured for ${gamertag}: ${structureDetection.stage}`);
      return true;
    }

    const detection = await detectFireplaceForGamertag(gamertag, x, y, z);

    if (!detection.matched) {
      // Normal cooking/building fireplaces are intentionally ignored.
      if (!["not_waiting", "confirmed", "cancelled", "expired", "detected"].includes(detection.reason)) {
        console.log(`[DELIVERY POINT] Fireplace ignored for ${gamertag}: ${detection.reason}`);
      }
      return false;
    }

    const user = await client.users.fetch(detection.discordId).catch(() => null);

    if (!user) {
      console.log(
        `[DELIVERY POINT] Could not DM ${gamertag} (${detection.discordId}). Setup remains detected.`
      );
      return false;
    }

    const embed = new EmbedBuilder()
      .setTitle("🦉 T.O.W.L — Delivery Point Detected")
      .setColor("#B77B47")
      .setDescription(
        [
          "We detected the fireplace you placed during delivery-point setup.",
          "",
          "Would you like to use this location for future Trader deliveries?",
          "",
          "**Future deliveries will arrive here after you queue a loadout and the server restarts.**",
        ].join("\n")
      )
      .addFields(
        { name: "Xbox Gamertag", value: gamertag, inline: false },
        { name: "Status", value: "Awaiting confirmation", inline: true },
        { name: "Privacy", value: "Coordinates hidden", inline: true }
      )
      .setFooter({
        text: "Confirm only if this is the safe location you selected.",
      });

    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId("delivery-point:confirm")
        .setLabel("Confirm Delivery Point")
        .setStyle(ButtonStyle.Success),
      new ButtonBuilder()
        .setCustomId("delivery-point:cancel")
        .setLabel("Cancel")
        .setStyle(ButtonStyle.Secondary)
    );

    await user.send({ embeds: [embed], components: [row] });

    console.log(
      `[DELIVERY POINT] One confirmation DM sent to ${gamertag} (${detection.discordId})`
    );

    return true;
  } catch (error) {
    console.error("[DELIVERY POINT] Fireplace detection failed:", error);
    return false;
  }
};
