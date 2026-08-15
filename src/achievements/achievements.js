module.exports = [

    // --------------------
    // PLAYER KILLS
    // --------------------

    {
        code: "firstblood",
        name: "First Blood",
        stat: "kills",
        target: 1,
        xp: 50,
        tokens: 25
    },

    {
        code: "hunter",
        name: "Hunter",
        stat: "kills",
        target: 10,
        xp: 100,
        tokens: 50
    },

    {
        code: "executioner",
        name: "Executioner",
        stat: "kills",
        target: 50,
        xp: 250,
        tokens: 150
    },

    {
        code: "legend",
        name: "Legend",
        stat: "kills",
        target: 250,
        xp: 1000,
        tokens: 500
    },

    // --------------------
    // BUILDING
    // --------------------

    {
        code: "builder",
        name: "Builder",
        stat: "structures_built",
        target: 25,
        xp: 100,
        tokens: 50
    },

    {
        code: "architect",
        name: "Architect",
        stat: "structures_built",
        target: 100,
        xp: 300,
        tokens: 150
    },

    // --------------------
    // FIREPLACES
    // --------------------

    {
        code: "campfire",
        name: "Campfire",
        stat: "fireplaces",
        target: 10,
        xp: 75,
        tokens: 25
    },

    {
        code: "survivalist",
        name: "Survivalist",
        stat: "fireplaces",
        target: 100,
        xp: 500,
        tokens: 250
    },

    // --------------------
    // TRAVEL
    // --------------------

    {
        code: "explorer",
        name: "Explorer",
        stat: "distance_travelled",
        target: 10000,
        xp: 150,
        tokens: 75
    },

    {
        code: "longhaul",
        name: "Long Haul",
        stat: "distance_travelled",
        target: 100000,
        xp: 500,
        tokens: 250
    },

    {
        code: "marathon",
        name: "Marathon",
        stat: "distance_travelled",
        target: 500000,
        xp: 1500,
        tokens: 750
    },

    // --------------------
    // ANIMALS
    // --------------------

    {
        code: "wolfhunter",
        name: "Wolf Hunter",
        stat: "wolves_killed",
        target: 25,
        xp: 250,
        tokens: 100
    },

    {
        code: "bearhunter",
        name: "Bear Hunter",
        stat: "bears_killed",
        target: 10,
        xp: 500,
        tokens: 250
    }

];
