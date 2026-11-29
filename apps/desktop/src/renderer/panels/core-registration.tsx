import { useEffect, useSyncExternalStore } from "react";
import { creatureScopes, generatedCreature } from "@irudd/character/creature";
import { humanAdultId, lookDirections } from "@irudd/character/human";
import { acceptsGuide, adultWardrobeParams, changePlateTip, viewPart } from "@irudd/character";
import { figurePlateSite, figureSweep } from "@irudd/document";
import type { WindowState } from "../window-state.js";
import { useWorkshopWindow } from "../workshop-context.js";
import { runCommand, useWorkshopCommands } from "../commands.js";
import { useWorkshopPanels, type PanelRegistration } from "../panel-registry.js";
import { Launchpad } from "./core-start.js";
import { CharacterLoading } from "./character-loading.js";
import {
  Outliner,
  PartBuild,
  PartNudge,
  PartTransform,
  useCorePartCommands,
  type SelectionCommand,
} from "./core-parts.js";
import { SurfacePanel } from "./core-surface.js";
import {
  MotionClips,
  MotionFace,
  MotionTransport,
  PoseArms,
  PoseJoints,
  SavePose,
} from "./motion.js";
import { TraceTools } from "./trace-workbench.js";
import { PostureFields } from "./posture.js";
import { ActionButton, ChoiceField } from "../ui/controls.js";
import { randomSeed } from "./core-fields.js";

const subscribeNone = () => () => {};
const empty = [] as const;
const getEmpty = () => empty;
const zero = () => 0;

export function ShapeSection({ name }: { name: string }) {
  const { editor } = useWorkshopWindow();
  const shape = editor?.shape;
  const sections = useSyncExternalStore(
    shape?.subscribe ?? subscribeNone,
    shape?.getSections ?? getEmpty,
  );
  const fields = sections.find((item) => item.name === name)?.fields;
  return fields ? <div className="core-fields">{fields}</div> : null;
}

function ToolOptions() {
  const { state } = useWorkshopWindow();
  if (
    state.stage !== "refine" ||
    ["Select", "Face", "Build", "Cloth", "Spine"].includes(state.shapeMode)
  )
    return null;
  return (
    <section className="core-tool" aria-label="Tool settings">
      <h3>{state.shapeMode}</h3>
      <ShapeSection name="Tool" />
    </section>
  );
}

export function DraftDrawOptions() {
  const { editor, state, session, registry, store } = useWorkshopWindow();
  const settings = editor?.coreChoices;
  useSyncExternalStore(settings?.subscribe ?? subscribeNone, settings?.read ?? zero);
  if (!editor || !settings || !state.document || !generatedCreature(state.document)) return null;
  return (
    <div className="core-fields">
      <ChoiceField
        label="Shuffle scope"
        items={creatureScopes}
        value={settings.get().scope}
        draft={settings.isDraft("scope") ? "draft" : undefined}
        onChange={(scope, source) => settings.set({ scope }, source, session)}
      />
      <ChoiceField
        label="Shuffle strength"
        items={[
          { value: "subtle", label: "Subtle" },
          { value: "exploratory", label: "Exploratory" },
          { value: "radical", label: "Radical" },
        ]}
        value={settings.get().strength}
        draft={settings.isDraft("strength") ? "draft" : undefined}
        onChange={(strength, source) => settings.set({ strength }, source, session)}
      />
      <ActionButton
        onClick={(event) => {
          const command = registry.read().find(({ id }) => id === "shuffle-creature-region");
          if (command)
            void runCommand(command, { state, store, editor }, session, {
              event: event.nativeEvent,
            });
        }}
      >
        Shuffle region
      </ActionButton>
    </div>
  );
}

export function LookDirection() {
  const { editor, state, session } = useWorkshopWindow();
  const settings = editor?.coreChoices;
  useSyncExternalStore(settings?.subscribe ?? subscribeNone, settings?.read ?? zero);
  if (!settings || state.document?.generation?.generator !== humanAdultId) return null;
  return (
    <div className="core-fields">
      <ChoiceField
        label="New looks lean"
        items={lookDirections}
        value={settings.get().lean}
        draft={settings.isDraft("lean") ? "draft" : undefined}
        onChange={(lean, source) => settings.set({ lean }, source, session)}
      />
    </div>
  );
}

function BuildParts() {
  const { state } = useWorkshopWindow();
  return (
    <>
      <PartBuild />
      <details
        data-inspector-subsection="graft"
        open={state.inspectorSection?.item === "graft" || undefined}
      >
        <summary>Graft</summary>
        <ShapeSection name="Graft a saved part" />
      </details>
    </>
  );
}

