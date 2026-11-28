import {
  creatureEdits,
  creatureGenerator,
  currentCreature,
  shuffleCreature,
} from "@irudd/character/creature";
import { humanAdultId, lookDirections, newHumanLook, tintSkin } from "@irudd/character/human";
import { adultWardrobeParams } from "@irudd/character";
import { randomSeed } from "./panels/core-fields.js";
import {
  type CommandContext,
  type CommandTier,
  type WindowCommand,
  pressLegacy,
  revealInspector,
} from "./commands.js";
import { featureHomes } from "./feature-homes.js";
import type { ShapeMode } from "./shape-mode.js";
import { stageTabs, type InspectorTab } from "./window-state.js";
import { cameraPresets, type Tool } from "./viewport.js";

export const transformTools = [
  { id: "tool-select", label: "Select", shortcut: "Q", tool: "select" },
  { id: "tool-move", label: "Move", shortcut: "G", tool: "translate" },
  { id: "tool-rotate", label: "Rotate", shortcut: "R", tool: "rotate" },
  { id: "tool-scale", label: "Scale", shortcut: "S", tool: "scale" },
] as const satisfies readonly { id: string; label: string; shortcut: string; tool: Tool }[];

export const sculptTools = [
  { id: "pull", label: "Pull", shortcut: "P" },
  { id: "draw", label: "Draw", shortcut: "D" },
  { id: "place", label: "Place branch", shortcut: "A" },
  { id: "mark", label: "Mark", shortcut: "M" },
  { id: "cage", label: "Cage", shortcut: "K" },
] as const satisfies readonly { id: string; label: ShapeMode; shortcut: string }[];

function reveal(context: CommandContext, tab: InspectorTab = "all", target?: string) {
  const available: readonly InspectorTab[] = stageTabs[context.state.stage];
  revealInspector(context.store, available.includes(tab) ? tab : "all");
  if (target?.startsWith("part-") || target?.startsWith("core-")) {
    context.store.set({ inspectorSection: { id: target } });
    return;
  }
  if (target)
    requestAnimationFrame(() => {
      const element = document.getElementById(target);
      if (element instanceof HTMLDetailsElement) element.open = true;
      element?.scrollIntoView({ block: "nearest" });
    });
}

export function fillSteering(text: string, send = false) {
  requestAnimationFrame(() => {
    const composer = document.querySelector("#steering .steer-compose");
    const input = composer?.querySelector("textarea");
    if (!input) return;
    if (text) {
      input.value = text;
      input.dispatchEvent(new Event("input"));
    }
    input.focus();
    if (send) composer?.querySelector("button")?.click();
  });
}

const noCharacter = ({ state }: CommandContext) =>
  state.document ? undefined : "Open a character first.";
const noProject = ({ state }: CommandContext) =>
  state.project ? undefined : "Open a project first.";

function forwards(
  id: string,
  label: string,
  home: string,
  options: CommandTier & Partial<Omit<WindowCommand, keyof CommandTier>>,
): WindowCommand {
  return { id, label, home, exposure: "person", run: () => pressLegacy(id), ...options };
}

