import { currentCreature, generatedCreature } from "@irudd/character/creature";
import type { CharacterDocument, CreaturePlan, Part } from "@irudd/document";

function limbIndex(plan: CreaturePlan, slot: string) {
  const match = /^(left|right)-(leg|arm|wing|fin|tentacle)-(\d+)(?:-|$)/.exec(slot);
  if (!match) return -1;
  const [, side, kind, number] = match;
  let ordinal = Number(number);
  return plan.limbs.findIndex((limb) => {
    if (limb.kind !== kind || (limb.side !== "both" && limb.side !== side)) return false;
    ordinal -= limb.pairs;
    return ordinal <= 0;
  });
}

export function wingRoot(document: CharacterDocument | undefined, id: string | null) {
  if (!document || !generatedCreature(document)) return id;
  const slot = document.parts.find((part) => part.id === id)?.slot;
  const root = slot && /^((?:left|right)-wing-\d+)-/.exec(slot)?.[1];
  return (root && document.parts.find((part) => part.slot === root)?.id) || id;
}

export function selectionOutline(
  document: CharacterDocument | undefined,
  selection: string | null,
) {
  if (!document || !selection) return [];
  const target = creatureSelection({ document, selection });
  if (target?.region !== "wings") return [selection];
  const plan = currentCreature(document);
  return plan
    ? document.parts
        .filter(({ slot }) => slot && limbIndex(plan, slot) === target.index)
        .map(({ id }) => id)
    : [selection];
}

export function creatureSelection({
  document,
  selection,
}: {
  document: CharacterDocument | undefined;
  selection: string | null;
}) {
  if (!document || !selection || !generatedCreature(document)) return;
  const plan = currentCreature(document);
  let part: Part | undefined = document.parts.find(({ id }) => id === selection);
  if (!plan || !part?.slot) return;
  while (part?.slot) {
    const slot = part.slot;
    const index = limbIndex(plan, slot);
    const limb = plan.limbs[index];
    if (limb) return { region: limb.kind === "wing" ? "wings" : "limbs", index } as const;
    if (/^(head|neck|jaw|eye|beak|muzzle)(?:-|$)/.test(slot)) return { region: "head" } as const;
    if (/^tail(?:-|$)/.test(slot)) return { region: "tail" } as const;
    if (/^dorsal(?:-|$)/.test(slot)) return { region: "back" } as const;
    if (slot === "body") return { region: "plan" } as const;
    const parent: Part["parent"] = part.parent;
    part = document.parts.find(({ id }) => id === parent);
  }
  return undefined;
}
