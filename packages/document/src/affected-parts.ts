import { isJsonObject, jsonEqual, type Json } from "./json.js";
import type { CharacterDocument, Part } from "./schema.js";
import { digestJson } from "./sha256.js";

function skin(document: CharacterDocument) {
  const params = document.generation?.params;
  const plan =
    document.generation?.generator === "irudd.creature-plan"
      ? params
      : document.generation?.generator === "irudd.workshop-form" && isJsonObject(params)
        ? params["plan"]
        : document.features["creature.plan"];
  return isJsonObject(plan) && isJsonObject(plan["skin"]) ? plan["skin"] : {};
}

function geometry(part: Part) {
  const { parent, position, rotation, shape, size, sculpt } = part;
  return digestJson({ parent, position, rotation, shape, size, sculpt });
}

function posed(document: CharacterDocument) {
  const joints = new Map<string, Json[]>();
  for (const pose of document.poses)
    for (const joint of pose.joints) {
      const values = joints.get(joint.part) ?? [];
      values.push([pose.id, joint.rotation]);
      joints.set(joint.part, values);
    }
  return joints;
}

function styledLayers(document: CharacterDocument) {
  const feature = document.features["outfit.layers"];
  return isJsonObject(feature) && isJsonObject(feature["layers"]) ? feature["layers"] : {};
}

export function affectedPartIds(before: CharacterDocument, after: CharacterDocument): string[] {
  const previous = new Map(before.parts.map((part) => [part.id, part]));
  const next = new Set(after.parts.map((part) => part.id));
  const moved = new Set<string>();
  const affected = new Set<string>();
  const oldSkin = skin(before);
  const newSkin = skin(after);
  const coatChanged = !jsonEqual(oldSkin["coat"], newSkin["coat"]);
  const { coat: _oldCoat, ...oldPigment } = oldSkin;
  const { coat: _newCoat, ...newPigment } = newSkin;
  const pigmentChanged = !jsonEqual(oldPigment, newPigment);
  const skinChanged = !jsonEqual(before.features["creature.skin"], after.features["creature.skin"]);
  const oldLayers = styledLayers(before);
  const newLayers = styledLayers(after);
  const oldPose = posed(before);
  const newPose = posed(after);

  for (const part of after.parts) {
    const old = previous.get(part.id);
    if (
      !old ||
      !jsonEqual(old.parent, part.parent) ||
      !jsonEqual(old.position, part.position) ||
      !jsonEqual(old.rotation, part.rotation) ||
      !jsonEqual(old.size, part.size)
    )
      moved.add(part.id);
    if (
      !old ||
      (old !== part &&
        (geometry(old) !== geometry(part) ||
          old.color !== part.color ||
          !jsonEqual(old.paint, part.paint) ||
          !jsonEqual(old.features, part.features))) ||
      ((coatChanged || pigmentChanged) && part.features["creature.coat-zone"]) ||
      (skinChanged && part.features["creature.blend"]) ||
      !jsonEqual(oldLayers[part.id], newLayers[part.id]) ||
      !jsonEqual(oldPose.get(part.id), newPose.get(part.id))
    )
      affected.add(part.id);
  }

  const parents = new Map(after.parts.map(({ id, parent }) => [id, parent]));
  for (const { id } of after.parts)
    for (let parent = parents.get(id); parent; parent = parents.get(parent))
      if (moved.has(parent)) {
        affected.add(id);
        break;
      }
  return [
    ...after.parts.filter(({ id }) => affected.has(id)).map(({ id }) => id),
    ...before.parts.filter(({ id }) => !next.has(id)).map(({ id }) => id),
  ];
}
