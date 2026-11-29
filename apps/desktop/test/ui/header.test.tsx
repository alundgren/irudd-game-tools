import { expect, test } from "vite-plus/test";
import { collaborationCommands } from "../../src/renderer/panels/collaboration-commands.js";
import { createWindowStore } from "../../src/renderer/window-state.js";
import { character } from "./core-fixture.js";

test("history commands explain why they are unavailable on a character without edits", () => {
  const store = createWindowStore();
  store.set({ document: character("marsh-draw-3") });
  const context = { state: store.read(), store, editor: null };
  const undo = collaborationCommands.find(({ id }) => id === "undo");
  const redo = collaborationCommands.find(({ id }) => id === "redo");

  expect(undo?.unavailable?.(context)).toBe("No edits to undo.");
  expect(redo?.unavailable?.(context)).toBe("No edits to redo.");
});
