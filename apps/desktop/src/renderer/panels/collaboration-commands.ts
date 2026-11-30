import type { WindowCommand, CommandContext } from "../commands.js";
import { fillSteering } from "../workshop-commands.js";
import { personHistoryTarget } from "./person-history.js";

const character = ({ state }: CommandContext) =>
  state.document ? undefined : "Open a character first.";
const project = ({ state }: CommandContext) =>
  state.project ? undefined : "Open a project first.";

export const collaborationCommands: readonly WindowCommand[] = [
  ...(
    [
      [
        "project-untitled",
        "Create untitled project",
        "untitled",
        "Start a fresh project before choosing a folder.",
      ],
      [
        "project-folder",
        "Create folder project",
        "folder",
        "Choose an empty folder for a new workshop.",
      ],
      ["project-open", "Open project", "open", "Choose an existing workshop folder."],
    ] as const
  ).map(([id, label, kind, description]): WindowCommand => ({
    id,
    label,
    home: "File menu",
    category: "Files",
    description,
    tier: 2,
    exposure: "person",
    group: "files",
    closeDrawerBeforeRun: true,
    run: ({ editor }) => editor?.changeProject(kind),
  })),
  {
    id: "agent-access",
    category: "Agent",
    description: "Connect an agent or edit its permissions.",
    navigation: "Workshop access",
    label: "Open agent access",
    home: "Agent console",
    tier: 2,
    exposure: "person",
    run: ({ store }) => store.set({ accessRequested: true }),
  },
  {
    id: "character-save",
    category: "Files",
    description: "Write the character and its edit history to a file.",
    label: "Save character",
    home: "File menu › Save character",
    exposure: "person",
    tier: 1,
    shortcut: "Mod+S",
    group: "files",
    closeDrawerBeforeRun: true,
    unavailable: character,
    run: ({ editor }) => editor?.saveCharacter(),
  },
  {
    id: "character-open",
    category: "Files",
    description: "Import a character file into this project.",
    label: "Open character",
    home: "Start › Open character",
    exposure: "person",
    tier: 2,
    shortcut: "Mod+O",
    group: "files",
    closeDrawerBeforeRun: true,
    unavailable: project,
    run: ({ editor }) => {
      void editor?.openCharacter();
    },
  },
  {
    id: "export",
    category: "Files",
    description: "Write a game-ready GLB to the exports folder.",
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
    busyLabel: "Exporting\u2026",
    run: ({ editor, operation }) => editor?.exportGlb(operation),
  },
  {
    id: "check-file",
    category: "Files",
    description: "Play and inspect a GLB inside the Export stage.",
    navigation: "Export",
    label: "Check file",
    home: "Export › Check file",
    exposure: "person",
    tier: 2,
    shortcut: "Mod+L",
    stage: "export",
    group: "files",
    run: ({ store }) => {
      store.switchStage("export");
      store.set({ checkFileOpen: true, outlinerOpen: false });
    },
  },
  {
    id: "undo",
    category: "Character",
    description: "Revert your most recent edit.",
    label: "Undo",
    home: "Workshop menu › Revision history",
    exposure: "person",
    shortcut: "Mod+Z",
    tier: 2,
    unavailable: (context) =>
      character(context) ??
      (personHistoryTarget(context.state.inspect?.history ?? [], false)
        ? undefined
        : "No edits to undo."),
    run: ({ editor, event }) => editor?.undo(event),
  },
  {
    id: "redo",
    category: "Character",
    description: "Reapply your most recently undone edit.",
    label: "Redo",
    home: "Workshop menu › Revision history",
    exposure: "person",
    shortcut: "Mod+Shift+Z",
    tier: 2,
    unavailable: (context) =>
      character(context) ??
      (personHistoryTarget(context.state.inspect?.history ?? [], true)
        ? undefined
        : "No edits to redo."),
    run: ({ editor, event }) => editor?.redo(event),
  },
  {
    id: "draw-variation",
    category: "Character",
    description: "Draw a fresh direction for the current character.",
    busyLabel: "Drawing variation\u2026",
    label: "Draw variation",
    home: "Draft › Variation",
    exposure: "look",
    tier: 1,
    stage: "draft",
    deck: { order: 2 },
    shortcut: "Mod+D",
    unavailable: character,
    run: ({ editor, store }) => {
      editor?.variation.drawDirection();
      store.switchStage("draft");
      store.set({ inspectorOpen: true, tab: "variation" });
    },
  },
  {
    id: "request-artwork",
    category: "Agent",
    description: "Start an artwork brief for the agent.",
    navigation: "Agent chat",
    label: "Request artwork",
    home: "Refine › Chat drawer › Artwork",
    exposure: "look",
    tier: 1,
    stage: "refine",
    deck: { order: 2 },
    unavailable: character,
    run: ({ store }) =>
      store.set({
        chatOpen: true,
        artworkOpen: true,
        artworkKind: "variation",
        variationChat: false,
      }),
  },
  {
    id: "chat",
    category: "Agent",
    description: "Open the prompt and conversation.",
    navigation: "Agent chat",
    label: "Open agent chat",
    home: "Console › Agent prompt",
    exposure: "look",
    tier: 2,
    shortcut: "/",
    viewportShortcut: true,
    run: ({ store }) => {
      store.set({ chatOpen: true, variationChat: false });
      fillSteering("");
    },
  },
];
