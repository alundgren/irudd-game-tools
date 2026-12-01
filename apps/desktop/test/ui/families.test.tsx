import {
  creatureDetails,
  creaturePlan,
  figureNativePortrait,
  isJson,
  outfitLooks,
} from "@irudd/document";
import assert from "node:assert/strict";
import { act, cleanup, createEvent, fireEvent, screen, waitFor } from "@testing-library/react";
import { createAgent } from "@ui-sdk/react/agent";
import { expect, test, vi } from "vite-plus/test";
import { useSyncExternalStore } from "react";
import { Inspector } from "../../src/renderer/workshop-window.js";
import { useWorkshopWindow } from "../../src/renderer/workshop-context.js";
import {
  createWindowStore,
  stages,
  stageTabs,
  type InspectorTab,
  type Stage,
} from "../../src/renderer/window-state.js";
import { createPanelRegistry, visibleInspectorPanels } from "../../src/renderer/panel-registry.js";
import { inspectorHomes, reveal } from "../../src/renderer/workshop-commands.js";
import { saveLook } from "@irudd/character";
import { creatureGenerator, limbGroup, randomCreature } from "@irudd/character/creature";
import {
  adultStyleOptions,
  castOutfits,
  chooseAdultStyle,
  faceMark,
  faceMarkKindTable,
  humanAdultGenerator,
  seededHumanAdult,
  tailorLayer,
  tailorPieces,
  tintSkin,
} from "@irudd/character/human";
import {
  AdultAnatomy,
  AdultAppearance,
  AdultArchetype,
  AdultCast,
  AdultOutfit,
  AdultStyling,
} from "../../src/renderer/panels/adult-view.js";
import {
  AdultWings,
  CreatureFields,
  EditablePlanCopy,
} from "../../src/renderer/panels/creature-view.js";
import {
  BaseOutfit,
  GarmentLayers,
  Garments,
  SavedOutfits,
  Tailoring,
} from "../../src/renderer/panels/wardrobe-view.js";
import { FamilyPanels, familyPanels } from "../../src/renderer/panels/family-registration.js";
import { selectionOutline, wingRoot } from "../../src/renderer/panels/creature-selection.js";
import { collaborationPanels } from "../../src/renderer/panels/collaboration.js";
import { corePanels } from "../../src/renderer/panels/core-registration.js";
import { PartCommandButton, SelectionActions } from "../../src/renderer/panels/core-parts.js";
import { SurfacePanel } from "../../src/renderer/panels/core-surface.js";
import { PortraitTools } from "../../src/renderer/panels/portrait-workbench.js";
import { ReferencePictures } from "../../src/renderer/panels/reference-tools.js";
import { TailoredPieces } from "../../src/renderer/panels/tailored-pieces.js";
import { VariationSettings } from "../../src/renderer/panels/variation-settings.js";
import { SteeringChat } from "../../src/renderer/panels/steering-chat.js";
import { collaborationCommands } from "../../src/renderer/panels/collaboration-commands.js";
import {
  adultBody,
  character,
  coreFixture,
  generatedCharacter,
  viewportFixture,
} from "./core-fixture.js";

vi.mock("@irudd/character", async (load) => ({
  ...(await load<typeof import("@irudd/character")>()),
  nativePortraitLayer: () => ({ width: 64, height: 64 }),
}));
vi.mock("../../src/renderer/art-files.js", async (load) => ({
  ...(await load<typeof import("../../src/renderer/art-files.js")>()),
  stagePicture: async () => ({
    digest: `sha256:${"2".repeat(64)}`,
    mediaType: "image/png",
    byteLength: 5,
  }),
}));

function RegisteredInspector({ includeScale = false }: { includeScale?: boolean } = {}) {
  const { state, store, session, panels } = useWorkshopWindow();
  const entries = useSyncExternalStore(panels.subscribe, panels.read);
  return (
    <>
      <FamilyPanels />
      <Inspector
        state={state}
        store={store}
        session={session}
        panels={
          includeScale
            ? [...entries, ...corePanels.filter(({ id }) => id === "core-scale")]
            : entries
        }
        hidden={false}
      />
    </>
  );
}

type Fixture = Awaited<ReturnType<typeof coreFixture>>;
type Field = readonly [name: string, value: string | number | boolean];
const field = ([ref, value]: Field) => ({
  ref,
  action: typeof value === "boolean" ? "setChecked" : "setValue",
  args: [value],
});
const press = (ref: string) => ({ ref, action: "press" });
const open = (ref: string) => ({ ref, action: "setOpen", args: [true] });
function option(options: readonly string[], previous?: string) {
  const choice = options.filter((value) => value !== previous).at(-1);
  assert.ok(choice, "The fixture needs another option.");
  return choice;
}
function visibleRefs(steps: ReturnType<typeof field>[]) {
  const visible = createAgent()
    .snapshot()
    .filter(({ offPage }) => !offPage);
  return steps.map((step) => {
    const value = step.args[0];
    const colour = typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value);
    const exact = visible.find(
      ({ label, component }) => label === step.ref && (component === "color-picker") === colour,
    );
    return exact ? { ...step, ref: exact.ref } : step;
  });
}
const edit = (fixture: Fixture, fields: readonly Field[], button: string) =>
  fixture.driveAct([...visibleRefs(fields.map(field)), press(button)], 1);

