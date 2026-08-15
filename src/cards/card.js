const path = require("path");
const sharp = require("sharp");

const ASSET = path.join(__dirname, "../assets/profile");
const WIDTH = 1600;
const HEIGHT = 2404;

function esc(v) {
    return String(v ?? "").replace(/[&<>"']/g, m => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&apos;"
    }[m]));
}

function fitSize(value, maxWidth, baseSize, minSize = 18) {
    const text = String(value ?? "");
    const estimated = text.length * baseSize * 0.6;
    return Math.max(minSize, Math.min(baseSize, Math.floor(baseSize * (maxWidth / Math.max(maxWidth, estimated)))));
}

function text(value, x, y, size, opts = {}) {
    const anchor = opts.anchor || "middle";
    const fill = opts.fill || "#f2f2f2";
    const weight = opts.weight ? ` font-weight="${opts.weight}"` : "";
    return `<text x="${x}" y="${y}" text-anchor="${anchor}" font-size="${size}" fill="${fill}" font-family="DejaVu Sans"${weight}>${esc(value)}</text>`;
}

async function fetchBuffer(url) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Avatar fetch failed ${res.status}`);
    return Buffer.from(await res.arrayBuffer());
}

async function circleAvatar(url, size = 308) {
    const img = await fetchBuffer(url);
    const mask = Buffer.from(`
<svg width="${size}" height="${size}" xmlns="http://www.w3.org/2000/svg">
  <circle cx="${size / 2}" cy="${size / 2}" r="${size / 2}" fill="white"/>
</svg>`);

    return sharp(img)
        .resize(size, size, { fit: "cover" })
        .composite([{ input: mask, blend: "dest-in" }])
        .png()
        .toBuffer();
}

function bar(x, y, w, h, pct, color = "#c47a32") {
    const fill = Math.max(0, Math.min(w, Math.round(w * pct)));
    return `
<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${h / 2}" fill="#101010" stroke="#333"/>
<rect x="${x}" y="${y}" width="${fill}" height="${h}" rx="${h / 2}" fill="${color}"/>`;
}

function field(value, x, y, maxWidth, baseSize = 42, color = "#f2f2f2") {
    return text(value, x, y, fitSize(value, maxWidth, baseSize), { fill: color, weight: "700" });
}

function stat(x, value) {
    return field(value, x, 1315, 110, 34);
}

function line(y, value) {
    return text(value, 401, y, fitSize(value, 130, 24, 16), { anchor: "middle", fill: "#ddd" });
}

function textLayer(p, ach, total) {
    const km = (Number(p.distance_travelled || 0) / 1000).toFixed(1);
    const xp = Number(p.xp || 0);
    const xpPct = Math.min(1, xp / 500);
    const tag = p.xbox_gamertag || "SURVIVOR";
    const level = `${p.level || "Bronze"} Survivor`.toUpperCase();

    return Buffer.from(`
<svg width="${WIDTH}" height="${HEIGHT}" xmlns="http://www.w3.org/2000/svg">

${text(tag, 800, 370, fitSize(tag, 560, 54, 28), { fill: "#f2f2f2", weight: "700" })}
${text(level, 800, 425, fitSize(level, 520, 34, 22), { fill: "#c47a32", weight: "700" })}

${bar(510, 478, 500, 26, xpPct)}
${text(`${xp} / 500 XP`, 1070, 501, 24, { anchor: "start", fill: "#ddd" })}

${bar(510, 611, 500, 26, xpPct)}
${text(`${xp} / 500 XP`, 1070, 634, 24, { anchor: "start", fill: "#ddd" })}

${field(p.tokens || 0, 325, 970, 210, 44)}
${field(km, 795, 970, 210, 44)}
${field(ach, 1280, 970, 80, 42)}
${field(total, 1448, 970, 80, 42)}

${stat(134, p.kills || 0)}
${stat(321, p.deaths || 0)}
${stat(514, p.days_survived || 0)}
${stat(712, p.structures_built || 0)}
${stat(923, p.fireplaces || 0)}
${stat(1161, p.wolves_killed || 0)}
${stat(1415, p.bears_killed || 0)}

${line(1482, "2D 4H 15M")}
${line(1529, "1D 2H 34M")}
${line(1576, p.kills || 0)}
${line(1623, p.deaths || 0)}
${line(1670, p.zombies || 0)}
${line(1717, p.wolves_killed || 0)}
${line(1764, p.bears_killed || 0)}
${line(1811, p.headshots || 0)}
${line(1858, p.bandages_used || 0)}
${line(1905, p.blood_bags_used || 0)}
${line(1952, p.food_eaten || 0)}
${line(1999, p.water_drunk || 0)}
${line(2046, p.money_found || 0)}
${line(2093, p.items_looted || 0)}

${text("CHAPTER ONE", 800, 1508, 34, { fill: "#f2f2f2", weight: "700" })}
${text("The Fresh Spawn", 800, 1564, 29, { fill: "#c47a32" })}
${text("You woke on the shores of Livonia...", 800, 1972, 22, { fill: "#ddd" })}
${text("Cold, alone and with nothing.", 800, 2021, 22, { fill: "#ddd" })}
${text("The road ahead is long,", 800, 2070, 22, { fill: "#ddd" })}
${text("but every survivor has to start somewhere.", 800, 2119, 22, { fill: "#ddd" })}

${text("Long Road Home", 1282, 1514, 28, { fill: "#f2f2f2" })}
${bar(1130, 1607, 360, 24, 0.6)}
${text("6 / 10 km", 1280, 1683, 24, { fill: "#ddd" })}

${text("Find a working vehicle", 1282, 1763, 23, { fill: "#ddd" })}
${text("and reach the safe house", 1282, 1810, 23, { fill: "#ddd" })}
${text("in the northern sector.", 1282, 1857, 23, { fill: "#ddd" })}

${text("250 XP", 1165, 2070, 24, { fill: "#f2f2f2" })}
${text("100 TOKENS", 1398, 2070, 24, { fill: "#f2f2f2" })}

${field("100%", 243, 2293, 100, 28, "#39b54a")}
${field("82%", 535, 2293, 100, 28, "#48a8ff")}
${field("71%", 823, 2293, 100, 28, "#e2a33a")}
${field("36.7°C", 1127, 2293, 120, 28, "#ddd")}
${field("STABLE", 1460, 2293, 150, 28, "#39b54a")}

</svg>`);
}

async function buildCard(player, achievementCount, totalAchievements, avatarUrl) {
    const template = path.join(ASSET, "backgrounds/bronze-template.png");
    const avatar = await circleAvatar(avatarUrl, 308);

    return sharp(template)
        .resize(WIDTH, HEIGHT, { fit: "fill" })
        .composite([
            { input: avatar, left: 102, top: 319 },
            { input: textLayer(player, achievementCount, totalAchievements), left: 0, top: 0 }
        ])
        .png()
        .toBuffer();
}

module.exports = { buildCard };