const builtIn: WindowCommand[] = [
  ...transformTools.map(({ id, label, shortcut, tool }): WindowCommand => ({
    id,
    label,
    shortcut,
    viewportShortcut: true,
    home: "Tool rail",
    tier: 2,
    exposure: "look",
    run: ({ editor }) => editor?.setTool(tool),
  })),
  ...[
    ...sculptTools,
    { id: "sculpt-skin", label: "Sculpt skin", shortcut: "Shift+P" } as const,
  ].map(({ id, label, shortcut }): WindowCommand => ({
    id,
    label,
    shortcut,
    viewportShortcut: true,
    home: "Tool rail › Sculpt",
    tier: 2,
    exposure: "look",
    unavailable:
      label === "Sculpt skin"
        ? ({ state }) =>
            state.document?.generation?.generator === humanAdultId
              ? undefined
              : "Open an adult character first."
        : noCharacter,
    run: (context) => {
      context.editor?.setTool("select");
      context.editor?.setShapeMode(label);
      reveal(context, "part");
    },
  })),
  ...cameraPresets.map(({ angle, label, key }): WindowCommand => ({
    id: `camera-${angle}`,
    label: `${label} camera`,
    shortcut: key,
    viewportShortcut: true,
    home: "Viewport › Camera",
    tier: 2,
    exposure: "look",
    unavailable: noCharacter,
    run: ({ editor, viewAction }) => editor?.viewport.setAngle(angle, viewAction?.signal),
  })),
  {
    id: "focus-selection",
    label: "Focus view",
    shortcut: "F",
    viewportShortcut: true,
    home: "Viewport › Camera",
    tier: 2,
    exposure: "look",
    unavailable: noCharacter,
    run: ({ editor, viewAction }) => editor?.viewport.focusSelection(viewAction?.signal),
  },
  {
    id: "display",
    label: "Cycle shading",
    shortcut: "V",
    viewportShortcut: true,
    home: "Viewport › Shading",
    tier: 2,
    exposure: "look",
    unavailable: noCharacter,
    run: ({ editor, viewAction }) => {
      if (viewAction?.display) editor?.viewport.setDisplay(viewAction.display);
      else editor?.viewport.cycleDisplay();
    },
  },
  {
    id: "body-handles",
    label: "Toggle body plan handles",
    shortcut: "H",
    viewportShortcut: true,
    home: "Viewport › Body plan",
    tier: 2,
    exposure: "look",
    unavailable: noCharacter,
    run: ({ editor }) => editor?.toggleHandles(),
  },
  {
    id: "outliner-toggle",
    label: "Outliner",
    shortcut: "O",
    viewportShortcut: true,
    home: "Tool rail › Outliner",
    tier: 2,
    exposure: "look",
    run: ({ state, store }) => store.set({ outlinerOpen: !state.outlinerOpen }),
  },
  {
    id: "inspector-toggle",
    label: "Inspector",
    shortcut: "I",
    viewportShortcut: true,
    home: "Inspector",
    tier: 2,
    exposure: "look",
    run: ({ state, store }) => store.set({ inspectorOpen: !state.inspectorOpen }),
  },
  {
    id: "start-new",
    label: "New character",
    shortcut: "Mod+N",
    tier: 1,
    exposure: "look",
    home: "Start › Launchpad",
    stage: "start",
    group: "files",
    run: ({ state, store }) => {
      if (state.libraryOpen) pressLegacy("tab-workshop");
      store.switchStage("start");
    },
  },
  forwards("character-save", "Save character", "Character switcher › Save", {
    stage: "export",
    tier: 1,
    shortcut: "Mod+S",
    group: "files",
    deck: { order: 2 },
    unavailable: noCharacter,
  }),
  forwards("character-open", "Open character", "Character switcher › Open", {
    tier: 2,
    shortcut: "Mod+O",
    group: "files",
    unavailable: noProject,
  }),
  forwards("export", "Export GLB", "Export › Export bay", {
    stage: "export",
    tier: 1,
    shortcut: "Mod+E",
    group: "files",
    deck: { order: 1, primary: true },
    unavailable: noCharacter,
  }),
  forwards("tab-library", "Open library", "Export › Library", {
    stage: "export",
    tier: 2,
    shortcut: "Mod+L",
    group: "files",
    exposure: "look",
    legacy: true,
  }),
  forwards("undo", "Undo", "Top bar › Edit history", {
    shortcut: "Mod+Z",
    tier: 2,
    unavailable: noCharacter,
    run: ({ editor }) => editor?.undo(),
  }),
  forwards("redo", "Redo", "Top bar › Edit history", {
    shortcut: "Mod+Shift+Z",
    tier: 2,
    unavailable: noCharacter,
    run: ({ editor }) => editor?.redo(),
  }),
  forwards("variation-draw", "Draw variation", "Draft › Variation", {
    stage: "draft",
    tier: 1,
    exposure: "look",
    legacy: true,
    shortcut: "Mod+D",
    deck: { order: 2 },
    unavailable: noCharacter,
  }),
  {
    id: "shuffle",
    label: "Shuffle body",
    home: "Draft › Body plan › Shuffle scope",
    stage: "draft",
    tier: 1,
    exposure: "draft",
    shortcut: "Mod+R",
    deck: { order: 1, primary: true },
    unavailable: ({ state }) =>
      state.document?.generation?.generator === creatureGenerator.id
        ? undefined
        : "Open a creature body plan first.",
    run: ({ state, editor, commit }) => {
      const document = state.document;
      const plan = document && currentCreature(document);
      if (!document || !plan) return;
      const { scope = "Whole creature", strength = "exploratory" } =
        editor?.coreChoices.get() ?? {};
      const direction = editor?.variationDirection();
      const summary = `Shuffle ${scope.toLowerCase()}`;
      return commit(
        {
          type: "edit",
          summary,
          ops: creatureEdits(
            document,
            plan,
            shuffleCreature(plan, scope, randomSeed(), { strength, decks: direction?.decks ?? [] }),
          ),
        },
        summary,
      );
    },
  },
  {
    id: "limbs",
    label: "Limbs",
    home: "Draft › Body plan › Limb groups",
    stage: "draft",
    tier: 1,
    exposure: "look",
    deck: { order: 3 },
    unavailable: noCharacter,
    run: (context) => reveal(context, "body", "creature-editor"),
  },
  {
    id: "generate-coat",
    label: "Generate coat",
    home: "Refine › Surface › Coat",
    stage: "refine",
    tier: 1,
    exposure: "draft",
    shortcut: "Mod+G",
    deck: { order: 1, primary: true },
    unavailable: ({ state }) =>
      state.document &&
      (state.document.generation?.generator === humanAdultId || currentCreature(state.document))
        ? undefined
        : "Open a creature or adult human first.",
    run: ({ state, editor, commit }) => {
      const document = state.document;
      if (!document) return;
      const direction = editor?.variationDirection();
      const adult = adultWardrobeParams(document);
      if (adult) {
        const pick = (name: string) =>
          direction?.decks.find(({ label }) => label.toLowerCase() === name)?.value;
        const lean =
          lookDirections.find((name) => name.toLowerCase() === pick("outfit")?.toLowerCase()) ??
          editor?.coreChoices.get().lean ??
          "Any";
        const look = newHumanLook(adult, randomSeed(), lean);
        const skin = pick("skin");
        const params = skin && /^#[0-9a-f]{6}$/i.test(skin) ? tintSkin(look, skin) : look;
        return commit({ type: "edit", ops: [{ op: "generation.steer", params }] }, "Try new look");
      }
      const plan = currentCreature(document);
      if (!plan) return;
      return commit(
        {
          type: "edit",
          ops: creatureEdits(
            document,
            plan,
            shuffleCreature(plan, "Coat", randomSeed(), direction),
          ),
        },
        "Generate creature coat",
      );
    },
  },
  {
    id: "request-artwork",
    label: "Request artwork",
    home: "Refine › Chat drawer › Artwork",
    stage: "refine",
    tier: 1,
    exposure: "look",
    deck: { order: 2 },
    unavailable: noProject,
    run: ({ store }) => {
      store.set({ chatOpen: true });
      requestAnimationFrame(() =>
        document.getElementById("art")?.scrollIntoView({ block: "nearest" }),
      );
    },
  },
  {
    id: "play",
    label: "Play or pause motion",
    home: "Test › Transport",
    stage: "test",
    tier: 1,
    exposure: "look",
    shortcut: "Space",
    viewportShortcut: true,
    deck: { order: 1, primary: true },
    unavailable: noCharacter,
    run: ({ editor }) => editor?.motion.play(),
  },
  {
    id: "chat",
    label: "Open agent chat",
    home: "Console › Agent prompt",
    shortcut: "/",
    viewportShortcut: true,
    tier: 2,
    exposure: "look",
    legacy: true,
    run: ({ store }) => {
      store.set({ chatOpen: true });
      fillSteering("");
    },
  },
];