test("creature plan, limbs, equipment and coat return agent document requests", async () => {
  const kinds = ["leg", "arm", "wing", "fin", "tentacle"] as const;
  const doc = generatedCharacter(character("creature-42").id, creatureGenerator, {
    ...randomCreature(42, "glider", "Natural", "reef"),
    limbs: kinds.map((kind, index) => limbGroup(kind, 42 + index)),
  });
  const core = await coreFixture(doc);
  vi.spyOn(core.editor, "toggleHandles").mockImplementation(() => {});
  try {
    core.store.switchStage("draft");
    let view = core.render(<CreatureFields region="plan" />);
    const length = screen.getByRole("slider", { name: "Body length" });
    const baseline = length.getAttribute("aria-valuenow");
    const requests = await edit(
      core,
      [
        ["Spine outline", "barrel"],
        ["Body length", 1.35],
        ["Thickness", 0.27],
        ["Ride height", 0.28],
        ["Width to depth", 1.08],
        ["Hip tilt", 16],
        ["Back arch", 12],
        ["Chest tilt", 8],
      ],
      "Apply spine",
    );
    expect(JSON.stringify(requests)).toContain('"length":1.35');
    expect(length.getAttribute("aria-valuenow")).toBe(baseline);
    await edit(
      core,
      [
        ["Family", "mantis"],
        ["Biome", "reef"],
        ["Colour range", "Fantasy"],
      ],
      "Draw family",
    );
    await core.drive("Hide drag handles", "press");
    view.unmount();

    view = core.render(<CreatureFields region="head" />);
    const headAndTail = await edit(
      core,
      [
        ["Skull", "wide"],
        ["Mouth parts", "bill"],
        ["Crest", "ears"],
        ["Heads", 2],
        ["Head size", 1.05],
        ["Neck length", 0.4],
        ["Neck tilt", 28],
        ["Mouth length", 1.26],
        ["Crest size", 1.22],
        ["Eyes", 4],
        ["Eye size", 1.2],
        ["Eye position", "side"],
        ["Ear shape", "swept"],
        ["Bill profile", "spoon"],
        ["Neck thickness", 1.24],
        ["Eye stalks", 0.21],
        ["Eyelids", 0.45],
        ["Brow ridge", 0.18],
        ["Jaw gape", 0.1],
        ["Teeth each side", 4],
        ["Nostrils", true],
        ["Whiskers", true],
        ["Head turn", 11],
        ["Tail thickness", 1.2],
        ["Tail lift", 17],
        ["Tail sway", -11],
        ["Tail", "fluke"],
        ["Tail length", 0.75],
      ],
      "Apply head and tail",
    );
    expect(JSON.stringify(headAndTail)).toContain('"whiskers":true');
    expect(JSON.stringify(headAndTail)).toContain('"ear":"swept"');
    const muzzle = await edit(
      core,
      [
        ["Mouth parts", "muzzle"],
        ["Muzzle profile", "feline"],
      ],
      "Apply head and tail",
    );
    expect(JSON.stringify(muzzle)).toContain('"muzzleProfile":"feline"');
    view.unmount();

    view = core.render(<CreatureFields region="limbs" />);
    await edit(core, [["New limb kind", "tentacle"]], "Add limb group");
    const placement = [
      ["Pairs", 2],
      ["Sides", "both"],
      ["Front attachment", 0.15],
      ["Rear attachment", 0.84],
      ["Limb thickness", 1.3],
      ["Muscle", 0.53],
    ] as const;
    await edit(
      core,
      [...placement, ["Leg joints", "bird"], ["Foot", "talons"], ["Toes", 3], ["Leg splay", 39]],
      "Apply limbs",
    );
    await edit(
      core,
      [
        ["Limb group", "1"],
        ["Hand", "pincer"],
        ["Limb length", 0.85],
        ["Arm drop", 15],
        ["Arm reach", 22],
        ["Elbow bend", 70],
        ["Fingers", 2],
      ],
      "Apply limbs",
    );
    await edit(
      core,
      [
        ["Limb group", "3"],
        ["Limb length", 0.7],
        ["Fin chord", 0.3],
        ["Fin sweep", 36],
      ],
      "Apply limbs",
    );
    await edit(
      core,
      [
        ["Limb group", "4"],
        ["Limb length", 0.8],
        ["Curl", 0.5],
        ["Droop", 20],
        ["Reach forward", 40],
        ["Fan angle", 110],
      ],
      "Apply limbs",
    );
    await core.drive("Remove limb group", "press", undefined, 1);
    view.unmount();

    view = core.render(<CreatureFields region="wings" />);
    await core.drive("Add wing group", "press", undefined, 1);
    await edit(
      core,
      [
        ["Wing group", "2"],
        ["Wing structure", "bat"],
        ["Wing length", 1.2],
        ["Wing rise", 25],
        ["Wing sweep", 35],
        ["Wing chord", 0.44],
        ["Wing pattern", "bars"],
        ["Ribs or feathers", 4],
        ["Wing base colour (shared)", "#405d59"],
        ["Wing accent colour (shared)", "#334456"],
        ["Wing pale colour (shared)", "#8c7b6d"],
      ],
      "Apply wing details",
    );
    await core.drive("Remove wing group", "press", undefined, 1);
    view.unmount();

    view = core.render(<CreatureFields region="back" />);
    const shell = await edit(
      core,
      [
        ["Back growth", "spiral shell"],
        ["Growth spread", 0.85],
        ["Growth count", 5],
        ["Growth height", 0.25],
        ...creatureDetails.map((detail): Field => [detail, true]),
      ],
      "Apply back",
    );
    expect(JSON.stringify(shell)).toContain('"back":{"kind":"spiral shell"');
    view.unmount();

    view = core.render(<CreatureFields region="equipment" />);
    await edit(
      core,
      [
        ["Carried equipment", "survey kit"],
        ["Pack station", 0.52],
        ["Pack hang", -0.3],
        ["Load size", 1.2],
        ["Bag side", "right"],
        ["Pack mount", "back"],
        ["Bag colour", "#416d7a"],
      ],
      "Apply equipment",
    );
    view.unmount();

    view = core.render(<CreatureFields region="clothes" />);
    const dress = await edit(
      core,
      [
        ["Outfit", "warden"],
        ["Badge", "tide"],
        ["Cloth", "#62616e"],
        ["Trim", "#334456"],
        ["Layer count", 2],
        ["Cut size", 1.1],
      ],
      "Apply worn layers",
    );
    expect(JSON.stringify(dress)).toContain('"dress":{"kind":"warden","device":"tide"');
    view.unmount();

    core.render(<CreatureFields region="coat" />);
    const coat: readonly Field[] = [
      ["Hide colour", "#456789"],
      ["Accent", "#a05431"],
      ["Claws and teeth", "#8c7b6d"],
      ["Iris", "#cccc32"],
      ["Pale underside", 0.8],
      ["Dark limb ends", 0.5],
      ["Blend limb tips", true],
      ["Hide texture", "scales"],
      ["Coat family", "pelt"],
      ["Coat density", 1.55],
      ["Coat contrast", 0.62],
      ["Marking pattern", "Bands"],
      ["Marking colour", "#658015"],
      ["Coverage", 0.6],
      ["Spacing", 0.3],
      ["Face marking", "Cheek flashes"],
      ["Flank marking", "Lateral stripe"],
      ["Marking angle", 30],
    ];
    await core.driveAct(
      [
        ...visibleRefs(coat.slice(0, 7).map(field)),
        open("Pattern"),
        ...coat.slice(7, 11).map(field),
        open("Markings"),
        ...coat.slice(11).map(field),
        press("Apply coat and colours"),
      ],
      1,
    );
    await core.drive("Redraw creature coat", "press", undefined, 1);
    for (const family of ["scutes", "plumage", "wet skin"]) {
      const requests = await core.driveAct(
        [
          ...visibleRefs([open("Pattern")]),
          field(["Coat family", family]),
          press("Apply coat and colours"),
        ],
        1,
      );
      expect(JSON.stringify(requests)).toContain(JSON.stringify({ family }).slice(1, -1));
    }
  } finally {
    core.session.dispose();
    cleanup();
  }
}, 40000);

