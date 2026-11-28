import type { creatureScopes } from "@irudd/character/creature";
import type { lookDirections } from "@irudd/character/human";

type CoreChoices = {
  scope: (typeof creatureScopes)[number];
  lean: (typeof lookDirections)[number];
  strength: "subtle" | "exploratory" | "radical";
};

export function createCoreChoices() {
  let values: CoreChoices = { scope: "Whole creature", lean: "Any", strength: "exploratory" };
  let version = 0;
  const listeners = new Set<() => void>();
  return {
    read: () => version,
    get: () => values,
    set(update: Partial<CoreChoices>) {
      values = { ...values, ...update };
      version++;
      listeners.forEach((listener) => listener());
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
