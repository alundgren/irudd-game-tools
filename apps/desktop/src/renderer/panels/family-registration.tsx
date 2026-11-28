import { fittedGarments } from "@irudd/character";
import {
  creatureEdits,
  currentCreature,
  generatedCreature,
  shuffleCreature,
  type Scope,
} from "@irudd/character/creature";
import { humanAdultId, showOutfit } from "@irudd/character/human";
import { adultWardrobeParams } from "@irudd/character";
import { useWorkshopCommands, type CommandContext, type WindowCommand } from "../commands.js";
import { useWorkshopPanels, type PanelRegistration } from "../panel-registry.js";
import { useWorkshopWindow } from "../workshop-context.js";
import type { WindowState } from "../window-state.js";
import { fillVariationBrief } from "./variation-brief.js";
import {
  AdultAnatomy,
  AdultAppearance,
  AdultArchetype,
  AdultCast,
  AdultOutfit,
  AdultStyling,
} from "./adult-view.js";
import { AdultWings, CreatureFields, EditablePlanCopy } from "./creature-view.js";
import { creatureSelection } from "./creature-selection.js";
import { BaseOutfit, GarmentLayers, Garments, SavedOutfits, Tailoring } from "./wardrobe-view.js";
import { FitReferenceTools, HeadFamilyTools, ReferencePictures } from "./reference-tools.js";
import { PortraitTools } from "./portrait-workbench.js";
import { randomSeed } from "./core-fields.js";
import type { SelectionCommand } from "./core-parts.js";

const adult = (state: WindowState) => state.document?.generation?.generator === humanAdultId;
const adultRefine = (state: WindowState) => adult(state) && state.stage === "refine";
const creature = (state: WindowState) => !!(state.document && currentCreature(state.document));
const generated = (state: WindowState) => !!(state.document && generatedCreature(state.document));
const hasDoc = (state: WindowState) => !!state.document;
const hybrid = (state: WindowState) => creature(state) && !generated(state);
const part = (state: WindowState) => state.document?.parts.find(({ id }) => id === state.selection);