test("adult anatomy, appearance, styling and wardrobe draft through their named controls", async () => {
  const body = await adultBody();
  const params = {
    ...tintSkin(seededHumanAdult(body, 491, "neutral", "Natural"), "#795445"),
    faceMarks: [faceMark("Scar", 8)],
  };
  if (!isJson(params))
    throw new Error("The adult fixture needs serializable measurements and marks.");
  const doc = generatedCharacter(character("human-42").id, humanAdultGenerator(body), params);
  const viewport = viewportFixture();
  const exampleGarment = character("pressure-poncho").parts.find(
    ({ features }) => features["figure.mantle"],
  );
  if (!exampleGarment) throw new Error("The outfit fixture needs a garment.");
  vi.spyOn(viewport, "cut").mockReturnValue({
    ...exampleGarment,
    parent: doc.parts[0]?.id ?? null,
  });
  const core = await coreFixture(doc, viewport);
  vi.spyOn(core.editor, "humanBody").mockReturnValue(body);
  try {
    let view = core.render(<AdultAnatomy />);
    await core.drive("Stature", "setValue", [1.83], 1);
    await core.driveAct([field(["Region", "Face"]), press("Reroll Face")], 1);
    await core.driveAct(
      [
        field(["Region", "Limbs"]),
        field(["Measurement", "shinLength"]),
        field(["Shin length", 0.27]),
      ],
      1,
    );
    view.unmount();

    view = core.render(<AdultArchetype />);
    await edit(core, [["Archetype", "neutral"]], "Draw archetype");
    view.unmount();

    view = core.render(<AdultAppearance />);
    await core.drive("Skin tone", "setValue", ["#805443"], 1);
    await core.drive("Restore source skin tone", "press", undefined, 1);
    await core.drive("Eye colour", "setValue", ["blue"], 1);
    await core.drive("Facial detail", "setValue", ["Portrait Sunworn"], 1);
    view.unmount();

    view = core.render(<SurfacePanel group="faceMarks" />);
    await core.drive("Face marks", "setOpen", [true]);
    await edit(core, [["New face mark", "Freckles"]], "Add face mark");
    await edit(core, [["Mark kind", "Freckles"]], "Change mark kind");
    await edit(
      core,
      [
        ["Placement", faceMarkKindTable.Scar.places[0]],
        ["Side", "Left"],
        ["Strength", 0.65],
        ["Mark size", 0.5],
        ["Move outwards", 0.18],
        ["Move up", 0.08],
        ["Turn mark (degrees)", 16],
        ["Use custom tone", true],
        ["Mark tone", "#874a57"],
      ],
      "Apply face mark",
    );
    await core.drive("Redraw face mark", "press", undefined, 1);
    await core.drive("Remove face mark", "press", undefined, 1);
    view.unmount();

    view = core.render(<AdultStyling group="face" />);
    await core.drive("Face family", "setValue", ["Soft"], 1);
    await core.drive("Face planes", "setValue", ["Sculpted"], 1);
    await core.drive("Makeup", "setValue", [option(adultStyleOptions.makeup)], 1);
    await core.drive("Start a Studio Rain person", "press", undefined, 1);
    view.unmount();
    view = core.render(<AdultStyling group="hair" />);
    await core.drive("Hairstyle", "setValue", ["Side-swept pixie"], 1);
    await core.drive("Hair colour", "setValue", ["#513f37"], 1);
    await core.driveAct(
      [
        field(["Fringe", option(adultStyleOptions.fringe)]),
        field(["Eyebrows", option(adultStyleOptions.browStyle)]),
        field(["Facial hair", option(adultStyleOptions.facialHair)]),
      ],
      3,
    );
    view.unmount();
    view = core.render(<AdultStyling group="wear" />);
    await core.drive("Clothing", "setValue", ["Shirt and chinos"], 1);
    await core.drive("Cloth tint", "setValue", ["#513f37"], 1);
    const styleChoices = [
      ["Earrings", "earrings"],
      ["Waist bag", "waistBag"],
      ["Hand prop", "handProp"],
      ["Hat", "hat"],
      ["Arm ink", "armInk"],
      ["Eyewear", "eyewear"],
      ["Necklace", "necklace"],
      ["Cloth design", "clothDesign"],
      ["Second piece design", "secondDesign"],
    ] as const;
    await core.driveAct(
      visibleRefs(
        styleChoices.map(([label, key]) => field([label, option(adultStyleOptions[key])])),
      ),
      styleChoices.length,
    );
    const tones = [
      "Hat colour",
      "Second cloth",
      "Pale cloth",
      "Accent piece",
      "Print colour",
      "Leather",
      "Soles",
      "Metal",
    ];
    await core.driveAct(
      tones.map((label) => field([label, "#805f52"])),
      tones.length,
    );
    view.unmount();
    view = core.render(<AdultCast />);
    await core.drive("Character artwork", "setValue", ["Gardener"], 1);
    view.unmount();
    view = core.render(<AdultOutfit />);
    await core.drive("Show base shape", "setChecked", [false], 1);
    view.unmount();

    view = core.render(<BaseOutfit />);
    await core.drive("Base outfit", "setValue", ["Pressure suit"], 1);
    view.unmount();
    view = core.render(<AdultWings />);
    await edit(
      core,
      [
        ["Wing structure", "bat"],
        ["Wing length", 1.2],
        ["Wing colour", "#416d7a"],
      ],
      "Mount paired wings",
    );
    view.unmount();
    view = core.render(<Tailoring />);
    await core.drive("Tailor this outfit", "press", undefined, 1);
    await edit(core, [["Armour set", "Heavy fantasy"]], "Wear armour set");
    await core.drive("Redraw armour set", "press", undefined, 1);
    view.unmount();
    view = core.render(<Garments />);
    await edit(
      core,
      [
        ["Garment cut", "Poncho"],
        ["New fabric colour", "#315c58"],
      ],
      "Cut garment",
    );
    view.unmount();
    const saved = saveLook(doc, "Rain coast");
    core.store.set({
      document: { ...doc, features: { ...doc.features, [outfitLooks.id]: saved } },
    });
    view = core.render(<SavedOutfits />);
    await edit(core, [["New outfit name", "Estuary daywear"]], "Save outfit");
    await edit(core, [["Saved outfit", "Rain coast"]], "Wear outfit");
    await core.drive("Update outfit", "press", undefined, 1);
    view.unmount();

    const styled = chooseAdultStyle(params, { faceFamily: "Studio Rain" });
    if (!doc.generation || !isJson(styled)) throw new Error("The fixture needs a generated adult.");
    core.store.set({ document: { ...doc, generation: { ...doc.generation, params: styled } } });
    view = core.render(<AdultStyling group="hair" />);
    await core.drive("Family hairstyle", "setValue", ["Chosen"], 1);
    view.unmount();

    const cast = chooseAdultStyle(params, { cast: "Gardener" });
    if (!isJson(cast)) throw new Error("The cast fixture needs serializable parameters.");
    core.store.set({ document: { ...doc, generation: { ...doc.generation, params: cast } } });
    core.render(<AdultCast />);
    const [first, second, , fourth] = castOutfits("Gardener");
    if (!first || !second || !fourth) throw new Error("The cast fixture needs outfit choices.");
    await core.drive("Authored top", "setValue", [fourth.castTop], 1);
    await core.drive("Authored bottom", "setValue", [second.castBottom], 1);
    await core.drive("Authored face shape", "setValue", [0.4], 1);
    await core.drive("Authored face colour", "setValue", [0.45], 1);
  } finally {
    core.session.dispose();
    cleanup();
  }
}, 40000);

