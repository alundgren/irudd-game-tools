import { fittedGarments } from "@irudd/character";
import {
  creatureEdits,
  currentCreature,
  generatedCreature,
  shuffleCreature,
  type Scope,
} from "@irudd/character/creature";
import { humanAdultId } from "@irudd/character/human";
import { useWorkshopCommands, type CommandContext, type WindowCommand } from "../commands.js";
import { useWorkshopPanels, type PanelRegistration } from "../panel-registry.js";
import { useWorkshopWindow } from "../workshop-context.js";
import type { WindowState } from "../window-state.js";
import { fillSteering } from "../steering.js";
import {
  AdultAnatomy,
  AdultAppearance,
  AdultArchetype,
  AdultCast,
  AdultOutfit,
  AdultStyling,
} from "./adult-view.js";
import { AdultWings, CreatureFields, EditablePlanCopy } from "./creature-view.js";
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
  {
    id: "family-body-plan",
    tab: "body",
    title: "Body plan",
    tier: 2,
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
    tier: 2,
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
    visible: hasDoc,
    component: BaseOutfit,
  },
  {
    id: "family-adult-outfit",
    tab: "wear",
    title: "Outfit and hairstyle",
    tier: 2,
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
    title: "Garment layers",
    tier: 3,
    visible: (state) => !!state.document && fittedGarments(state.document).length > 0,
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
    visible: hasDoc,
    component: ReferencePictures,
  },
  {
    id: "family-reference-fit",
    tab: "refs",
    title: "Fit to reference",
    tier: 3,
    visible: adult,
    component: FitReferenceTools,
  },
  {
    id: "family-portraits",
    tab: "refs",
    title: "Portrait",
    tier: 3,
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
  tab: "wear" | "body" | "surface",
  id: string,
) => {
  store.switchStage(stage);
  store.set({ inspectorOpen: true, tab, inspectorSection: { id } });
};

const regionCommands = [
  {
    id: "creature-wing-region",
    label: "Edit wing group",
    match: /\bwing\b/i,
    target: "family-wings",
  },
  {
    id: "creature-limb-region",
    label: "Edit limb group",
    match: /\b(leg|arm|fin|tentacle)\b/i,
    target: "family-limbs",
  },
  {
    id: "creature-head-region",
    label: "Edit head and tail",
    match: /\b(head|neck|tail|jaw|eye|beak|muzzle)\b/i,
    target: "family-head-tail",
  },
] as const;

export const familyCommands: readonly (SelectionCommand | WindowCommand)[] = [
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
      state.stage === "refine" && part(state)?.paint
        ? undefined
        : "Select a painted part in Refine.",
    run: ({ store }) => store.set({ chatOpen: true, artworkOpen: true, artworkKind: "turnaround" }),
  },
  ...regionCommands.map(({ id, label, match, target }): SelectionCommand => ({
    id,
    label,
    home: "Draft › Body plan",
    group: "selection",
    chip: "menu",
    tier: 2,
    exposure: "look",
    unavailable: ({ state }) =>
      generated(state) && match.test(part(state)?.label ?? "")
        ? undefined
        : "Select a matching creature region.",
    run: (context) => reveal(context, "draft", "body", target),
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
      store.set({ chatOpen: true, artworkOpen: false });
      fillSteering(
        "Explore a variation using the current direction, references and protected parts.",
      );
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
