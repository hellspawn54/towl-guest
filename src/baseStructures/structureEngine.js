const fs = require("fs");
const path = require("path");

const MARKERS = {
  back: "GiftBox_Small_1",
  centre: "GiftBox_Small_2",
  front: "GiftBox_Small_3",
};
const PLACEMENT_TYPES = new Set(["two_anchor", "three_anchor"]);

function normalisePlacementType(value) {
  return PLACEMENT_TYPES.has(value) ? value : "two_anchor";
}

function requiredMarkerKeys(placementType = "two_anchor") {
  return normalisePlacementType(placementType) === "three_anchor"
    ? ["back", "centre", "front"]
    : ["centre", "front"];
}

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

function objectClass(object) {
  return object.name || object.type || object.classname || object.class || object.object || "";
}

function objectPosition(object) {
  const raw = object.pos || object.position || object.Position || object.coords;
  if (Array.isArray(raw) && raw.length >= 3) {
    return { x: Number(raw[0]), z: Number(raw[1]), y: Number(raw[2]) };
  }

  if (raw && typeof raw === "object") {
    return {
      x: Number(raw.x ?? raw.X),
      y: Number(raw.y ?? raw.Y),
      z: Number(raw.z ?? raw.Z),
    };
  }

  return {
    x: Number(object.x ?? object.X),
    y: Number(object.y ?? object.Y),
    z: Number(object.z ?? object.Z),
  };
}

function setObjectPosition(object, position) {
  const rounded = [
    Number(position.x.toFixed(4)),
    Number(position.z.toFixed(4)),
    Number(position.y.toFixed(4)),
  ];

  if (Array.isArray(object.pos)) object.pos = rounded;
  else if (Array.isArray(object.position)) object.position = rounded;
  else if (Array.isArray(object.Position)) object.Position = rounded;
  else {
    object.pos = rounded;
    delete object.x;
    delete object.y;
    delete object.z;
  }
}

function objectYaw(object) {
  const raw = object.ypr || object.rotation || object.Orientation || object.dir;
  if (Array.isArray(raw) && raw.length) return Number(raw[0]) || 0;
  if (raw && typeof raw === "object") return Number(raw.yaw ?? raw.Yaw ?? raw.y ?? 0) || 0;
  return Number(object.yaw ?? object.Yaw ?? 0) || 0;
}

function setObjectYaw(object, yaw) {
  const normalised = ((yaw % 360) + 360) % 360;
  if (Array.isArray(object.ypr)) object.ypr[0] = Number(normalised.toFixed(4));
  else if (Array.isArray(object.rotation)) object.rotation[0] = Number(normalised.toFixed(4));
  else if (Array.isArray(object.Orientation)) object.Orientation[0] = Number(normalised.toFixed(4));
  else object.ypr = [Number(normalised.toFixed(4)), 0, 0];
}

function objectsFromTemplate(payload) {
  if (Array.isArray(payload)) return payload;
  if (Array.isArray(payload.Objects)) return payload.Objects;
  if (Array.isArray(payload.objects)) return payload.objects;
  if (Array.isArray(payload.items)) return payload.items;
  throw new Error("TEMPLATE_OBJECT_ARRAY_NOT_FOUND");
}

function validateTemplate(templateFile, placementType = "two_anchor") {
  const payload = readJson(templateFile);
  const objects = objectsFromTemplate(payload);
  const found = {};

  for (const object of objects) {
    const classname = objectClass(object);
    for (const [key, marker] of Object.entries(MARKERS)) {
      if (classname === marker) found[key] = object;
    }
  }

  const missing = requiredMarkerKeys(placementType)
    .filter((key) => !found[key])
    .map((key) => MARKERS[key]);

  if (missing.length) {
    throw new Error(`MISSING_TEMPLATE_MARKERS:${missing.join(",")}`);
  }

  return {
    templateFile,
    objectCount: objects.filter(object => !Object.values(MARKERS).includes(objectClass(object))).length,
    markers: {
      back: found.back ? { ...objectPosition(found.back), yaw: objectYaw(found.back) } : null,
      centre: { ...objectPosition(found.centre), yaw: objectYaw(found.centre) },
      front: { ...objectPosition(found.front), yaw: objectYaw(found.front) },
    },
  };
}