test("tailored-piece fields, ordering and removal are available to the agent", async () => {
  const body = await adultBody();
  const params = seededHumanAdult(body, 491, "neutral", "Natural");
  const doc = generatedCharacter(character("human-42").id, humanAdultGenerator(body), params);
  const core = await coreFixture(doc);
  const pieces = Object.entries(tailorPieces);
  const view = (kinds: string[]) =>
    core.render(
      <TailoredPieces
        params={{
          ...params,
          style: { ...params.style, tailor: { layers: kinds.map((kind) => tailorLayer(kind)) } },
        }}
      />,
    );
  try {
    for (const [kind, piece] of pieces) {
      const mounted = view([kind]);
      await core.drive("Layer details", "setOpen", [true]);
      const changes = Object.entries(piece.fields).map(([key, spec]) => {
        const value =
          spec.type === "range"
            ? spec.value === spec.min
              ? spec.max
              : spec.min
            : spec.type === "colour"
              ? "#315c58"
              : option(spec.options, spec.value);
        return { key, value, step: field([spec.label, value]) };
      });
      const requests = await core.driveAct(
        visibleRefs(changes.map(({ step }) => step)),
        changes.length,
      );
      for (const [i, { key, value }] of changes.entries()) {
        const request = requests[i];
        expect(JSON.stringify(request)).toContain(JSON.stringify({ [key]: value }).slice(1, -1));
        expect(JSON.stringify(request)).toContain(JSON.stringify({ piece: kind }).slice(1, -1));
      }
      mounted.unmount();
    }
    view(["top", "trousers"]);
    await core.drive("Wear later", "press", undefined, 1);
    await edit(core, [["Tailored layer", "1"]], "Wear earlier");
    await core.drive("Remove piece", "press", undefined, 1);
    await edit(core, [["Piece to add", "belt"]], "Add piece");
    await core.drive("Remove tailored pieces", "press", undefined, 1);
  } finally {
    core.session.dispose();
    cleanup();
  }
}, 65000);

