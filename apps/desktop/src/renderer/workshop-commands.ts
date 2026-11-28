import { creatureGenerator } from "@irudd/character/creature";
import { humanAdultId } from "@irudd/character/human";
import {
  type CommandContext,
  type CommandTier,
  type WindowCommand,
  pressLegacy,
  revealInspector,
} from "./commands.js";
import { featureHomes } from "./feature-homes.js";
import type { ShapeMode } from "./panels/shape.js";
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
  if (target)
    requestAnimationFrame(() => {
      const element = document.getElementById(target);
      if (element instanceof HTMLDetailsElement) element.open = true;
      element?.scrollIntoView({ block: "nearest" });
    });
}

async function clickNamed(root: string, label: string | RegExp) {
  const panel = document.getElementById(root);
  if (!panel) return;
  if (panel instanceof HTMLDetailsElement && !panel.open) {
    await new Promise<void>((done) => {
      panel.addEventListener("toggle", () => done(), { once: true });
      panel.open = true;
    });
  }
  const buttons = panel.querySelectorAll<HTMLButtonElement>("button");
  [...buttons]
    .find((button) => {
      const text = button.textContent?.trim() ?? "";
      return typeof label === "string" ? text === label : label.test(text);
    })
    ?.click();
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
      reveal(context, "part", "shape-editor");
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
    legacy: true,
    home: "Start › Launchpad",
    stage: "start",
    group: "files",
    run: ({ store }) => {
      pressLegacy("tab-workshop");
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
    legacy: true,
    shortcut: "Mod+R",
    deck: { order: 1, primary: true },
    unavailable: ({ state }) =>
      state.document?.generation?.generator === creatureGenerator.id
        ? undefined
        : "Open a creature body plan first.",
    run: () => clickNamed("creature-editor", "Shuffle region"),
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
    legacy: true,
    shortcut: "Mod+G",
    deck: { order: 1, primary: true },
    unavailable: noCharacter,
    run: (context) => {
      const human = context.state.document?.generation?.generator === humanAdultId;
      return clickNamed(
        human ? "human-styling" : "creature-editor",
        human ? "Try a new outfit and hairstyle" : "Generate coat",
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
    legacy: true,
    shortcut: "Space",
    viewportShortcut: true,
    deck: { order: 1, primary: true },
    unavailable: noCharacter,
    run: (context) => {
      reveal(context, "motion", "motion-editor");
      return clickNamed("motion-editor", /^(Play|Pause)$/);
    },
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
  "1": ["part", "properties"],
  "3": ["part", "properties"],
  "4": ["body", "human-anatomy"],
  "5": ["body", "creature-editor"],
  "6": ["refs", "portrait-editor"],
  "9": ["variation", "variation"],
  "11": ["wear", "wardrobe"],
  "12": ["wear", "human-styling"],
  "13": ["face", "human-appearance"],
  "14": ["hair", "human-styling"],
  "15": ["face", "human-appearance"],
  "16": ["pose", "motion-editor"],
  "17": ["wear", "tailor"],
  "18": ["face", "human-appearance"],
  "19": ["refs", "portrait-editor"],
  "20": ["body", "creature-editor"],
  "21": ["body", "creature-editor"],
  "22": ["body", "creature-editor"],
  "23": ["surface", "creature-editor"],
  "24": ["refs", "portrait-editor"],
  "25": ["part", "surface-editor"],
  "26": ["refs", "portrait-editor"],
  "27": ["refs", "portrait-editor"],
  "28": ["face", "surface-editor"],
  "29": ["hair", "surface-editor"],
  "30": ["hair", "surface-editor"],
  "31": ["surface", "surface-editor"],
  "32": ["surface", "surface-editor"],
  "35": ["pose", "motion-editor"],
  "36": ["part", "surface-editor"],
  "37": ["part", "surface-editor"],
  "40": ["surface", "surface-editor"],
  "41": ["wear", "wardrobe"],
  "42": ["wear", "wardrobe"],
  "43": ["wear", "wardrobe"],
  "44": ["wear", "wardrobe"],
  "45": ["wear", "wardrobe"],
  "46": ["motion", "motion-editor"],
  "47": ["face", "motion-editor"],
  "48": ["pose", "motion-editor"],
  "50": ["scale", "creature-editor"],
  "52": ["variation", "variation"],
  "53": ["variation", "variation"],
  "54": ["variation", "variation"],
  "56": ["refs", "portrait-editor"],
  "59": ["export", "export-options"],
  "62": ["refs", "portrait-editor"],
  "63": ["export", "export-options"],
  "66": ["all", "study-shelf"],
};

const catalog = featureHomes.map(([number, label, home, stage, tier]): WindowCommand => {
  const key = number.replace(/[a-z]$/, "");
  const [tab, target] = legacyHomes[key] ?? ["part", "shape-editor"];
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