export const familyPanels: readonly PanelRegistration[] = [
  ...(
    [
      ["plan", "Body shape"],
      ["limbs", "Limb shape"],
      ["wings", "Wing shape"],
      ["head", "Head shape"],
      ["tail", "Tail shape"],
      ["back", "Back growth"],
    ] as const
  ).map(([region, title]): PanelRegistration => ({
    id: `part-creature-${region}`,
    tab: "part",
    title,
    tier: 2,
    order: -1,
    visible: (state) => creatureSelection(state)?.region === region,
    component: function SelectedCreatureFields() {
      const { state } = useWorkshopWindow();
      const selected = creatureSelection(state);
      return selected?.region === region ? (
        <CreatureFields
          region={region === "tail" ? "head" : region}
          partRegion={region}
          {...("index" in selected ? { groupIndex: selected.index } : {})}
        />
      ) : null;
    },
  })),
  {
    id: "family-body-plan",
    tab: "body",
    title: "Body plan",
    tier: 3,
    visible: generated,
    component: () => <CreatureFields region="plan" />,
  },
  {
    id: "family-limbs",
    tab: "body",
    title: "Limb groups",
    tier: 3,
    visible: generated,
    component: () => <CreatureFields region="limbs" />,
  },
  {
    id: "family-wings",
    tab: "body",
    title: "Wings",
    tier: 3,
    visible: generated,
    component: () => <CreatureFields region="wings" />,
  },
  {
    id: "family-head-tail",
    tab: "body",
    title: "Head and tail",
    tier: 3,
    visible: generated,
    component: () => <CreatureFields region="head" />,
  },
  {
    id: "family-back",
    tab: "body",
    title: "Back growth",
    tier: 3,
    visible: generated,
    component: () => <CreatureFields region="back" />,
  },
  {
    id: "family-equipment",
    tab: "body",
    title: "Equipment",
    tier: 3,
    visible: generated,
    component: () => <CreatureFields region="equipment" />,
  },
  {
    id: "family-creature-wear",
    tab: "wear",
    title: "Worn layers",
    tier: 3,
    visible: generated,
    component: () => <CreatureFields region="clothes" />,
  },
  {
    id: "family-coat",
    tab: "surface",
    title: "Coat",
    tier: 3,
    visible: creature,
    component: () => <CreatureFields region="coat" />,
  },
  {
    id: "family-anatomy",
    tab: "body",
    title: "Anatomy",
    tier: 3,
    visible: adult,
    component: AdultAnatomy,
  },
  {
    id: "family-archetype",
    tab: "body",
    title: "Archetype and stature",
    tier: 3,
    visible: adult,
    component: AdultArchetype,
  },
  {
    id: "family-appearance",
    tab: "face",
    title: "Appearance",
    tier: 2,
    visible: adultRefine,
    component: AdultAppearance,
  },
  {
    id: "family-face-style",
    tab: "face",
    title: "Face family",
    tier: 3,
    visible: adultRefine,
    component: () => <AdultStyling group="face" />,
  },
  {
    id: "family-head-transfer",
    tab: "face",
    title: "Head from a mesh family",
    tier: 3,
    visible: adultRefine,
    component: HeadFamilyTools,
  },
  {
    id: "family-hairstyle",
    tab: "hair",
    title: "Hairstyle",
    tier: 2,
    visible: adult,
    component: () => <AdultStyling group="hair" />,
  },
  {
    id: "family-base-outfit",
    tab: "wear",
    title: "Base outfit",
    tier: 2,
    hideTitle: true,
    order: -1,
    visible: hasDoc,
    component: BaseOutfit,
  },
  {
    id: "family-adult-outfit",
    tab: "wear",
    title: "Wear view",
    tier: 2,
    hideTitle: true,
    order: -2,
    visible: adult,
    component: AdultOutfit,
  },
  {
    id: "family-adult-style",
    tab: "wear",
    title: "Styling",
    tier: 3,
    visible: adult,
    component: () => <AdultStyling group="wear" />,
  },
  {
    id: "family-cast",
    tab: "wear",
    title: "Character artwork",
    tier: 3,
    visible: adult,
    component: AdultCast,
  },
  {
    id: "family-tailoring",
    tab: "wear",
    title: "Tailored pieces",
    tier: 3,
    visible: adult,
    component: Tailoring,
  },
  {
    id: "family-garments",
    tab: "wear",
    title: "Garments",
    tier: 3,
    visible: hasDoc,
    component: Garments,
  },
  {
    id: "family-layers",
    tab: "wear",
    title: "Layers",
    tier: 3,
    visible: hasDoc,
    component: GarmentLayers,
  },
  {
    id: "family-saved-outfits",
    tab: "wear",
    title: "Saved outfits",
    tier: 3,
    visible: hasDoc,
    component: SavedOutfits,
  },
  {
    id: "family-adult-wings",
    tab: "wear",
    title: "Adult wings",
    tier: 3,
    visible: adult,
    component: AdultWings,
  },
  {
    id: "family-reference-pictures",
    tab: "refs",
    title: "Pictures",
    tier: 2,
    order: -3,
    visible: hasDoc,
    component: ReferencePictures,
  },
  {
    id: "family-reference-fit",
    tab: "refs",
    title: "Reference fitting",
    tier: 2,
    hideTitle: true,
    order: -2,
    visible: adult,
    component: FitReferenceTools,
  },
  {
    id: "family-portraits",
    tab: "refs",
    title: "Portrait",
    tier: 2,
    hideTitle: true,
    order: -1,
    visible: hasDoc,
    component: PortraitTools,
  },
  {
    id: "family-edit-copy",
    tab: "refs",
    title: "Editable copy",
    tier: 3,
    visible: hybrid,
    component: EditablePlanCopy,
  },
];

const reveal = (
  { store }: CommandContext,
  stage: "draft" | "refine",
  tab: "wear" | "part" | "surface",
  id: string,
) => {
  store.switchStage(stage);
  store.set({
    inspectorOpen: true,
    tab,
    inspectorSection: { id, focus: true },
    ...(globalThis.matchMedia?.("(width < 1280px)").matches ? { outlinerOpen: false } : {}),
  });
};

const regionCommands = [
  {
    id: "creature-wing-region",
    label: "Edit wing group",
    regions: ["wings"],
  },
  {
    id: "creature-limb-region",
    label: "Edit limb group",
    regions: ["limbs"],
  },
  {
    id: "creature-head-region",
    label: "Edit head and tail",
    regions: ["head", "tail"],
  },
] as const;

