const fs = require("fs");
const path = require("path");
const sharp = require("sharp");

const base = path.join(__dirname, "../src/assets/profile");

const dirs = [
    "backgrounds",
    "frames",
    "badges",
    "icons",
    "bars",
    "logo"
];

for (const d of dirs) {
    fs.mkdirSync(path.join(base, d), { recursive: true });
}

async function saveSvg(file, svg) {
    await sharp(Buffer.from(svg)).png().toFile(file);
}

async function main() {
    await saveSvg(path.join(base, "backgrounds/bronze.png"), `
<svg width="1600" height="900" xmlns="http://www.w3.org/2000/svg">
<defs>
<linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
<stop offset="0%" stop-color="#050505"/>
<stop offset="55%" stop-color="#15110d"/>
<stop offset="100%" stop-color="#2a1608"/>
</linearGradient>
<radialGradient id="sun" cx="80%" cy="20%" r="50%">
<stop offset="0%" stop-color="#b87333" stop-opacity="0.55"/>
<stop offset="45%" stop-color="#b87333" stop-opacity="0.12"/>
<stop offset="100%" stop-color="#000" stop-opacity="0"/>
</radialGradient>
</defs>
<rect width="1600" height="900" fill="url(#bg)"/>
<rect width="1600" height="900" fill="url(#sun)"/>
<path d="M0 760 L180 650 L340 720 L520 610 L720 700 L900 580 L1100 700 L1300 610 L1600 760 L1600 900 L0 900 Z" fill="#070707" opacity="0.85"/>
<path d="M1100 230 h80 v360 h-80z M1060 590 h160 v30 h-160z M1080 260 l60-80 l60 80z" fill="#0b0b0b" opacity="0.75"/>
<text x="800" y="830" text-anchor="middle" font-family="DejaVu Sans" font-size="34" fill="#ffffff" opacity="0.035">T.O.W.L</text>
</svg>`);

    await saveSvg(path.join(base, "frames/main-frame.png"), `
<svg width="1600" height="900" xmlns="http://www.w3.org/2000/svg">
<rect x="35" y="35" width="1530" height="830" rx="38" fill="none" stroke="#b87333" stroke-width="8"/>
<rect x="70" y="70" width="1460" height="760" rx="28" fill="none" stroke="#2c2c2c" stroke-width="3"/>
<line x1="130" y1="220" x2="1470" y2="220" stroke="#b87333" stroke-width="3" opacity="0.8"/>
</svg>`);

    await saveSvg(path.join(base, "frames/panel.png"), `
<svg width="500" height="170" xmlns="http://www.w3.org/2000/svg">
<rect x="5" y="5" width="490" height="160" rx="20" fill="#080808" fill-opacity="0.82" stroke="#333" stroke-width="3"/>
<rect x="12" y="12" width="476" height="146" rx="16" fill="none" stroke="#b87333" stroke-opacity="0.25" stroke-width="2"/>
</svg>`);

    await saveSvg(path.join(base, "frames/portrait.png"), `
<svg width="360" height="360" xmlns="http://www.w3.org/2000/svg">
<rect x="10" y="10" width="340" height="340" rx="36" fill="#050505" fill-opacity="0.86" stroke="#b87333" stroke-width="6"/>
<circle cx="180" cy="170" r="105" fill="#111" stroke="#b87333" stroke-width="5"/>
</svg>`);

    await saveSvg(path.join(base, "logo/towl-logo.png"), `
<svg width="420" height="160" xmlns="http://www.w3.org/2000/svg">
<text x="210" y="95" text-anchor="middle" font-family="DejaVu Sans" font-size="86" font-weight="700" fill="#b87333">T.O.W.L</text>
<text x="210" y="135" text-anchor="middle" font-family="DejaVu Sans" font-size="24" letter-spacing="7" fill="#ddd">SURVIVOR PROFILE</text>
</svg>`);

    await saveSvg(path.join(base, "badges/bronze.png"), `
<svg width="190" height="190" xmlns="http://www.w3.org/2000/svg">
<polygon points="95,10 170,50 170,140 95,180 20,140 20,50" fill="#241307" stroke="#b87333" stroke-width="8"/>
<polygon points="95,42 130,120 95,102 60,120" fill="#b87333"/>
<text x="95" y="157" text-anchor="middle" font-family="DejaVu Sans" font-size="22" fill="#ddd">BRONZE</text>
</svg>`);

    await saveSvg(path.join(base, "bars/xp-empty.png"), `
<svg width="620" height="34" xmlns="http://www.w3.org/2000/svg">
<rect x="1" y="1" width="618" height="32" rx="16" fill="#161616" stroke="#333" stroke-width="2"/>
</svg>`);

    await saveSvg(path.join(base, "bars/xp-fill-bronze.png"), `
<svg width="620" height="34" xmlns="http://www.w3.org/2000/svg">
<rect x="0" y="0" width="620" height="34" rx="17" fill="#b87333"/>
<path d="M0 34 L120 0 H170 L50 34Z M250 34 L370 0 H420 L300 34Z M500 34 L620 0 V34Z" fill="#d08a48" opacity="0.35"/>
</svg>`);

    console.log("✅ Profile assets created in src/assets/profile");
}

main().catch(err => {
    console.error(err);
    process.exit(1);
});