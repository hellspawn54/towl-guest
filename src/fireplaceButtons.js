const {
  confirmDetectedSetup,
  cancelSetup,
} = require("./delivery/deliveryPointSetupService.js");

module.exports = async function handleFireplaceButton(interaction) {
  if (!interaction.customId.startsWith("delivery-point:")) return false;

  const action = interaction.customId.split(":")[1];
  const discordId = interaction.user.id;

  if (action === "cancel") {
    await cancelSetup(discordId);

    await interaction.update({
      content: "Delivery-point setup cancelled. No location was saved.",
      embeds: [],
      components: [],
    });

    return true;
  }

  if (action !== "confirm") return false;

  try {
    const result = await confirmDetectedSetup(discordId);

    if (!result.ok) {
      const messages = {
        missing: "No delivery-point setup was found. Start setup again with `/shopspawn begin`.",
        waiting: "No fireplace has been detected yet.",
        expired: "This setup expired. Start again with `/shopspawn begin`.",
        cancelled: "This setup has already been cancelled.",
        confirmed: "This delivery point has already been confirmed.",
      };

      await interaction.update({
        content:
          messages[result.reason] ||
          "This confirmation is no longer active. Start setup again with `/shopspawn begin`.",
        embeds: [],
        components: [],
      });

      return true;
    }

    await interaction.update({
      content:
        "✅ **Delivery Point Active**\n\nYour future Trader deliveries will arrive at this saved location after you queue a loadout and the server restarts.",
      embeds: [],
      components: [],
    });

    console.log(`[DELIVERY POINT] Confirmed for Discord user ${discordId}`);
    return true;
  } catch (error) {
    console.error("[DELIVERY POINT] Confirmation failed:", error);

    if (interaction.replied || interaction.deferred) {
      await interaction.followUp({
        content: "❌ The delivery point could not be saved. Please try again.",
        flags: 64,
      }).catch(() => {});
    } else {
      await interaction.reply({
        content: "❌ The delivery point could not be saved. Please try again.",
        flags: 64,
      }).catch(() => {});
    }

    return true;
  }
};