export const familyCommands: readonly (SelectionCommand | WindowCommand)[] = [
  {
    id: "toggle-base-shape",
    label: "Toggle base shape",
    home: "Refine › Wear",
    tier: 2,
    exposure: "draft",
    shortcut: "Shift+B",
    viewportShortcut: true,
    unavailable: ({ state }) =>
      adultRefine(state) ? undefined : "Open an adult character in Refine.",
    run: ({ state, commit }) => {
      const params = state.document && adultWardrobeParams(state.document);
      if (!params) return;
      const show = !params.outfit || params.outfit === "Anatomy";
      const summary = show ? "Show current outfit" : "Show base shape";
      return commit(
        {
          type: "edit",
          summary,
          ops: [{ op: "generation.steer", params: showOutfit(params, show) }],
        },
        summary,
      );
    },
  },
  {
    id: "cut-garment-here",
    label: "Cut garment here",
    home: "Refine › Wear › Garments",
    group: "selection",
    chip: "menu",
    tier: 2,
    exposure: "look",
    unavailable: ({ state }) =>
      state.stage === "refine" &&
      state.document &&
      part(state) &&
      !fittedGarments(state.document).some(({ id }) => id === state.selection)
        ? undefined
        : "Select a body region in Refine.",
    run: (context) => reveal(context, "refine", "wear", "family-garments"),
  },
  {
    id: "painted-edit",
    label: "Painted edit",
    home: "Refine › Chat › Artwork",
    group: "selection",
    chip: "menu",
    tier: 2,
    exposure: "look",
    unavailable: ({ state }) =>
      state.stage === "refine" && part(state) ? undefined : "Select a part in Refine.",
    run: ({ store }) =>
      store.set({
        chatOpen: true,
        artworkOpen: true,
        artworkKind: "painted-part",
        variationChat: false,
      }),
  },
  ...regionCommands.map(({ id, label, regions }): SelectionCommand => ({
    id,
    label,
    home: "Draft › Part",
    group: "selection",
    chip: "menu",
    tier: 2,
    exposure: "look",
    unavailable: ({ state }) =>
      regions.some((region) => region === creatureSelection(state)?.region)
        ? undefined
        : "Select a matching creature region.",
    run: (context) => {
      const selected = creatureSelection(context.state);
      if (selected) reveal(context, "draft", "part", `part-creature-${selected.region}`);
    },
  })),
  {
    id: "creature-region-coat",
    label: "Edit creature coat",
    home: "Refine › Surface › Coat",
    group: "selection",
    chip: "menu",
    tier: 2,
    exposure: "look",
    unavailable: ({ state }) =>
      creature(state) && part(state) ? undefined : "Select a creature part.",
    run: (context) => reveal(context, "refine", "surface", "family-coat"),
  },
  {
    id: "shuffle-creature-region",
    label: "Shuffle region",
    home: "Draft › Body plan › Shuffle",
    tier: 2,
    exposure: "draft",
    unavailable: ({ state }) => (generated(state) ? undefined : "Open an editable creature plan."),
    run: ({ state, editor, commit }) => {
      const doc = state.document;
      const plan = doc && generatedCreature(doc) && currentCreature(doc);
      if (!doc || !plan) return;
      const scope: Scope = editor?.coreChoices.get().scope ?? "Whole creature";
      const strength = editor?.coreChoices.get().strength ?? "exploratory";
      const summary = "Shuffle " + scope.toLowerCase();
      return commit(
        {
          type: "edit",
          ops: creatureEdits(
            doc,
            plan,
            shuffleCreature(plan, scope, randomSeed(), {
              strength,
              decks: editor?.variationDirection()?.decks ?? [],
            }),
          ),
        },
        summary,
      );
    },
  },
  {
    id: "ask-agent-for-variation",
    label: "Ask agent for a variation",
    home: "Draft › Variation",
    tier: 2,
    exposure: "look",
    unavailable: ({ state }) => (hasDoc(state) ? undefined : "Open a character first."),
    run: ({ store }) => {
      fillVariationBrief(store);
    },
  },
  {
    id: "replay-variation-direction",
    label: "Replay variation direction",
    home: "Draft › Variation › Direction code",
    tier: 3,
    exposure: "look",
    unavailable: ({ editor }) =>
      editor?.variation.current()?.code ? undefined : "Enter a direction code first.",
    run: ({ editor, store }) => {
      editor?.variation.replay();
      store.switchStage("draft");
      store.set({ tab: "variation", inspectorOpen: true });
    },
  },
];

export function FamilyPanels() {
  const { panels, registry } = useWorkshopWindow();
  useWorkshopPanels(panels, familyPanels);
  useWorkshopCommands(registry, familyCommands);
  return null;
}