function angleBetween(a, b) {
  return Math.atan2(b.y - a.y, b.x - a.x);
}

function normaliseDegrees(degrees) {
  return ((degrees % 360) + 360) % 360;
}

function signedDegreesBetween(from, to) {
  return ((normaliseDegrees(to) - normaliseDegrees(from) + 540) % 360) - 180;
}

function compassHeadingBetween(from, to) {
  const standardDegrees = angleBetween(from, to) * 180 / Math.PI;
  return normaliseDegrees(90 - standardDegrees);
}

function rotate2d(x, y, radians) {
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  return {
    x: x * cos - y * sin,
    y: x * sin + y * cos,
  };
}

function headingMarkers(markers, placementType = "two_anchor") {
  if (normalisePlacementType(placementType) === "three_anchor") {
    return { from: markers.back, to: markers.front };
  }
  return { from: markers.centre, to: markers.front };
}

function anchorMarker(markers, placementType = "two_anchor") {
  return normalisePlacementType(placementType) === "three_anchor"
    ? markers.back
    : markers.centre;
}

function templateYawMarker(markers, placementType = "two_anchor") {
  return normalisePlacementType(placementType) === "three_anchor"
    ? markers.centre || markers.back || markers.front
    : markers.centre || markers.front;
}

function transformTemplate(templateFile, placement, placementType = "two_anchor") {
  const payload = readJson(templateFile);
  const objects = objectsFromTemplate(payload);
  const mode = normalisePlacementType(placementType);
  const validation = validateTemplate(templateFile, mode);

  const templateHeading = headingMarkers(validation.markers, mode);
  const targetHeading = headingMarkers(placement, mode);
  const templateAngle = angleBetween(templateHeading.from, templateHeading.to);
  const targetAngle = angleBetween(targetHeading.from, targetHeading.to);
  const rotation = targetAngle - templateAngle;
  const rotationDegrees = rotation * 180 / Math.PI;
  const targetCompassHeading = compassHeadingBetween(targetHeading.from, targetHeading.to);
  const templateYaw = templateYawMarker(validation.markers, mode)?.yaw;
  const yawRotationDegrees = Number.isFinite(templateYaw)
    ? signedDegreesBetween(templateYaw, targetCompassHeading)
    : rotationDegrees;
  const positionRotation = Number.isFinite(templateYaw)
    ? yawRotationDegrees * Math.PI / 180
    : rotation;
  const templateAnchor = anchorMarker(validation.markers, mode);
  const placementAnchor = anchorMarker(placement, mode);
  const verticalOffset = placementAnchor.z - templateAnchor.z;

  const transformed = [];
  for (const source of objects) {
    if (Object.values(MARKERS).includes(objectClass(source))) continue;

    const object = JSON.parse(JSON.stringify(source));
    const pos = objectPosition(object);
    if (![pos.x, pos.y, pos.z].every(Number.isFinite)) {
      throw new Error(`BAD_OBJECT_POSITION:${objectClass(object) || "unknown"}`);
    }

    const relative = {
      x: pos.x - templateAnchor.x,
      y: pos.y - templateAnchor.y,
    };
    const rotated = rotate2d(relative.x, relative.y, positionRotation);
    const nextPos = {
      x: placementAnchor.x + rotated.x,
      y: placementAnchor.y + rotated.y,
      z: pos.z + verticalOffset,
    };

    setObjectPosition(object, nextPos);
    setObjectYaw(object, objectYaw(object) + yawRotationDegrees);
    transformed.push(object);
  }

  return transformed;
}

function maxDistanceFrom(objects, centre) {
  let max = 0;
  for (const object of objects) {
    const pos = objectPosition(object);
    max = Math.max(max, Math.hypot(pos.x - centre.x, pos.y - centre.y));
  }
  return max;
}

function baseJsonPath(baseId) {
  return `custom/base-${String(baseId).padStart(5, "0")}.json`;
}

function localTemplatePath(templateFile) {
  return path.isAbsolute(templateFile)
    ? templateFile
    : path.join(process.cwd(), templateFile);
}

module.exports = {
  MARKERS,
  normalisePlacementType,
  requiredMarkerKeys,
  validateTemplate,
  transformTemplate,
  maxDistanceFrom,
  baseJsonPath,
  localTemplatePath,
};
