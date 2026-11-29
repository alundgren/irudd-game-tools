import {
  creatureEdits,
  creatureGenerator,
  currentCreature,
  generatedCreature,
  shuffleCreature,
} from "@irudd/character/creature";
import { humanAdultId, lookDirections, newHumanLook, tintSkin } from "@irudd/character/human";
import { adultWardrobeParams } from "@irudd/character";
import { randomSeed } from "./panels/core-fields.js";
import { type CommandContext, type WindowCommand, revealInspector } from "./commands.js";
import { featureHomes } from "./feature-homes.js";
import type { ShapeMode } from "./shape-mode.js";
import { stages, stageTabs, type InspectorTab } from "./window-state.js";
import { visibleInspectorPanels, workshopPanels } from "./panel-registry.js";
import { cameraPresets, type Tool } from "./viewport.js";

export const transformTools = [
  {
    id: "tool-select",
    description: "Pick a part in the viewport.",
    label: "Select",
    shortcut: "Q",
    tool: "select",
  },
  {
    id: "tool-move",
    description: "Translate the selected part.",
    label: "Move",
    shortcut: "G",
    tool: "translate",
  },
  {
    id: "tool-rotate",
    description: "Turn the selected part.",
    label: "Rotate",
    shortcut: "R",
    tool: "rotate",
  },
  {
    id: "tool-scale",
    description: "Resize the selected part.",
    label: "Scale",
    shortcut: "S",
    tool: "scale",
  },
] as const satisfies readonly {
  id: string;
  label: string;
  shortcut: string;
  description: string;
  tool: Tool;
}[];

export const sculptTools = [
  {
    id: "pull",
    description: "Pull the surface of the selected part.",
    label: "Pull",
    shortcut: "P",
  },
  { id: "draw", description: "Draw a shape on the character.", label: "Draw", shortcut: "D" },
  {
    id: "place",
    description: "Attach a new branch to the selected part.",
    label: "Place branch",
    shortcut: "A",
  },
  { id: "mark", description: "Mark a spot on the surface.", label: "Mark", shortcut: "M" },
  {
    id: "cage",
    description: "Edit the control cage of the selected part.",
    label: "Cage",
    shortcut: "K",
  },
] as const satisfies readonly {
  id: string;
  label: ShapeMode;
  shortcut: string;
  description: string;
}[];

export function reveal(context: CommandContext, tab: InspectorTab, target?: string, item?: string) {
  const { store } = context;
  const state = store.read();
  if (!target) {
    const available: readonly InspectorTab[] = stageTabs[state.stage];
    if (available.includes(tab)) revealInspector(store, tab);
    else store.set({ inspectorOpen: true });
    return;
  }
  const panels = (context.panels ?? workshopPanels).read();
  const request = { id: target, ...(item ? { item } : {}), focus: true };
  for (const stage of [state.stage, ...stages.filter((entry) => entry !== state.stage)]) {
    const panel = visibleInspectorPanels(
      { ...state, stage, inspectorSection: request },
      panels,
    ).find(({ id }) => id === target);
    if (!panel) continue;
    store.switchStage(stage);
    store.set({ inspectorOpen: true, tab: panel.tab, inspectorSection: request });
    return;
  }
  store.set({ status: "Select a compatible part or character to open these controls." });
}

export { fillSteering } from "./steering.js";

const noCharacter = ({ state }: CommandContext) =>
  state.document ? undefined : "Open a character first.";