test("the agent's tailored layer choice stays selected for its next act", async () => {
  const body = await adultBody();
  const params = seededHumanAdult(body, 491, "neutral", "Natural");
  const doc = generatedCharacter(character("human-42").id, humanAdultGenerator(body), params);
  const core = await coreFixture(doc);
  try {
    core.render(
      <TailoredPieces
        params={{
          ...params,
          style: {
            ...params.style,
            tailor: { layers: [tailorLayer("trousers"), tailorLayer("top")] },
          },
        }}
      />,
    );
    await core.driveAct([field(["Tailored layer", "1"]), open("Layer details")], 0);
    expect(screen.getByRole("combobox", { name: "Tailored layer" }).textContent).toBe(
      "2. Top or jacket",
    );
    const [request] = await core.driveAct([field(["Neckline", "v"])], 1);
    expect(JSON.stringify(request)).toContain('"piece":"top"');
    expect(JSON.stringify(request)).toContain('"neck":"v"');
  } finally {
    core.session.dispose();
    cleanup();
  }
}, 20000);

test("hybrid references, variation settings and file choices are reachable for the agent", async () => {
  const core = await coreFixture(character("lantern-grazer"));
  core.registry.register(collaborationCommands);
  vi.stubGlobal(
    "URL",
    class extends URL {
      static override revokeObjectURL() {}
    },
  );
  try {
    const variation = core.registry.read().find(({ id }) => id === "draw-variation");
    if (!variation) throw new Error("Missing variation command.");
    const settings = core.editor.variation.current();
    if (!settings) throw new Error("Missing variation settings.");
    settings.references.push({
      id: "marsh-study",
      name: "Marsh study",
      pictureRole: "Body silhouette",
      digest: "0".repeat(64),
      url: "blob:study",
    });
    const view = core.render(
      <>
        <VariationSettings />
        {collaborationCommands
          .filter(({ id }) => id === "draw-variation")
          .map((command) => (
            <PartCommandButton key={command.id} command={command} />
          ))}
        <SteeringChat />
        <ReferencePictures />
        <EditablePlanCopy />
      </>,
    );
    await core.drive("Reference role", "setValue", ["Garment"]);
    await core.drive("Role for Marsh study", "setValue", ["Face"]);
    expect(settings.references[0]?.pictureRole).toBe("Face");
    await core.drive("Remove Marsh study", "press");
    expect(settings.references).toHaveLength(0);
    expect(
      createAgent()
        .snapshot()
        .map(({ label }) => label),
    ).toContain("Add visual references…");
    await core.driveAct(
      [
        open("Variation decks"),
        field(["Random choices", "mood = calm | wary"]),
        field(["Variation range", "radical"]),
        press("Draw variation"),
      ],
      0,
    );
    const direction = settings.direction;
    const cue = direction?.cues[0];
    const deck = direction?.decks[0];
    if (!cue || !deck) throw new Error("The direction should have cues and the new deck.");
    await core.drive("Pin " + cue, "setChecked", [true]);
    await core.drive(`Pin ${deck.label} = ${deck.value}`, "setChecked", [true]);
    const code = settings.code;
    await core.driveAct([open("Direction code tools"), press("Clear direction")], 0);
    await core.driveAct(
      [...visibleRefs([field(["Direction code", code])]), press("Replay direction")],
      0,
    );
    expect(settings.direction?.seed).toBe(direction.seed);

    await core.drive("Ask agent", "press");
    expect(core.store.read().chatOpen).toBe(true);
    await waitFor(() =>
      expect(screen.getByLabelText<HTMLTextAreaElement>("Steering message").value).toMatch(
        /^Explore a variation/,
      ),
    );
    expect(screen.getByRole("heading", { name: "Variation brief" })).toBeDefined();
    await act(async () => {
      screen
        .getByRole("button", { name: "Pair an agent" })
        .dispatchEvent(core.personEvent("click"));
    });
    expect(core.store.read().accessRequested).toBe(true);
    view.unmount();

    core.store.switchStage("refine");
    core.render(
      <>
        <FamilyPanels />
        <SelectionActions />
        <PortraitTools />
      </>,
    );
    await core.driveAct(
      [
        { ref: "Selected part actions", action: "setOpen", args: [true] },
        { ref: "Selected part actions", action: "press", args: ["Cut garment here"] },
      ],
      0,
    );
    expect(core.store.read().inspectorSection?.id).toBe("family-garments");
  } finally {
    vi.unstubAllGlobals();
    core.session.dispose();
    cleanup();
  }
}, 17000);

test("cut width, fabric and order on an existing garment are staged in the same act", async () => {
  const core = await coreFixture(character("pressure-poncho"));
  try {
    core.render(<GarmentLayers />);
    await edit(
      core,
      [
        ["Visibility", "Hide"],
        ["Layer order", 4],
        ["Overdye", "#89664f"],
      ],
      "Apply layer",
    );
    await core.driveAct(
      [
        open("Garment shape"),
        field(["Fabric colour", "#75534c"]),
        field(["Drop (m)", 0.45]),
        field(["Flare", 1.28]),
        field(["Folds", 8]),
        field(["Front opening (degrees)", 46]),
        field(["Arm access", "Open sides"]),
        field(["Finish", "canvas"]),
        press("Adjust cut"),
      ],
      1,
    );
  } finally {
    core.session.dispose();
    cleanup();
  }
});

test("portrait depth strength is a document request and the file chooser is reachable", async () => {
  const doc = character("fitted-portrait");
  const viewport = viewportFixture();
  const image = document.createElement("canvas");
  vi.spyOn(viewport, "portraitGuide").mockReturnValue({
    image,
    pick: () => [0, 0, 0],
  });
  const core = await coreFixture(doc, viewport);
  core.store.set({ selection: "p-head-and-neck" });
  try {
    core.render(<PortraitTools />);
    await core.drive("Open Portrait workbench", "press");
    await core.drive("Portrait tool", "setValue", ["depth"]);
    expect(
      createAgent()
        .snapshot()
        .map(({ label }) => label),
    ).toContain("Choose grayscale depth map…");
    const mix = screen.getByLabelText<HTMLInputElement>("Depth strength");
    const requests = await edit(core, [["Depth strength", 0.4]], "Adjust portrait depth");
    expect(JSON.stringify(requests)).toContain('"mix":0.4');
    expect(mix.value).toBe("0.4");
  } finally {
    core.session.dispose();
    cleanup();
  }
});