const legacyHomes: Record<string, readonly [InspectorTab, string]> = {
  "1": ["part", "part-transform"],
  "3": ["part", "part-nudge-fields"],
  "4": ["body", "human-anatomy"],
  "5": ["body", "creature-editor"],
  "6": ["refs", "portrait-editor"],
  "9": ["part", "core-identity"],
  "11": ["wear", "wardrobe"],
  "12": ["wear", "human-styling"],
  "13": ["face", "human-appearance"],
  "14": ["hair", "human-styling"],
  "15": ["face", "human-appearance"],
  "16": ["pose", "core-posture"],
  "17": ["wear", "tailor"],
  "18": ["face", "human-appearance"],
  "19": ["refs", "portrait-editor"],
  "20": ["body", "creature-editor"],
  "21": ["body", "creature-editor"],
  "22": ["body", "creature-editor"],
  "23": ["surface", "creature-editor"],
  "24": ["refs", "portrait-editor"],
  "25": ["part", "part-fit"],
  "26": ["refs", "portrait-editor"],
  "27": ["refs", "portrait-editor"],
  "28": ["face", "core-face-detail"],
  "29": ["hair", "core-groom"],
  "30": ["hair", "core-groom"],
  "31": ["surface", "core-surface"],
  "32": ["surface", "core-surface"],
  "33": ["part", "part-build"],
  "38": ["part", "part-plates"],
  "39": ["part", "part-plates"],
  "64": ["part", "part-graft"],
  "35": ["pose", "core-arms"],
  "36": ["part", "part-fit"],
  "37": ["part", "part-fit"],
  "40": ["surface", "core-surface"],
  "41": ["wear", "wardrobe"],
  "42": ["wear", "wardrobe"],
  "43": ["wear", "wardrobe"],
  "44": ["wear", "wardrobe"],
  "45": ["wear", "wardrobe"],
  "46": ["motion", "core-clips"],
  "47": ["face", "core-motion-face"],
  "48": ["pose", "core-joints"],
  "50": ["scale", "core-scale"],
  "52": ["variation", "variation"],
  "53": ["variation", "variation"],
  "54": ["variation", "variation"],
  "56": ["refs", "portrait-editor"],
  "59": ["export", "export-options"],
  "62": ["refs", "core-trace"],
  "63": ["export", "export-options"],
  "66": ["all", "study-shelf"],
};