const builtIn: WindowCommand[] = [
  ...transformTools.map(({ id, label, shortcut, tool, description }): WindowCommand => ({
    id,
    label,
    shortcut,
    viewportShortcut: true,
    home: "Tool rail",
    category: "Shape",
    description,
    tier: 2,
    exposure: "look",
    run: ({ editor }) => editor?.setTool(tool),
  })),
  ...[
    ...sculptTools,
    {
      id: "sculpt-skin",
      description: "Adjust connected skin directly in the viewport.",
      label: "Sculpt skin",
      shortcut: "Shift+P",
    } as const,
  ].map(({ id, label, shortcut, description }): WindowCommand => ({
    id,
    label,
    shortcut,
    viewportShortcut: true,
    home: "Tool rail › Sculpt",
    category: "Shape",
    description,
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
    drawerLabel: `Set ${label.toLowerCase()} camera`,
    category: "Shape",
    description: "Switch to a fixed camera angle.",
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
    category: "Shape",
    description: "Centre the camera on the selection.",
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
    category: "Shape",
    description: "Switch between viewport shading modes.",
    label: "Cycle shading",
    shortcut: "V",
    viewportShortcut: true,
    home: "Context bar › Display › Shading",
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
    category: "Shape",
    description: "Show or hide the body plan handles.",
    label: "Toggle body plan handles",
    shortcut: "H",
    viewportShortcut: true,
    home: "Context bar › Display › Handles",
    tier: 2,
    exposure: "look",
    unavailable: ({ state }) => {
      if (!state.document) return "Open a character first.";
      if (!generatedCreature(state.document)) return "Open a generated creature to show handles.";
      if (state.tool !== "select" || state.shapeMode !== "Select")
        return "Choose Select to show handles.";
      return undefined;
    },
    run: ({ editor }) => editor?.toggleHandles(),
  },
  {
    id: "outliner-toggle",
    category: "Shape",
    description: "Show or hide the list of character parts.",
    drawerLabel: "Toggle outliner",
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
    category: "Shape",
    description: "Show or hide the editing panels.",
    drawerLabel: "Toggle inspector",
    label: "Inspector",
    shortcut: "I",
    viewportShortcut: true,
    home: "Inspector",
    tier: 2,
    exposure: "look",
    run: ({ state, store }) => {
      store.set({ inspectorOpen: !state.inspectorOpen });
    },
  },
  {
    id: "start-new",
    category: "Character",
    description: "Choose a form on the launchpad.",
    navigation: "Start",
    drawerLabel: "Start a new character",
    label: "New character",
    shortcut: "Mod+N",
    tier: 1,
    exposure: "look",
    home: "Start › Launchpad",
    stage: "start",
    group: "files",
    run: ({ store }) => {
      store.switchStage("start");
    },
  },
  {
    id: "shuffle",
    category: "Shape",
    description: "Draw a new shape within the chosen scope.",
    busyLabel: "Shuffling\u2026",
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
    prepare: ({ state, editor }) => {
      const document = state.document;
      const plan = document && currentCreature(document);
      if (!document || !plan) return;
      const { scope = "Whole creature", strength = "exploratory" } =
        editor?.coreChoices.get() ?? {};
      const direction = editor?.variationDirection();
      const summary = `Shuffle ${scope.toLowerCase()}`;
      return {
        command: {
          type: "edit",
          summary,
          ops: creatureEdits(
            document,
            plan,
            shuffleCreature(plan, scope, randomSeed(), { strength, decks: direction?.decks ?? [] }),
          ),
        },
        summary,
      };
    },
  },
  {
    id: "limbs",
    category: "Shape",
    description: "Work on body plan, limbs and anatomy.",
    navigation: "Draft",
    drawerLabel: "Open limb controls",
    label: "Limbs",
    home: "Draft › Body plan › Limb groups",
    stage: "draft",
    tier: 1,
    exposure: "look",
    deck: { order: 3 },
    unavailable: noCharacter,
    run: (context) =>
      reveal(
        context,
        "body",
        context.state.document?.generation?.generator === humanAdultId
          ? "family-anatomy"
          : "family-limbs",
      ),
  },
  {
    id: "generate-coat",
    category: "Surface",
    description: "Try a new coat or look on the current character.",
    busyLabel: "Generating\u2026",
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
        : state.document
          ? "Open an adult human or a creature with a generated body plan to generate a coat."
          : "Open or create a character first.",
    prepare: ({ state, editor }) => {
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
        return {
          command: { type: "edit", ops: [{ op: "generation.steer", params }] },
          summary: "Try new look",
        };
      }
      const plan = currentCreature(document);
      if (!plan) return;
      return {
        command: {
          type: "edit",
          ops: creatureEdits(
            document,
            plan,
            shuffleCreature(plan, "Coat", randomSeed(), direction),
          ),
        },
        summary: "Generate creature coat",
      };
    },
  },
  {
    id: "play",
    category: "Motion",
    description: "Start or pause the selected clip.",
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
];

export const inspectorHomes: Record<string, readonly [InspectorTab, string, string?]> = {
  "1": ["part", "part-transform"],
  "3": ["part", "part-nudge-fields"],
  "4": ["body", "family-anatomy"],
  "5": ["body", "family-body-plan"],
  "6": ["refs", "family-reference-fit"],
  "9": ["part", "part-build"],
  "11": ["wear", "family-base-outfit"],
  "12": ["wear", "family-adult-style"],
  "13": ["face", "family-appearance"],
  "14": ["hair", "family-hairstyle"],
  "15": ["face", "family-face-style"],
  "16": ["pose", "core-posture"],
  "17": ["wear", "family-tailoring"],
  "18": ["face", "family-appearance"],
  "19": ["refs", "family-portraits"],
  "20": ["body", "family-wings"],
  "21": ["body", "family-body-plan"],
  "22": ["body", "family-back"],
  "23": ["surface", "family-coat"],
  "24": ["refs", "family-portraits"],
  "25": ["part", "part-fit"],
  "26": ["refs", "family-portraits"],
  "27": ["refs", "family-portraits"],
  "28": ["part", "part-fit", "Movable eyes"],
  "29": ["part", "part-fit", "Hair groom"],
  "30": ["part", "part-fit", "Guide strands"],
  "31": ["surface", "core-surface", "Shared skin"],
  "32": ["surface", "part-surface", "Surface markings"],
  "33": ["part", "part-build"],
  "38": ["part", "part-plates"],
  "39": ["part", "part-plates"],
  "64": ["part", "part-build"],
  "35": ["pose", "core-arms"],
  "36": ["part", "part-fit"],
  "37": ["part", "part-fit"],
  "40": ["surface", "part-surface", "Material and roles"],
  "41": ["wear", "family-base-outfit"],
  "42": ["wear", "family-garments"],
  "43": ["wear", "family-layers"],
  "44": ["wear", "family-layers"],
  "45": ["wear", "family-saved-outfits"],
  "46": ["motion", "core-clips"],
  "47": ["face", "core-motion-face"],
  "48": ["pose", "core-joints"],
  "50": ["scale", "core-scale"],
  "52": ["variation", "variation-settings"],
  "53": ["variation", "variation-settings"],
  "54": ["variation", "variation-settings"],
  "56": ["refs", "family-reference-pictures"],
  "59": ["export", "export-settings"],
  "62": ["refs", "core-trace"],
  "63": ["export", "export-settings"],
};

const catalog = featureHomes.map(
  ([number, label, home, stage, tier, category, description]): WindowCommand => {
    const key = number.replace(/[a-z]$/, "");
    const [tab, target, item] = inspectorHomes[key] ?? ["part", "part-shape"];
    const navigation = stage
      ? stage.charAt(0).toUpperCase() + stage.slice(1)
      : home.split(/ › | ⋯|;| \(/)[0];
    return {
      id: `feature-${number}`,
      label,
      home,
      ...(stage ? { stage } : {}),
      tab,
      tier,
      exposure: "look",
      category,
      description,
      drawerLabel: label.split(/[;(]/)[0]?.trim() ?? label,
      ...(navigation && number !== "10" && number !== "49" ? { navigation } : {}),
      ...(number === "49" ? { closeDrawerBeforeRun: true } : {}),
      featureHome: true,
      ...(home.startsWith("Selection chip") ? { group: "selection" as const } : {}),
      ...(!["60", "61", "66"].includes(key) && !["10", "49", "51", "57"].includes(key)
        ? { unavailable: noCharacter }
        : {}),
      run(context) {
        const stores = context.store;
        if (stage && stage !== context.state.stage) stores.switchStage(stage);
        const direct = (id: string) => builtIn.find((command) => command.id === id)?.run?.(context);
        switch (key) {
          case "7":
            return direct(number === "7" ? "pull" : "sculpt-skin");
          case "8":
            return direct(number === "8b" ? "place" : "draw");
          case "21":
            context.editor?.toggleHandles();
            return reveal(context, "body", "family-body-plan");
          case "5":
            return reveal(
              context,
              "body",
              stores.read().document?.generation?.generator === humanAdultId
                ? "family-anatomy"
                : target,
            );
          case "20":
            return stores.read().document?.generation?.generator === humanAdultId
              ? reveal(context, "wear", "family-adult-wings")
              : reveal(context, tab, target);
          case "33":
            return reveal(context, "part", stores.read().selection ? target : "part-start");
          case "34":
            return direct("cage");
          case "64":
            return reveal(context, "part", "part-build", "graft");
          case "10":
            return context.editor?.viewport.focusSelection();
          case "49":
            return document.querySelector<HTMLElement>("#display")?.focus();
          case "51":
            return context.store.set({ chatOpen: true });
          case "57":
            return context.store.set({ chatOpen: true, artworkOpen: true });
          case "59":
            context.store.switchStage("export");
            return context.store.set({ checkFileOpen: true, outlinerOpen: false });
          case "63":
            context.store.switchStage("export");
            return reveal(context, "export", "export-settings");
          case "58":
            return document.querySelector<HTMLElement>('[aria-label="Draft options"]')?.click();
          case "65":
            context.store.switchStage("start");
            requestAnimationFrame(() => {
              const shelf = document.querySelector<HTMLDetailsElement>("#alternate-shelf");
              if (shelf) {
                shelf.open = true;
                shelf.querySelector("summary")?.focus();
              }
            });
            return;
          case "60":
          case "61":
            return context.store.switchStage("start");
          case "66":
            context.store.switchStage("start");
            requestAnimationFrame(() => document.getElementById("start-studies")?.focus());
            return;
          default:
            return reveal(context, tab, target, item);
        }
      },
    };
  },
);

export const workshopCommands: readonly WindowCommand[] = [...builtIn, ...catalog];