test("an agent can place facial landmarks and trace a side photo the person loaded", async () => {
  const viewport = viewportFixture();
  const image = document.createElement("canvas");
  vi.spyOn(viewport, "portraitGuide").mockReturnValue({
    image,
    pick: (u, v) => [(u - 0.5) * 1.5, (0.5 - v) * 1.5, 0.1],
  });
  const core = await coreFixture(character("fitted-portrait"), viewport);
  core.store.set({ selection: "p-head-and-neck" });
  const canvas = vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  vi.stubGlobal("createImageBitmap", async () => ({ width: 64, height: 64, close() {} }));
  async function importPicture(label: string) {
    const input = screen.getByLabelText<HTMLInputElement>(label, { selector: "input" });
    Object.defineProperty(input, "files", {
      value: [new File([], "estuary-study.png", { type: "image/png" })],
    });
    await act(async () => {
      input.dispatchEvent(core.personEvent("change"));
    });
  }
  function marks(ref: string, points: readonly (readonly [number, number])[]) {
    return points.map(([x, y]) => ({ ref, action: "mark", args: [x, y] }));
  }
  try {
    core.render(<PortraitTools />);
    await core.drive("Open Portrait workbench", "press");
    await core.drive("Portrait tool", "setValue", ["landmarks"]);
    await importPicture("Portrait");
    const points = [
      [0.3, 0.35],
      [0.7, 0.35],
      [0.5, 0.65],
    ] as const;
    const match = await core.driveAct(
      [
        ...marks("Model face marks", points),
        ...marks("Portrait marks", points),
        press("Undo portrait mark"),
        ...marks("Portrait marks", [[0.5, 0.62]]),
        press("Match facial landmarks"),
      ],
      1,
    );
    expect(JSON.stringify(match)).toContain("figure.front-fit");

    await core.drive("Portrait tool", "setValue", ["profile"]);
    await importPicture("Side portrait");
    const profile = await core.driveAct(
      [
        field(["Facing", "left"]),
        ...marks("Side portrait marks", [
          [0.52, 0.21],
          [0.42, 0.39],
          [0.49, 0.59],
          [0.51, 0.76],
        ]),
        press("Trace side portrait"),
      ],
      1,
    );
    expect(JSON.stringify(profile)).toContain("figure.profile-fit");
    await core.drive("Close portrait workbench", "press");
  } finally {
    canvas.mockRestore();
    vi.unstubAllGlobals();
    core.session.dispose();
    cleanup();
  }
});

test("an agent can trace a skirt outline and its marks stay on the pattern", async () => {
  const core = await coreFixture(character("festival-wardrobe"));
  const skirt = core.store.read().document?.parts.find(({ label }) => label === "skirt");
  if (!skirt) throw new Error("The fixture needs a fitted skirt.");
  core.store.set({ selection: skirt.id });
  const canvas = vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  try {
    core.render(<GarmentLayers />);
    const cut: readonly Field[] = [
      ["Pleats", 8],
      ["Pleat depth", 0.2],
      ["Waist clearance (mm)", 12],
      ["Bias", 0.12],
      ["Gather", 0.16],
      ["Tiers", 2],
      ["Train (m)", 0.15],
    ];
    await core.driveAct(
      [
        field(["Garment layer", skirt.id]),
        open("Garment shape"),
        ...cut.map(field),
        press("Adjust cut"),
      ],
      1,
    );
    await core.driveAct(
      [
        open("Waist-to-hem tracing"),
        { ref: "Pattern reference marks", action: "mark", args: [0.08, 0.04] },
        { ref: "Pattern reference marks", action: "mark", args: [0.16, 0.04] },
        { ref: "Pattern reference marks", action: "mark", args: [0.17, 0.12] },
        { ref: "Pattern reference marks", action: "mark", args: [0.21, 0.23] },
        { ref: "Pattern reference marks", action: "mark", args: [0.23, 0.3] },
        press("Undo pattern reference mark"),
        press("Apply outline"),
      ],
      1,
    );
    expect(screen.getByText("4 marks")).toBeDefined();
  } finally {
    canvas.mockRestore();
    core.session.dispose();
    cleanup();
  }
});

test("native portrait paint and removal return agent edits", async () => {
  const body = await adultBody();
  const params = seededHumanAdult(body, 491, "neutral", "Natural");
  const generated = generatedCharacter(character("human-42").id, humanAdultGenerator(body), params);
  const head = generated.parts.find(({ slot }) => slot === "head");
  assert.ok(head);
  const digest = `sha256:${"1".repeat(64)}` as const;
  const doc = {
    ...generated,
    parts: generated.parts.map((part) =>
      part === head
        ? { ...part, features: { ...part.features, [figureNativePortrait.id]: { layer: digest } } }
        : part,
    ),
  };
  const core = await coreFixture(doc);
  core.store.set({ selection: head.id });
  vi.spyOn(core.editor, "humanBody").mockReturnValue(body);
  vi.spyOn(core.editor.viewport, "portraitGuide").mockReturnValue({
    image: document.createElement("canvas"),
    pick: () => [0, 0, 0],
  });
  const canvas = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, "getContext");
  assert.ok(canvas);
  Object.defineProperty(HTMLCanvasElement.prototype, "getContext", {
    ...canvas,
    value: () => ({
      clearRect() {},
      drawImage() {},
      beginPath() {},
      arc() {},
      fill() {},
      stroke() {},
      putImageData() {},
      getImageData: () => ({ width: 64, height: 64, data: new Uint8ClampedArray(64 * 64 * 4) }),
    }),
  });
  const blob = vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((done) => {
    const image = new Blob();
    Object.defineProperty(image, "arrayBuffer", {
      value: () => Promise.resolve(new ArrayBuffer(5)),
    });
    done(image);
  });
  vi.stubGlobal("createImageBitmap", async () => ({ width: 64, height: 64, close() {} }));
  try {
    core.render(<PortraitTools />);
    await core.drive("Open Portrait workbench", "press");
    const input = screen.getByLabelText<HTMLInputElement>("Front portrait", { selector: "input" });
    Object.defineProperty(input, "files", {
      value: [new File([], "estuary-portrait.png", { type: "image/png" })],
    });
    await act(async () => {
      input.dispatchEvent(core.personEvent("change"));
    });
    const paint = await core.driveAct(
      [
        ...[
          [0.3, 0.35],
          [0.7, 0.35],
          [0.5, 0.65],
        ].map((args) => ({ ref: "Front portrait marks", action: "mark", args })),
        press("Paint native portrait"),
      ],
      1,
    );
    expect(JSON.stringify(paint)).toContain(figureNativePortrait.id);
    const removal = await core.drive("Remove portrait paint", "press", undefined, 1);
    expect(JSON.stringify(removal)).toContain('"value":null');
    expect(screen.getByText("3 marks")).toBeDefined();
  } finally {
    Object.defineProperty(HTMLCanvasElement.prototype, "getContext", canvas);
    blob.mockRestore();
    vi.unstubAllGlobals();
    core.session.dispose();
    cleanup();
  }
});