const selectedPart = (state: WindowState) =>
  state.document?.parts.find(({ id }) => id === state.selection);
const hasSelection = (state: WindowState) => !!selectedPart(state);
const adult = (state: WindowState) => state.document?.generation?.generator === humanAdultId;
const refine = (state: WindowState) => state.stage === "refine";
const test = (state: WindowState) => state.stage === "test";

export const corePanels: readonly PanelRegistration[] = [
  { id: "core-launchpad", slot: "launchpad", component: Launchpad },
  { id: "character-loading", slot: "viewportOverlay", component: CharacterLoading },
  { id: "core-outliner", slot: "outliner", component: Outliner },
  { id: "core-tool", slot: "tool", component: ToolOptions },
  { id: "core-transport", slot: "transport", component: MotionTransport },
  {
    id: "core-scale",
    tab: "scale",
    title: "World scale",
    tier: 2,
    component: () => <ShapeSection name="World scale" />,
  },
  {
    id: "part-transform",
    visible: (state) => refine(state) && hasSelection(state),
    tab: "part",
    title: "Transform",
    tier: 3,
    component: PartTransform,
  },
  {
    id: "part-nudge-fields",
    visible: (state) =>
      refine(state) && hasSelection(state) && state.inspectorSection?.id === "part-nudge-fields",
    tab: "part",
    title: "Precise placement",
    tier: 3,
    component: PartNudge,
  },
  {
    id: "part-start",
    tab: "part",
    title: "New part",
    hideTitle: true,
    tier: 2,
    visible: (state) =>
      refine(state) && !hasSelection(state) && state.inspectorSection?.item !== "graft",
    component: () => (
      <div className="core-fields">
        <p>Click a part to shape it</p>
        <PartBuild empty />
      </div>
    ),
  },
  {
    id: "part-build",
    tab: "part",
    title: "Part construction",
    tier: 3,
    visible: (state) =>
      refine(state) && (hasSelection(state) || state.inspectorSection?.item === "graft"),
    component: BuildParts,
  },
  {
    id: "part-shape",
    tab: "part",
    title: "Sculpt",
    tier: 3,
    visible: (state) => refine(state) && hasSelection(state),
    component: () => <ShapeSection name="Shape" />,
  },
  {
    id: "part-plates",
    visible: (state) => {
      const part = selectedPart(state);
      return (
        refine(state) &&
        !!part &&
        !/\bwing\b/i.test(part.label) &&
        !!(figurePlateSite.read(part.features) || figureSweep.read(part.features))
      );
    },
    tab: "part",
    title: "Spine plates",
    tier: 3,
    component: () => <ShapeSection name="Spine plates" />,
  },
  {
    id: "part-fit",
    visible: (state) => {
      const part = selectedPart(state);
      if (
        !refine(state) ||
        !part ||
        /\bwing\b/i.test(part.label) ||
        (part.slot && state.document && adultWardrobeParams(state.document))
      )
        return false;
      const built = viewPart(part);
      return !!(
        built.hand ||
        built.piece?.piece === "head" ||
        built.anatomy === "face" ||
        built.wear.role === "head" ||
        built.groom ||
        state.document?.parts.some(
          (entry) =>
            (entry.id === part.id || entry.parent === part.id) && acceptsGuide(viewPart(entry)),
        ) ||
        (built.sweep && built.wear.role === "hand") ||
        (part.parent && (built.cage || built.sweep || built.scute))
      );
    },
    tab: "part",
    title: "Fitted details",
    tier: 3,
    component: () => <SurfacePanel group="fit" />,
  },
  {
    id: "part-surface",
    tab: "surface",
    title: "Part surface",
    tier: 2,
    hideTitle: true,
    visible: (state) => {
      const part = selectedPart(state);
      return (
        refine(state) &&
        !!part &&
        !(part.slot && state.document && adultWardrobeParams(state.document))
      );
    },
    component: function SelectedSurface() {
      const { state } = useWorkshopWindow();
      const part = selectedPart(state);
      return (
        part && (
          <div className="inspector-selected-surface">
            <h3>Your selection · {part.label}</h3>
            <SurfacePanel group="partSurface" />
          </div>
        )
      );
    },
  },
  {
    id: "core-surface",
    tab: "surface",
    title: "Surface",
    tier: 2,
    component: () => <SurfacePanel group="surface" />,
  },
  {
    id: "core-face-detail",
    visible: (state) => refine(state) && adult(state),
    tab: "face",
    title: "Face details",
    tier: 2,
    component: () => <SurfacePanel group="faceMarks" />,
  },
  { id: "core-trace", tab: "refs", title: "Tracing", tier: 3, component: TraceTools },
  { id: "core-clips", tab: "motion", title: "Clips and playback", tier: 3, component: MotionClips },
  { id: "core-joints", tab: "pose", title: "Joint and guide", tier: 2, component: PoseJoints },
  { id: "core-save-pose", tab: "pose", title: "Named poses", tier: 3, component: SavePose },
  { id: "core-arms", tab: "pose", title: "Arms", tier: 3, component: PoseArms },
  {
    id: "core-posture",
    visible: adult,
    tab: "pose",
    title: "Posture",
    tier: 3,
    component: PostureFields,
  },
  {
    id: "core-motion-face",
    visible: test,
    tab: "face",
    title: "Expressions and gaze",
    tier: 2,
    component: MotionFace,
  },
];

