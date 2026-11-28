import { currentCreature, generatedCreature } from "@irudd/character/creature";
import type { Part } from "@irudd/document";
import type { WindowState } from "../window-state.js";

export function creatureSelection({
  document,
  selection,
}: Pick<WindowState, "document" | "selection">) {
  if (!document || !selection || !generatedCreature(document)) return;
  const plan = currentCreature(document);
  let part: Part | undefined = document.parts.find(({ id }) => id === selection);
  if (!plan || !part?.slot) return;
  while (part?.slot) {
    const slot = part.slot;
    const match = /^(left|right)-(leg|arm|wing|fin|tentacle)-(\d+)(?:-|$)/.exec(slot);
    if (match) {
      const [, side, kind, number] = match;
      let ordinal = Number(number);
      const index = plan.limbs.findIndex((limb) => {
        if (limb.kind !== kind || (limb.side !== "both" && limb.side !== side)) return false;
        ordinal -= limb.pairs;
        return ordinal <= 0;
      });
      if (index >= 0) return { region: kind === "wing" ? "wings" : "limbs", index } as const;
    }
    if (/^(head|neck|jaw|eye|beak|muzzle)(?:-|$)/.test(slot)) return { region: "head" } as const;
    if (/^tail(?:-|$)/.test(slot)) return { region: "tail" } as const;
    if (/^dorsal(?:-|$)/.test(slot)) return { region: "back" } as const;
    if (slot === "body") return { region: "plan" } as const;
    const parent: Part["parent"] = part.parent;
    part = document.parts.find(({ id }) => id === parent);
  }
  return undefined;
}
