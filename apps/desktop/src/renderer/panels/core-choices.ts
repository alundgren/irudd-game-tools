import type { creatureScopes } from "@irudd/character/creature";
import type { lookDirections } from "@irudd/character/human";
import type { ActionSource, WindowSession } from "../window-session.js";

type CoreChoices = {
  scope: (typeof creatureScopes)[number];
  lean: (typeof lookDirections)[number];
  strength: "subtle" | "exploratory" | "radical";
};

export function createCoreChoices() {
  let values: CoreChoices = { scope: "Whole creature", lean: "Any", strength: "exploratory" };
  let draft: Partial<CoreChoices> | undefined;
  let version = 0;
  const listeners = new Set<() => void>();
  const changed = () => {
    version++;
    listeners.forEach((listener) => listener());
  };
  return {
    read: () => version,
    get: () => ({ ...values, ...draft }),
    isDraft: (key: keyof CoreChoices) => draft?.[key] !== undefined,
    set(update: Partial<CoreChoices>, source: ActionSource, session: WindowSession) {
      if (source.source === "agent") {
        if (!session.isAgentExecuting()) return;
        if (!draft)
          session.resetFieldAfterAct(() => {
            draft = undefined;
            changed();
          });
        draft = { ...draft, ...update };
      } else values = { ...values, ...update };
      changed();
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
