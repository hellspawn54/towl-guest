require("dotenv").config({ path: "/root/towl-guest/.env" });
const fs = require("fs");
const path = require("path");
const {
  validateTemplate,
  transformTemplate,
  localTemplatePath,
} = require("/root/towl-guest/src/baseStructures/structureEngine.js");

function objectList(json) {
  if (Array.isArray(json)) return json;
  if (Array.isArray(json.Objects)) return json.Objects;
  if (Array.isArray(json.objects)) return json.objects;
  if (Array.isArray(json.items)) return json.items;
  return [];
}

function main() {
  const templateFile = process.argv[2] || "structure-templates/test-shed.json";
  const full = localTemplatePath(templateFile);
  const json = JSON.parse(fs.readFileSync(full, "utf8"));
  const objects = objectList(json);
  const validation = validateTemplate(full);
  const transformed = transformTemplate(full, {
    centre: validation.markers.centre,
    front: validation.markers.front,
    right: validation.markers.right,
  });

  console.log(JSON.stringify({
    cwd: process.cwd(),
    templateFile,
    fullPath: path.resolve(full),
    topLevel: Array.isArray(json) ? "array" : "object",
    topLevelKeys: Array.isArray(json) ? [] : Object.keys(json),
    rawObjectCount: objects.length,
    deployedObjectCount: transformed.length,
    validation,
    markerObjects: objects
      .filter((object) => ["GiftBox_Small_1", "GiftBox_Small_2", "GiftBox_Small_3"].includes(object.name))
      .map((object) => ({ name: object.name, pos: object.pos, ypr: object.ypr })),
    firstRealObjects: transformed.slice(0, 8).map((object) => ({
      name: object.name,
      pos: object.pos,
      ypr: object.ypr,
      scale: object.scale,
      enableCEPersistency: object.enableCEPersistency,
    })),
  }, null, 2));
}

try {
  main();
} catch (error) {
  console.error(error?.stack || error?.message || error);
  process.exit(1);
}
