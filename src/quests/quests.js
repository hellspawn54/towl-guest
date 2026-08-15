const QUESTS = [

    // ---------------------------
    // ANIMAL KILL QUESTS
    // ---------------------------
    {
        code: "kill10wolves",
        name: "Wolf Hunter",
        description: "Kill 10 wolves.",
        target: 10,
        reward_tokens: 20
    },
    {
        code: "kill5bears",
        name: "Bear Slayer",
        description: "Kill 5 bears.",
        target: 5,
        reward_tokens: 40
    },

    // ---------------------------
    // PLAYER KILL QUESTS
    // ---------------------------
    {
        code: "kill10players",
        name: "PvP Beginner",
        description: "Kill 10 players.",
        target: 10,
        reward_tokens: 30
    },
    {
        code: "kill50players",
        name: "PvP Veteran",
        description: "Kill 50 players.",
        target: 50,
        reward_tokens: 100
    },

    // ---------------------------
    // TRAVEL QUESTS
    // ---------------------------
    {
        code: "travel10000m",
        name: "Traveler",
        description: "Travel 10,000 meters.",
        target: 10000,
        reward_tokens: 15
    },
    {
        code: "travel50000m",
        name: "Explorer",
        description: "Travel 50,000 meters.",
        target: 50000,
        reward_tokens: 50
    },

    // ---------------------------
    // BUILDING QUESTS
    // ---------------------------
    {
        code: "build25structures",
        name: "Builder",
        description: "Build 25 structures.",
        target: 25,
        reward_tokens: 20
    },
    {
        code: "build100structures",
        name: "Architect",
        description: "Build 100 structures.",
        target: 100,
        reward_tokens: 75
    },

    // ---------------------------
    // FIREPLACE QUESTS
    // ---------------------------
    {
        code: "place10fireplaces",
        name: "Campfire Starter",
        description: "Place 10 fireplaces.",
        target: 10,
        reward_tokens: 10
    },

    // ---------------------------
    // HIT QUESTS (OPTIONAL)
    // ---------------------------
    {
        code: "deal500damage",
        name: "Combat Training",
        description: "Deal 500 total damage to players.",
        target: 500,
        reward_tokens: 15
    }
];

module.exports = { QUESTS };