const catalog = featureHomes.map(([number, label, home, stage, tier]): WindowCommand => {
  const key = number.replace(/[a-z]$/, "");
  const [tab, target] = legacyHomes[key] ?? ["part", "part-shape"];
  return {
    id: `feature-${number}`,
    label,
    home,
    ...(stage ? { stage } : {}),
    tab,
    tier,
    exposure: "look",
    legacy: true,
    featureHome: true,
    ...(home.startsWith("Selection chip") ? { group: "selection" as const } : {}),
    ...(!["60", "61", "66"].includes(key) && !["10", "49", "51", "57"].includes(key)
      ? { unavailable: noCharacter }
      : {}),
    run(context) {
      switch (key) {
        case "10":
          return context.editor?.viewport.focusSelection();
        case "49":
          return document.querySelector<HTMLElement>("#display")?.focus();
        case "51":
        case "57":
          return context.store.set({ chatOpen: true });
        case "58":
        case "65":
          return reveal(context, "all", "proposals");
        case "60":
        case "61":
          return context.store.switchStage("start");
        case "66":
          context.store.switchStage("start");
          requestAnimationFrame(() => document.getElementById("start-studies")?.focus());
          return;
        default:
          return reveal(context, tab, target);
      }
    },
  };
});

export const workshopCommands: readonly WindowCommand[] = [...builtIn, ...catalog];
