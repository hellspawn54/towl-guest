const { SlashCommandBuilder, EmbedBuilder } = require("discord.js");

const PANEL_URL = process.env.APP_BASE_URL || "https://panel.towldayz.com";
const LINK_CHANNEL_ID = process.env.LINK_COMMAND_CHANNEL_ID || "1528125583232471192";
const COMMANDS_CHANNEL_ID = process.env.TOWL_COMMANDS_CHANNEL_ID || "1528125233557405697";

module.exports = {
  data: new SlashCommandBuilder()
    .setName("help")
    .setDescription("Show the clean T.O.W.L player command menu"),

  async execute(interaction) {
    const embed = new EmbedBuilder()
      .setTitle("T.O.W.L Player Help")
      .setColor("#d4a74f")
      .setDescription(
        [
          "Most T.O.W.L tools live in the panel so Discord stays clean.",
          "",
          `Panel: ${PANEL_URL}`,
        ].join("\n")
      )
      .addFields(
        {
          name: "Discord Commands",
          value: [
            `</link:0> - link Discord to Xbox gamertag in <#${LINK_CHANNEL_ID}>`,
            `</guard:0> - bases, allow list, bounties, remove and rename in <#${COMMANDS_CHANNEL_ID}>`,
            `</shopspawn:0> - set or check your delivery point in <#${COMMANDS_CHANNEL_ID}>`,
            `</tokens:0> - check your token balance in <#${COMMANDS_CHANNEL_ID}>`,
            `</report:0> - open the panel feedback page in <#${COMMANDS_CHANNEL_ID}>`,
          ].join("\n"),
        },
        {
          name: "Use The Panel For",
          value: "Maps, shop, delivery history, quests, missions, events, factions, rules, stats and feedback.",
        }
      );

    return interaction.reply({ embeds: [embed], flags: 64 });
  },
};
