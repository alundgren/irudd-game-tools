import { adultWardrobeParams } from "@irudd/character";
import {
  creatureEdits,
  currentCreature,
  generatedCreature,
  shuffleCreature,
} from "@irudd/character/creature";
import { lookDirections, newHumanLook, tintSkin } from "@irudd/character/human";
import type { CharacterDocument } from "@irudd/document";
import type { Direction } from "../direction.js";

export function variationOperations(
  doc: CharacterDocument,
  direction: Direction,
  isProtected: (part: string) => boolean,
) {
  const plan = generatedCreature(doc) && currentCreature(doc);
  if (plan)
    return creatureEdits(
      doc,
      plan,
      shuffleCreature(plan, "Whole creature", direction.seed, direction),
    );
  const adult = adultWardrobeParams(doc);
  if (adult) {
    const choice = (name: string) =>
      direction.decks.find(({ label }) => label.toLowerCase() === name)?.value;
    const outfit =
      lookDirections.find((look) => look.toLowerCase() === choice("outfit")?.toLowerCase()) ??
      "Any";
    const next = newHumanLook(adult, direction.seed, outfit);
    const skin = choice("skin");
    return [
      {
        op: "generation.steer",
        params: skin && /^#[0-9a-f]{6}$/i.test(skin) ? tintSkin(next, skin) : next,
      },
    ];
  }
  const parts = doc.parts.filter((part) => !isProtected(part.id));
  const part = parts[direction.seed % parts.length];
  if (!part) return [];
  const axis = (direction.seed >>> 8) % 3;
  const magnitude = Math.max(0.03, direction.magnitude / 500);
  const scale = part.size.map((value, index) =>
    index === axis ? (value * (1 + magnitude) <= 100 ? 1 + magnitude : 1 - magnitude) : 1,
  );
  return [{ op: "part.transform", part: part.id, scale }];
}
