const { SlashCommandBuilder, PermissionFlagsBits } = require("discord.js");
const feeds = require("../discord/feedService.js");
module.exports = {
  data:new SlashCommandBuilder().setName("towl").setDescription("Configure T.O.W.L")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addSubcommand(command=>command.setName("tone").setDescription("Set Discord feed tone")
      .addStringOption(option=>option.setName("level").setDescription("Tone level").setRequired(true)
        .addChoices({name:"Clean",value:"clean"},{name:"Mature",value:"mature"},{name:"Unhinged",value:"unhinged"}))),
  async execute(interaction){const level=interaction.options.getString("level",true);await feeds.setSetting(interaction.guild.id,"tone",level);return interaction.reply({content:`✅ T.O.W.L feed tone set to **${level.toUpperCase()}**.`,flags:64});}
};