test("registered family sections open in their inspector homes", async () => {
  const body = await adultBody();
  const adult = generatedCharacter(
    character("human-42").id,
    humanAdultGenerator(body),
    seededHumanAdult(body, 491, "neutral", "Natural"),
  );
  const creature = generatedCharacter(
    character("creature-42").id,
    creatureGenerator,
    randomCreature(42, "glider", "Natural", "reef"),
  );
  const core = await coreFixture(adult);
  vi.spyOn(core.editor, "humanBody").mockReturnValue(body);
  try {
    core.render(<RegisteredInspector />);
    const opened = new Set<string>();
    const sections = core.panels.read().filter((entry) => entry.id.startsWith("family-"));
    const hybrid = character("lantern-grazer");
    const editable = {
      ...hybrid,
      features: {
        ...hybrid.features,
        [creaturePlan.id]: creaturePlan.json(randomCreature(42, "glider", "Natural", "reef")),
      },
    };
    for (const doc of [adult, creature, editable]) {
      for (const item of sections) {
        if (!("tab" in item) || opened.has(item.id)) continue;
        const stage: Stage = stageTabs.draft.some((entry: InspectorTab) => entry === item.tab)
          ? "draft"
          : "refine";
        const state = {
          ...core.store.read(),
          document: doc,
          stage,
          selection: doc.parts[0]?.id ?? null,
        };
        if (item.visible && !item.visible(state)) continue;
        await act(async () => {
          core.store.set({ ...state, tab: item.tab, inspectorSection: { id: item.id } });
        });
        const section = document.querySelector(`[data-inspector-section="${item.id}"]`);
        expect(section, item.id).toBeTruthy();
        if (item.tier === 3)
          expect(section?.querySelector("button")?.getAttribute("aria-expanded"), item.id).toBe(
            "true",
          );
        opened.add(item.id);
      }
    }
    const panelRegistry = createPanelRegistry();
    panelRegistry.register([...corePanels, ...familyPanels, ...collaborationPanels]);
    for (const [requestedTab, id, item] of Object.values(inspectorHomes)) {
      const panel = panelRegistry.read().find((entry) => entry.id === id);
      assert.ok(panel && "tab" in panel, id);
      const state = [adult, creature, editable]
        .flatMap((document) =>
          [null, ...document.parts.map(({ id }) => id)].flatMap((selection) =>
            stages.map((stage) => ({
              ...core.store.read(),
              stage,
              document,
              selection,
              inspectorSection: { id, ...(item ? { item } : {}) },
            })),
          ),
        )
        .find((state) => visibleInspectorPanels(state, [panel]).length > 0);
      assert.ok(state, `Missing fixture for ${id}`);
      const store = createWindowStore();
      store.set({ document: state.document, selection: state.selection });
      reveal({ state: store.read(), store, editor: null, panels: panelRegistry }, "all", id, item);
      expect(store.read().tab, id).toBe(requestedTab);
      expect(store.read().inspectorSection?.id, id).toBe(id);
      expect(visibleInspectorPanels(store.read(), [panel]), id).toEqual([panel]);
    }
    expect(sections.filter((item) => !opened.has(item.id)).map((item) => item.id)).toEqual([]);
  } finally {
    core.session.dispose();
    cleanup();
  }
});

test.each([
  ["Edit limb group", /right leg 2 thigh/i, "part-creature-limbs", "Pairs", "Leg group 2"],
  ["Edit wing group", /right wing 1/i, "part-creature-wings", "Wing length", "wing group 1"],
  ["Edit head and tail", /^head$/i, "part-creature-head", "Skull", ""],
  ["Edit creature coat", /^body$/i, "family-coat", "Colours", ""],
  ["Cut garment here", /^body$/i, "family-garments", "Garment cut", ""],
  ["Painted edit", /^body$/i, "", "", ""],
] as const)(
  "the %s chip lands on the selected region",
  async (label, match, id, control, group) => {
    const doc = generatedCharacter(character("creature-42").id, creatureGenerator, {
      ...randomCreature(42, "glider", "Natural", "reef"),
      limbs: [limbGroup("leg", 42), limbGroup("leg", 43), limbGroup("wing", 44)].map((limb) => ({
        ...limb,
        side: "both",
        pairs: 1,
      })),
    });
    const part = doc.parts.find(({ label }) => match.test(label));
    assert.ok(part, label);
    const core = await coreFixture(doc);
    core.store.set({ selection: part.id, stage: "refine" });
    try {
      core.render(
        <>
          <RegisteredInspector />
          <SelectionActions />
        </>,
      );
      await core.driveAct(
        [
          open("Selected part actions"),
          { ref: "Selected part actions", action: "press", args: [label] },
        ],
        0,
      );
      if (id) {
        expect(core.store.read().inspectorSection?.id).toBe(id);
        if (group) expect(screen.getByText(new RegExp(group))).toBeDefined();
        expect(
          document.activeElement
            ?.closest("[data-inspector-section]")
            ?.getAttribute("data-inspector-section"),
        ).toBe(id);
        expect(
          createAgent()
            .snapshot()
            .some((entry) => entry.label === control),
        ).toBe(true);
      } else {
        expect(core.store.read().artworkOpen).toBe(true);
        expect(core.store.read().artworkKind).toBe("painted-part");
      }
    } finally {
      core.session.dispose();
      cleanup();
    }
  },
);

