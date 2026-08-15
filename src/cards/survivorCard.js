const path = require("path");
const sharp = require("sharp");

const ASSET = path.join(__dirname, "../assets/profile");

function esc(v) {
    return String(v ?? "").replace(/[&<>"']/g, m => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&apos;"
    }[m]));
}

const LEVEL_XP = {
    Bronze: 0,
    Silver: 500,
    Gold: 1500,
    Platinum: 3500,
    Diamond: 7000,
    Legendary: 7000
};

const NEXT_LEVEL = {
    Bronze: "Silver",
    Silver: "Gold",
    Gold: "Platinum",
    Platinum: "Diamond",
    Diamond: null,
    Legendary: null
};
async function fetchImageBuffer(url) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Failed to fetch avatar: ${res.status}`);
    return Buffer.from(await res.arrayBuffer());
}
function xpProgress(player) {
    const level = player.level || "Bronze";
    const xp = Number(player.xp || 0);
    const next = NEXT_LEVEL[level];

    if (!next) return { percent: 1, label: `${xp} XP` };

    const floor = LEVEL_XP[level] || 0;
    const ceiling = LEVEL_XP[next] || floor + 1;
    const percent = Math.max(0, Math.min(1, (xp - floor) / (ceiling - floor)));

    return {
        percent,
        label: `${xp} / ${ceiling} XP`
    };
}

function titleFor(player) {
    if ((player.level || "").toLowerCase() === "legendary") return "LEGENDARY SURVIVOR";
    if ((player.level || "").toLowerCase() === "diamond") return "LEGEND OF T.O.W.L";
    if ((player.kills || 0) >= 50) return "WARLORD";
    if ((player.structures_built || 0) >= 100) return "MASTER BUILDER";
    if ((player.wolves_killed || 0) >= 25) return "WOLF HUNTER";
    if ((player.distance_travelled || 0) >= 100000) return "THE EXPLORER";
    if ((player.fireplaces || 0) >= 25) return "CAMP KEEPER";
    return "SURVIVOR";
}

function textSvg(player, achievementCount, totalAchievements) {
    const xp = xpProgress(player);
    const distanceKm = (Number(player.distance_travelled || 0) / 1000).toFixed(1);
    const fillWidth = Math.round(620 * xp.percent);

    return Buffer.from(`
<svg width="1600" height="900" xmlns="http://www.w3.org/2000/svg">
  <text x="545" y="320" font-size="66" fill="#ffffff" font-family="DejaVu Sans" font-weight="700">${esc(player.xbox_gamertag)}</text>
  <text x="545" y="375" font-size="38" fill="#b87333" font-family="DejaVu Sans" font-weight="700">${esc(player.level || "Bronze").toUpperCase()} SURVIVOR</text>
  <text x="545" y="420" font-size="28" fill="#d0d0d0" font-family="DejaVu Sans">${esc(titleFor(player))}</text>

  <text x="545" y="488" font-size="24" fill="#aaa" font-family="DejaVu Sans">RANK PROGRESS</text>
  <rect x="545" y="510" width="620" height="34" rx="17" fill="#161616" stroke="#333" stroke-width="2"/>
  <rect x="545" y="510" width="${fillWidth}" height="34" rx="17" fill="#b87333"/>
  <text x="1190" y="536" font-size="24" fill="#ddd" font-family="DejaVu Sans">${xp.label}</text>

  <text x="695" y="625" text-anchor="middle" font-size="22" fill="#aaa" font-family="DejaVu Sans">TOKENS</text>
  <text x="695" y="675" text-anchor="middle" font-size="44" fill="#fff" font-family="DejaVu Sans" font-weight="700">${player.tokens || 0}</text>

  <text x="1018" y="625" text-anchor="middle" font-size="22" fill="#aaa" font-family="DejaVu Sans">DISTANCE</text>
  <text x="1018" y="675" text-anchor="middle" font-size="44" fill="#fff" font-family="DejaVu Sans" font-weight="700">${distanceKm} km</text>

  <text x="1340" y="625" text-anchor="middle" font-size="22" fill="#aaa" font-family="DejaVu Sans">ACHIEVEMENTS</text>
  <text x="1340" y="675" text-anchor="middle" font-size="44" fill="#fff" font-family="DejaVu Sans" font-weight="700">${achievementCount}/${totalAchievements}</text>

  <text x="135" y="745" font-size="28" fill="#b87333" font-family="DejaVu Sans" font-weight="700">LIFETIME RECORD</text>

  <text x="420" y="745" font-size="25" fill="#e8e8e8" font-family="DejaVu Sans">KILLS ${player.kills || 0}</text>
  <text x="560" y="745" font-size="25" fill="#e8e8e8" font-family="DejaVu Sans">DEATHS ${player.deaths || 0}</text>
  <text x="725" y="745" font-size="25" fill="#e8e8e8" font-family="DejaVu Sans">BUILT ${player.structures_built || 0}</text>
  <text x="875" y="745" font-size="25" fill="#e8e8e8" font-family="DejaVu Sans">FIRES ${player.fireplaces || 0}</text>
  <text x="1025" y="745" font-size="25" fill="#e8e8e8" font-family="DejaVu Sans">WOLVES ${player.wolves_killed || 0}</text>
  <text x="1195" y="745" font-size="25" fill="#e8e8e8" font-family="DejaVu Sans">BEARS ${player.bears_killed || 0}</text>

  

  <text x="800" y="835" text-anchor="middle" font-size="28" fill="#b87333" font-family="DejaVu Sans" font-style="italic">Your story continues...</text>
</svg>`);
}

async function resizeAsset(file, width, height) {
    return sharp(file).resize(width, height).png().toBuffer();
}
async function circleAvatar(url, size = 230) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Avatar fetch failed: ${res.status}`);

    const avatar = Buffer.from(await res.arrayBuffer());

    const mask = Buffer.from(`
<svg width="${size}" height="${size}" xmlns="http://www.w3.org/2000/svg">
  <circle cx="${size / 2}" cy="${size / 2}" r="${size / 2}" fill="white"/>
</svg>`);

    return sharp(avatar)
        .resize(size, size)
        .composite([{ input: mask, blend: "dest-in" }])
        .png()
        .toBuffer();
}

async function createSurvivorCard(player, achievementCount, totalAchievements, avatarUrl) {
    const background = path.join(ASSET, "backgrounds/bronze.png");

    const composites = [
        { input: await circleAvatar(avatarUrl, 230), left: 195, top: 315 },
        { input: path.join(ASSET, "frames/main-frame.png"), left: 0, top: 0 },
        { input: await resizeAsset(path.join(ASSET, "logo/towl-logo.png"), 420, 160), left: 590, top: 72 },
        { input: path.join(ASSET, "frames/portrait.png"), left: 130, top: 280 },
        { input: await resizeAsset(path.join(ASSET, "badges/bronze.png"), 150, 150), left: 1320, top: 275 },
        { input: await resizeAsset(path.join(ASSET, "frames/panel.png"), 285, 115), left: 550, top: 590 },
        { input: await resizeAsset(path.join(ASSET, "frames/panel.png"), 285, 115), left: 875, top: 590 },
        { input: await resizeAsset(path.join(ASSET, "frames/panel.png"), 285, 115), left: 1200, top: 590 },
        { input: textSvg(player, achievementCount, totalAchievements), left: 0, top: 0 }
    ];

    return sharp(background)
        .composite(composites)
        .png()
        .toBuffer();
}

module.exports = { createSurvivorCard };
