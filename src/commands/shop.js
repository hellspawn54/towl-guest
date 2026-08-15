const { SlashCommandBuilder, EmbedBuilder } = require("discord.js");
const db = require("../database.js");

const rankOrder = {
    Bronze: 1,
    Silver: 2,
    Gold: 3,
    Platinum: 4,
    Diamond: 5,
    Legendary: 5
};

const categoryInfo = {
    Weapons: "WEAPONS",
    Building: "BUILDING",
    Equipment: "EQUIPMENT",
    Medical: "MEDICAL",
    Vehicles: "VEHICLES",
    Event: "EVENT"
};

function getCategory(item) {
    if (String(item.item_type || "").toLowerCase() === "structure") return "Building";

    const text = `${item.name} ${item.description || ""}`.toLowerCase();

    if (text.includes("tent") || text.includes("base") || text.includes("box")) return "Building";
    if (text.includes("nvg") || text.includes("backpack") || text.includes("armor")) return "Equipment";
    if (text.includes("med") || text.includes("blood") || text.includes("pain")) return "Medical";
    if (text.includes("car") || text.includes("truck") || text.includes("vehicle")) return "Vehicles";
    if (text.includes("event") || text.includes("special")) return "Event";

    return "Weapons";
}

module.exports = {
    data: new SlashCommandBuilder()
        .setName("shop")
        .setDescription("View the T.O.W.L survivor shop."),

    async execute(interaction) {
        await interaction.deferReply({ flags: 64 });

        const [players] = await db.query(
            "SELECT tokens, level FROM players WHERE discord_id = ?",
            [interaction.user.id]
        );

        const balance = players.length ? Number(players[0].tokens || 0) : 0;
        const playerRank = players.length ? players[0].level || "Bronze" : "Unlinked";

        const [items] = await db.query(
            "SELECT * FROM shop_items ORDER BY required_level ASC, cost ASC, name ASC"
        );

        if (!items.length) {
            return interaction.editReply("No shop items found.");
        }

        const grouped = {};

        for (const item of items) {
            const category = getCategory(item);
            if (!grouped[category]) grouped[category] = [];
            grouped[category].push(item);
        }

        const embed = new EmbedBuilder()
            .setTitle("T.O.W.L Survivor Shop")
            .setColor("#c99a3d")
            .setDescription(
                `Your Rank: **${playerRank}**\n` +
                `Your Tokens: **${balance}**\n\n` +
                "Use `/buy item:<name> quantity:<amount>` to purchase.\n" +
                "Items are delivered to your saved shop spawn."
            )
            .setFooter({ text: "Can buy | Rank locked | Need more tokens" })
            .setTimestamp();

        for (const [category, categoryItems] of Object.entries(grouped)) {
            const label = categoryInfo[category] || "ITEMS";

            const lines = categoryItems.map((item) => {
                const required = item.required_level || "Bronze";
                const locked = (rankOrder[playerRank] || 0) < (rankOrder[required] || 0);
                const tooPoor = balance < Number(item.cost || 0);

                let status = "Can buy";
                if (locked) status = `Locked until ${required}`;
                else if (tooPoor) status = "Need more tokens";

                return `**${item.name}** - ${item.cost} tokens\nRequires: **${required}** - ${status}`;
            });

            embed.addFields({
                name: label,
                value: lines.join("\n\n").slice(0, 1024),
                inline: false
            });
        }

        return interaction.editReply({ embeds: [embed] });
    }
};