test("unchanged creature Apply controls send no edit and display no error", async () => {
  const plan = randomCreature(21);
  const doc = generatedCharacter(character("feline-worker").id, creatureGenerator, {
    ...plan,
    limbs: [...plan.limbs, limbGroup("wing", 21)],
  });
  const core = await coreFixture(doc);
  try {
    const { container } = core.render(
      <>
        {(["plan", "head", "back", "equipment", "clothes", "limbs", "wings", "coat"] as const).map(
          (region) => (
            <CreatureFields key={region} region={region} />
          ),
        )}
      </>,
    );
    for (const group of container.querySelectorAll(
      '[data-creature-section] [data-slot="collapsible-trigger"][aria-expanded="false"]',
    ))
      fireEvent.click(group);
    const buttons = [...container.querySelectorAll("button")].filter((button) =>
      button.textContent.startsWith("Apply "),
    );
    expect(buttons).toHaveLength(8);
    for (const button of buttons) {
      expect(button.getAttribute("title")).toBe("Change an edit value first.");
      expect(
        document.getElementById(button.getAttribute("aria-describedby") ?? "")?.textContent,
      ).toBe("Change an edit value first.");
      fireEvent(button, core.personEvent(createEvent.click(button)));
    }
    expect(core.store.read().banner).toBeNull();
    expect(core.humanCommit).not.toHaveBeenCalled();
  } finally {
    core.session.dispose();
    cleanup();
  }
}, 15000);

test("the inspector names the active scope and edits the selected wing group", async () => {
  const limbs = [
    limbGroup("leg", 42),
    { ...limbGroup("wing", 43), pairs: 1, side: "both", structure: "bat", ribs: 4, length: 1.2 },
    { ...limbGroup("wing", 44), pairs: 1, side: "left", length: 2.0 },
  ] as const;
  const doc = generatedCharacter(character("creature-42").id, creatureGenerator, {
    ...randomCreature(42, "glider", "Natural", "reef"),
    limbs,
  });
  const wing = doc.parts.find(({ slot }) => slot === "left-wing-2");
  assert.ok(wing);
  const first = doc.parts.find(({ slot }) => slot === "left-wing-1");
  const right = doc.parts.find(({ slot }) => slot === "right-wing-1");
  const membrane = doc.parts.find(({ slot }) => slot === "left-wing-1-membrane");
  assert.ok(first && right && membrane);
  expect(selectionOutline(doc, first.id)).toEqual(
    expect.arrayContaining([first.id, right.id, membrane.id]),
  );
  expect(selectionOutline(doc, wing.id)).not.toContain(right.id);
  expect(wingRoot(doc, membrane.id)).toBe(first.id);
  const renamed = {
    ...doc,
    parts: doc.parts.map((part) => (part.id === wing.id ? { ...part, label: "Outer wing" } : part)),
  };
  const core = await coreFixture(renamed);
  vi.spyOn(core.editor.shape, "getSections").mockReturnValue([]);
  try {
    core.store.set({ stage: "draft", tab: "part", selection: wing.id });
    core.render(<RegisteredInspector includeScale />);
    expect(screen.getByText("Your selection")).toBeDefined();
    const nameButton = screen.getByRole("button", {
      name: "Rename selected part",
      description: "Outer wing Part 1 selected",
    });
    expect(nameButton.querySelector("[data-workshop-selection-identity] strong")?.textContent).toBe(
      "Outer wing",
    );
    expect(nameButton.querySelector("[data-workshop-selection-count]")?.textContent).toBe(
      "1 selected",
    );
    expect(nameButton.querySelector("[data-workshop-chevron]")).toBeTruthy();
    fireEvent.click(nameButton);
    expect(screen.getByRole("textbox", { name: "Selected part name" })).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Apply name", description: "Enter a different name." }),
    ).toBeTruthy();
    fireEvent.keyDown(nameButton, { key: "Escape" });
    expect(screen.getAllByRole("slider")[0]).toBe(
      screen.getByRole("slider", { name: "Wing length" }),
    );
    expect(
      screen.getByRole<HTMLInputElement>("slider", { name: "Wing length" }).valueAsNumber,
    ).toBe(2);
    const requests = await edit(core, [["Wing length", 2.5]], "Apply wing details");
    expect(JSON.stringify(requests)).toContain('"length":2.5');
    expect(JSON.stringify(requests)).toContain('"length":1.2');

    fireEvent.click(screen.getByRole("tab", { name: "Scale" }));
    expect(screen.getByText("Whole character")).toBeDefined();
    expect(screen.getByRole("button", { name: "Rename character" }).textContent).toBe(doc.label);
    expect(screen.queryByText("Your selection")).toBeNull();
    fireEvent.click(screen.getByRole("tab", { name: "Body plan" }));
    expect(screen.queryByText("Body controls")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Wings" }));
    expect(screen.getByRole("combobox", { name: "Wing group" }).textContent).toContain(
      "Wing group 1",
    );
    expect(screen.getByRole("slider", { name: "Wing length" })).toBeDefined();
  } finally {
    core.session.dispose();
    cleanup();
  }
});
