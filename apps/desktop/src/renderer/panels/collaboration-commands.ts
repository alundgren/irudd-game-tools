import type { WindowCommand, CommandContext } from "../commands.js";
import { fillSteering } from "../workshop-commands.js";

import { variationOperations } from "./variation-edit.js";

const character = ({ state }: CommandContext) =>
  state.document ? undefined : "Open a character first.";
const project = ({ state }: CommandContext) =>
  state.project ? undefined : "Open a project first.";

export const collaborationCommands: readonly WindowCommand[] = [
  {
    id: "character-save",
    label: "Save character",
    home: "Character switcher › Save",
    exposure: "person",
    tier: 1,
    stage: "export",
    deck: { order: 2 },
    shortcut: "Mod+S",
    group: "files",
    unavailable: character,
    run: ({ editor }) => editor?.saveCharacter(),
  },
  {
    id: "character-open",
    label: "Open character",
    home: "Character switcher › Open",
    exposure: "person",
    tier: 2,
    shortcut: "Mod+O",
    group: "files",
    unavailable: project,
    run: ({ editor }) => editor?.openCharacter(),
  },
  {
    id: "export",
    label: "Export GLB",
    home: "Export › Export bay",
    exposure: "person",
    tier: 1,
    stage: "export",
    deck: { order: 1, primary: true },
    shortcut: "Mod+E",
    group: "files",
    unavailable: (context) =>
      context.state.exporting ? "Export in progress." : character(context),
    run: ({ editor }) => editor?.exportGlb(),
  },
  {
    id: "tab-library",
    label: "Open library",
    home: "Export › Library",
    exposure: "look",
    tier: 2,
    shortcut: "Mod+L",
    stage: "export",
    group: "files",
    run: ({ store }) => store.set({ libraryOpen: true }),
  },
  {
    id: "undo",
    label: "Undo",
    home: "Workshop menu › Revision history",
    exposure: "person",
    shortcut: "Mod+Z",
    tier: 2,
    unavailable: character,
    run: ({ editor, event }) => editor?.undo(event),
  },
  {
    id: "redo",
    label: "Redo",
    home: "Workshop menu › Revision history",
    exposure: "person",
    shortcut: "Mod+Shift+Z",
    tier: 2,
    unavailable: character,
    run: ({ editor, event }) => editor?.redo(event),
  },
  {
    id: "draw-variation",
    label: "Draw variation",
    home: "Draft › Variation",
    exposure: "draft",
    tier: 1,
    stage: "draft",
    deck: { order: 2 },
    shortcut: "Mod+D",
    unavailable: character,
    run: ({ editor, store, state, commit }) => {
      const direction = editor?.variation.drawDirection();
      store.set({ inspectorOpen: true, tab: "variation" });
      if (!direction || !state.document) return;
      const ops = variationOperations(
        state.document,
        direction,
        (part) => !!editor?.isProtected(part),
      );
      if (ops.length) return commit({ type: "edit", ops }, "Draw variation");
      return undefined;
    },
  },
  {
    id: "request-artwork",
    label: "Request artwork",
    home: "Refine › Chat drawer › Artwork",
    exposure: "look",
    tier: 1,
    stage: "refine",
    deck: { order: 2 },
    unavailable: character,
    run: ({ store }) => store.set({ chatOpen: true, artworkOpen: true, artworkKind: "variation" }),
  },
  {
    id: "chat",
    label: "Open agent chat",
    home: "Console › Agent prompt",
    exposure: "look",
    tier: 2,
    shortcut: "/",
    viewportShortcut: true,
    run: ({ store }) => {
      store.set({ chatOpen: true });
      fillSteering("");
    },
  },
];
