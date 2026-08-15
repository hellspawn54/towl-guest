#!/usr/bin/env node
require("dotenv").config({ path: "/root/towl-guest/.env" });

const baseStructures = require("../src/baseStructures/baseStructureService.js");

function arg(name, fallback = null) {
  const prefix = `--${name}=`;
  const found = process.argv.find(value => value.startsWith(prefix));
  return found ? found.slice(prefix.length) : fallback;
}

async function main() {
  const templateKey = arg("key");
  const displayName = arg("name");
  const templateFile = arg("file");
  const requiredLevel = arg("rank", "Bronze");
  const price = Number(arg("price", "0"));
  const description = arg("description", "Custom T.O.W.L base structure");

  if (!templateKey || !displayName || !templateFile) {
    throw new Error(
      "Usage: node scripts/import-structure-template.js --key=test-pad --name=\"Test Pad\" --file=structure-templates/test-pad.json --rank=Bronze --price=10"
    );
  }

  const result = await baseStructures.importTemplate({
    templateKey,
    displayName,
    description,
    requiredLevel,
    price,
    templateFile,
    shopItem: true,
  });

  console.log(JSON.stringify(result, null, 2));
  process.exit(0);
}

main().catch(error => {
  console.error(error && (error.stack || error.message) || error);
  process.exit(1);
});
