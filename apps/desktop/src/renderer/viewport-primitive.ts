import { definePrimitive } from "@ui-sdk/core";

const actions = [
  "selectPart",
  "setCameraPreset",
  "setCameraPose",
  "focus",
  "setTool",
  "setDisplayMode",
  "highlight",
  "pin",
  "showDraft",
  "capture",
] as const;

export type ViewportAction = (typeof actions)[number];
type Options = {
  available: boolean;
  perform: (action: ViewportAction, args: readonly unknown[]) => Promise<void>;
};

export const viewportPrimitive = definePrimitive({
  name: "viewport",
  options: { available: "boolean", perform: "action" },
  state: ({ available }: Options) => ({ available }),
  sync: ({ available }) => ({ available }),
  api(context) {
    const run = (action: ViewportAction, args: readonly unknown[]) => {
      const { available, perform } = context.options();
      if (!available) throw new Error("Open the character viewport first.");
      return perform(action, args);
    };
    return {
      selectPart: (part: unknown) => run("selectPart", [part]),
      setCameraPreset: (preset: unknown) => run("setCameraPreset", [preset]),
      setCameraPose: (pose: unknown) => run("setCameraPose", [pose]),
      focus: () => run("focus", []),
      setTool: (tool: unknown) => run("setTool", [tool]),
      setDisplayMode: (mode: unknown) => run("setDisplayMode", [mode]),
      highlight: (part: unknown) => run("highlight", [part]),
      pin: (part: unknown, point: unknown, text: unknown, messageId?: unknown) =>
        run("pin", [part, point, text, messageId]),
      showDraft: (id?: unknown, version?: unknown) => run("showDraft", [id, version]),
      capture: () => run("capture", []),
    };
  },
  slots: (slot) => ({ root: slot({ role: "group" }) }),
  agent: { actions: [...actions], shown: ({ available }) => available },
});
