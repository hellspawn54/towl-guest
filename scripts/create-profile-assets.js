const fs = require("fs");
const path = require("path");
const sharp = require("sharp");

const base = path.join(__dirname, "../src/assets/profile");
for (const d of ["backgrounds","frames","badges","icons","bars","logo"]) {
  fs.mkdirSync(path.join(base, d), { recursive: true });
}

async function save(file, svg) {
  await sharp(Buffer.from(svg)).png().toFile(path.join(base, file));
}

function icon(file, innerSvg) {
  return save(`icons/${file}.png`, `
<svg width="128" height="128" xmlns="http://www.w3.org/2000/svg">
<circle cx="64" cy="64" r="50" fill="#080808" stroke="#b87333" stroke-width="5"/>
${innerSvg}
</svg>`);
}

async function main() {
await save("backgrounds/bronze.png", `
<svg width="1600" height="2200" xmlns="http://www.w3.org/2000/svg">
<defs>
<linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
<stop offset="0%" stop-color="#020202"/>
<stop offset="48%" stop-color="#090909"/>
<stop offset="100%" stop-color="#2c1607"/>
</linearGradient>
<radialGradient id="sun" cx="78%" cy="16%" r="52%">
<stop offset="0%" stop-color="#d07a2e" stop-opacity="0.55"/>
<stop offset="45%" stop-color="#9a4c1d" stop-opacity="0.15"/>
<stop offset="100%" stop-color="#000" stop-opacity="0"/>
</radialGradient>
</defs>
<rect width="1600" height="2200" fill="url(#bg)"/>
<rect width="1600" height="2200" fill="url(#sun)"/>
<path d="M0 740 L170 630 L330 715 L520 600 L780 735 L970 575 L1210 705 L1410 590 L1600 710 L1600 2200 L0 2200Z" fill="#030303" opacity="0.85"/>
<path d="M1240 140 h105 v435 h-105z M1205 575 h180 v35 h-180z M1225 175 l68-100 l68 100z" fill="#050505" opacity="0.85"/>
</svg>`);

await save("frames/card.png", `
<svg width="1600" height="2200" xmlns="http://www.w3.org/2000/svg">
<rect x="30" y="30" width="1540" height="2140" rx="42" fill="none" stroke="#b87333" stroke-width="9"/>
<rect x="52" y="52" width="1496" height="2096" rx="30" fill="none" stroke="#343434" stroke-width="3"/>
</svg>`);

await save("frames/panel.png", `
<svg width="500" height="500" xmlns="http://www.w3.org/2000/svg">
<rect x="5" y="5" width="490" height="490" rx="16" fill="#050505" fill-opacity="0.9" stroke="#b87333" stroke-width="3"/>
<rect x="18" y="18" width="464" height="464" rx="9" fill="none" stroke="#333" stroke-width="2"/>
</svg>`);

await save("frames/portrait.png", `
<svg width="420" height="590" xmlns="http://www.w3.org/2000/svg">
<rect x="8" y="8" width="404" height="574" rx="20" fill="#050505" fill-opacity="0.94" stroke="#b87333" stroke-width="6"/>
<rect x="25" y="25" width="370" height="540" rx="12" fill="none" stroke="#444" stroke-width="3"/>
<circle cx="210" cy="210" r="154" fill="none" stroke="#b87333" stroke-width="9"/>
<rect x="65" y="430" width="290" height="92" rx="9" fill="#070707" stroke="#b87333" stroke-width="3"/>
</svg>`);

await save("badges/bronze.png", `
<svg width="320" height="320" xmlns="http://www.w3.org/2000/svg">
<polygon points="160,18 282,88 282,230 160,302 38,230 38,88" fill="#211007" stroke="#b87333" stroke-width="12"/>
<polygon points="160,62 220,218 160,180 100,218" fill="#c9823a"/>
<text x="160" y="265" text-anchor="middle" font-family="DejaVu Sans" font-size="34" font-weight="700" fill="#ddd">BRONZE</text>
</svg>`);

await icon("tokens", `<text x="64" y="82" text-anchor="middle" font-family="DejaVu Sans" font-size="58" font-weight="700" fill="#c9823a">$</text>`);
await icon("distance", `<path d="M64 23 C42 23 31 39 31 56 C31 82 64 105 64 105 C64 105 97 82 97 56 C97 39 86 23 64 23Z" fill="#c9823a"/><circle cx="64" cy="55" r="10" fill="#090909"/>`);
await icon("trophy", `<path d="M43 33 h42 v50 h-42z M35 38 h-13 c0 22 10 35 25 39 M93 38 h13 c0 22-10 35-25 39 M55 83 h18 v15 h-18 M45 98 h38 v10 h-38" fill="none" stroke="#c9823a" stroke-width="7" stroke-linecap="round"/>`);
await icon("kills", `<path d="M35 35 L93 93 M93 35 L35 93" stroke="#c9823a" stroke-width="9" stroke-linecap="round"/>`);
await icon("deaths", `<circle cx="64" cy="55" r="28" fill="none" stroke="#c9823a" stroke-width="7"/><circle cx="53" cy="51" r="5" fill="#c9823a"/><circle cx="75" cy="51" r="5" fill="#c9823a"/><path d="M52 73 h24" stroke="#c9823a" stroke-width="6"/>`);
await icon("days", `<path d="M42 30 h44 v68 h-44z M42 47 h44 M52 25 v15 M76 25 v15" fill="none" stroke="#c9823a" stroke-width="7" stroke-linecap="round"/>`);
await icon("bases", `<path d="M36 92 h56 v-38 l-28-22 l-28 22z M50 92 v-25 h28 v25" fill="none" stroke="#c9823a" stroke-width="7" stroke-linejoin="round"/>`);
await icon("fire", `<path d="M64 101 C38 88 38 63 58 43 C60 58 73 59 75 34 C99 60 94 90 64 101Z" fill="#c9823a"/>`);
await icon("wolf", `<path d="M31 79 L48 39 L64 58 L82 35 L97 82 L77 73 L64 94 L50 73Z" fill="#c9823a"/>`);
await icon("bear", `<circle cx="64" cy="67" r="31" fill="#c9823a"/><circle cx="39" cy="42" r="13" fill="#c9823a"/><circle cx="89" cy="42" r="13" fill="#c9823a"/><circle cx="53" cy="63" r="5" fill="#090909"/><circle cx="75" cy="63" r="5" fill="#090909"/>`);
await icon("story", `<path d="M35 35 h35 c10 0 18 8 18 18 v45 h-35 c-10 0-18-8-18-18z M70 35 v63" fill="none" stroke="#c9823a" stroke-width="7"/>`);
await icon("quest", `<circle cx="64" cy="64" r="35" fill="none" stroke="#c9823a" stroke-width="7"/><path d="M64 21 v22 M64 85 v22 M21 64 h22 M85 64 h22" stroke="#c9823a" stroke-width="7" stroke-linecap="round"/>`);
await icon("xp", `<text x="64" y="77" text-anchor="middle" font-family="DejaVu Sans" font-size="34" font-weight="700" fill="#55aaff">XP</text>`);

console.log("✅ Artwork pack upgraded");
}
main().catch(err => { console.error(err); process.exit(1); });