export const corePanelCommands: readonly SelectionCommand[] = [
  {
    id: "show-joints",
    category: "Motion",
    description: "Show or hide the rig in the viewport.",
    label: "Toggle joint guides",
    home: "Test › Motion",
    stage: "test",
    tier: 2,
    shortcut: "J",
    viewportShortcut: true,
    exposure: "look",
    unavailable: ({ state, editor }) =>
      state.stage !== "test"
        ? "Open Test first."
        : editor?.motion.get().preview?.playing
          ? "Pause motion to show joints."
          : undefined,
    run: ({ editor }) => {
      if (editor) editor.motion.showJoints(!editor.motion.get().bones);
    },
  },
  ...(
    [
      ["reach", "Guide wrist", "W"],
      ["tip", "Guide limb tip", "T"],
    ] as const
  ).map(([tool, label, shortcut]): SelectionCommand => ({
    id: "motion-" + tool,
    category: "Motion",
    description: "Pick a joint in the viewport to guide it to a target.",
    label,
    home: "Test › Pose › Guide",
    stage: "test",
    tier: 2,
    shortcut,
    viewportShortcut: true,
    exposure: "look",
    unavailable: ({ state }) => (state.stage === "test" ? undefined : "Open Test first."),
    run: ({ editor, store }) => {
      store.set({
        tab: "pose",
        inspectorOpen: true,
        outlinerOpen: false,
        status: label + " selected. Pick a limb joint in the viewport.",
      });
      editor?.motion.tool(tool);
    },
  })),
  ...([true, false] as const).map((pin): SelectionCommand => ({
    id: pin ? "part-plate-tip" : "unpin-plate-tip",
    category: "Shape",
    description: pin
      ? "Try another tip while keeping the rest of the field."
      : "Allow the tip to follow the next field variation.",
    label: pin ? "Reroll this tip" : "Unpin plate tip",
    home: "Refine › Part › Spine plates",
    group: "selection",
    tier: 2,
    exposure: "draft",
    chip: "menu",
    unavailable: ({ state }) => {
      const part = state.document?.parts.find(({ id }) => id === state.selection);
      const site = part && figurePlateSite.read(part.features);
      return site && (pin || site.tipSeed !== undefined)
        ? undefined
        : "Select a plate with an editable tip.";
    },
    run: ({ state, commit }) => {
      const part = state.document?.parts.find(({ id }) => id === state.selection);
      if (!part || !state.document) return;
      return commit(
        { type: "edit", ops: changePlateTip(state.document, part, pin ? randomSeed() : null) },
        pin ? "Reroll individual tip" : "Unpin individual tip",
      );
    },
  })),
  {
    id: "edit-cage-face",
    category: "Shape",
    description: "Work with the faces of the selected control cage.",
    navigation: "Refine",
    label: "Cage face operations",
    home: "Refine › Tool › Cage",
    group: "selection",
    tier: 2,
    exposure: "look",
    chip: "menu",
    unavailable: ({ state }) =>
      state.stage === "refine" &&
      state.document?.parts.some(
        ({ id, features }) => id === state.selection && Object.hasOwn(features, "figure.cage"),
      )
        ? undefined
        : "Select a cage in Refine.",
    run: ({ editor }) => editor?.setShapeMode("Cage"),
  },
];

export function CorePanels() {
  const { panels: registry, registry: commandRegistry, editor, state } = useWorkshopWindow();
  useWorkshopPanels(registry, corePanels);
  useWorkshopCommands(commandRegistry, corePanelCommands);
  useCorePartCommands();
  useEffect(() => {
    editor?.shape.render();
  }, [editor, state.stage]);
  return null;
}
