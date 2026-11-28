import assert from "node:assert/strict";
import { act, cleanup, screen } from "@testing-library/react";
import { evaluateHuman, humanAdultGenerator, seededHumanAdult } from "@irudd/character/human";
import { expect, test, vi } from "vite-plus/test";
import { isJson } from "@irudd/document";
import { Vector3 } from "three";
import { FittingRoom } from "../../src/renderer/panels/fitting-room.js";
import { useWorkshopWindow } from "../../src/renderer/workshop-context.js";
import { adultBody, character, coreFixture, generatedCharacter } from "./core-fixture.js";

const loaded = vi.hoisted(() => ({ read: vi.fn(), pick: vi.fn() }));
vi.mock("@irudd/character/human/reference", async (load) => ({
  ...(await load<typeof import("@irudd/character/human/reference")>()),
  readFittingFile: loaded.read,
  matchReferenceFeature: (_body: unknown, adult: { human: object }) => ({
    adult: { ...adult, human: { ...adult.human, jaw: 0.3 } },
    requestedMm: 15,
    achievedMm: 12,
    leftMm: 3,
  }),
  proportionChoices: (_body: unknown, _adult: unknown, ids: string[]) =>
    ids.length ? [{ key: "lips", suggested: true, free: true }] : [],
  fitMarkedProportions: (_body: unknown, adult: { human: object }) => ({
    form: { ...adult, human: { ...adult.human, lips: 0.3 } },
    changed: true,
    proportions: [],
    controls: [],
    others: [],
    skinMovedMm: 3,
  }),
  hidePatch: (mask: { hidden: Uint8Array; steps: Uint32Array[]; count: number }) => {
    const index = mask.hidden.indexOf(0);
    mask.hidden[index] = 1;
    mask.steps.push(Uint32Array.of(index));
    mask.count++;
  },
  hideBeyond: (mask: { hidden: Uint8Array; steps: Uint32Array[]; count: number }) => {
    const index = mask.hidden.indexOf(0);
    mask.hidden[index] = 1;
    mask.steps.push(Uint32Array.of(index));
    mask.count++;
  },
}));
vi.mock("../../src/renderer/panels/fitting-viewport.js", () => ({
  referenceViewport: () => ({
    actor: () => ({ regions: {}, hiddenShare: 0 }),
    pick: loaded.pick,
    cameraUp: () => new Vector3(0, 1, 0),
    score: () => ({
      original: { sharedPixels: 10, overlap: 0.8, meanMm: 1 },
      fitted: { sharedPixels: 10, overlap: 0.9, meanMm: 0.5 },
    }),
    dispose: () => {},
    frame: () => {},
    look: () => {},
    markers: () => {},
    setReference: () => {},
    settings: () => {},
  }),
}));

const value = (ref: string, next: string | number) => ({ ref, action: "setValue", args: [next] });
const checked = (ref: string, on: boolean) => ({ ref, action: "setChecked", args: [on] });
const press = (ref: string) => ({ ref, action: "press" });
const fold = (ref: string) => ({ ref, action: "setOpen", args: [true] });
const mark = { ref: "Comparison surface", action: "mark", args: [0.45, 0.5] };

function hits(points: readonly (readonly ["reference" | "human", number, number])[]) {
  loaded.pick.mockReset();
  for (const [side, x, y] of points)
    loaded.pick.mockReturnValueOnce({
      side,
      point: new Vector3(x, y, 0.05),
      face: 0,
      quad: 0,
      latest: true,
    });
}

test("agent alignment, views and staged fit restore fields and apply in one act", async () => {
  const body = await adultBody(),
    params = seededHumanAdult(body, 491, "neutral", "Natural");
  const doc = generatedCharacter(character("human-42").id, humanAdultGenerator(body), params);
  const reference = evaluateHuman(body, { height: 1.47, weight: 0.4, frame: 0.55, muscle: 0.45 });
  const source = {
    name: "Estuary body",
    positions: reference.positions,
    indices: Uint32Array.from(reference.indices),
    credit: "",
    meshes: 1,
  };
  loaded.read.mockResolvedValue(source);
  const core = await coreFixture(doc);
  vi.spyOn(core.api, "referenceModels").mockResolvedValue(["mhr-m1"]);
  vi.spyOn(core.api, "referenceModel").mockResolvedValue(new Uint8Array());
  try {
    core.render(
      <FittingRoom
        opening={{ body, params, doc, base: { documentId: doc.id, revision: 1 } }}
        references={{ source }}
        close={() => {}}
      />,
    );
    await screen.findByRole("combobox", { name: "Model" });
    let amberSeen = false;
    const observer = new MutationObserver((records) => {
      if (
        records.some(
          ({ target }) => target instanceof HTMLElement && target.dataset["state"] === "draft",
        )
      )
        amberSeen = true;
    });
    observer.observe(screen.getByRole("dialog", { name: "Fitting room" }), {
      subtree: true,
      attributes: true,
      attributeFilter: ["data-state"],
    });
    try {
      await core.driveAct(
        [
          value("Reference contains", "head"),
          value("Reference contains", "body"),
          fold("Alignment"),
          value("Source units", "m"),
          value("Up axis", "y"),
          value("Turn to face front", "0"),
          value("Right (mm)", 5),
          value("Up (mm)", 10),
          value("Forward (mm)", -5),
          checked("Set my stature to the reference", false),
          checked("Rest my arms at the reference angle", false),
          value("Region", "trunk"),
          checked("Fit measurements first", false),
        ],
        0,
        10000,
      );
    } finally {
      observer.disconnect();
    }
    expect(amberSeen).toBe(true);
    expect(screen.getByLabelText<HTMLInputElement>("Right (mm)").value).toBe("0");
    expect(document.querySelector('.fitting-room [data-state="draft"]')).toBeNull();
    await core.driveAct(
      [
        value("Comparison view", "overlay"),
        value("Reference opacity", 85),
        value("Comparison view", "wipe"),
        value("Reference coverage", 65),
        value("Comparison view", "deviation"),
        press("Three-quarter"),
        press("Back comparison"),
        press("Front comparison"),
        press("Side comparison"),
        value("Frame", "trunk"),
        checked("Show my original shape", true),
        fold("Distance to the reference"),
        press("Measure this camera view"),
      ],
      0,
      8500,
    );
    await core.driveAct([value("Model", "mhr-m1")], 0, 8500);
    await core.driveAct(
      [value("Region", "trunk"), press("Fit shape"), press("Undo step")],
      0,
      14000,
    );
    expect(screen.getByRole("button", { name: "Apply to character" })).toHaveProperty(
      "disabled",
      true,
    );
    const captured = await core.driveAct(
      [value("Region", "trunk"), press("Fit shape"), press("Apply to character")],
      1,
      14000,
    );
    expect(JSON.stringify(captured)).toMatch(/generation.steer|human.surface-corrections/);
  } finally {
    core.session.dispose();
    cleanup();
  }
}, 45000);

test("agent landmarks, masking, feature fitting and proportions use named tools", async () => {
  const body = await adultBody(),
    params = seededHumanAdult(body, 491, "neutral", "Natural");
  const doc = generatedCharacter(character("human-42").id, humanAdultGenerator(body), params);
  const reference = evaluateHuman(body, {});
  const source = {
    name: "Estuary head",
    positions: reference.positions,
    indices: Uint32Array.from(reference.indices),
    credit: "",
    meshes: 1,
  };
  const core = await coreFixture(doc);
  vi.spyOn(core.api, "referenceModels").mockResolvedValue([]);
  try {
    core.render(
      <FittingRoom
        opening={{ body, params, doc, base: { documentId: doc.id, revision: 1 } }}
        references={{ source, head: true }}
        close={() => {}}
      />,
    );
    await screen.findByRole("button", { name: "Head alignment and masking" });
    await core.drive("Head alignment and masking", "setOpen", [true]);
    const landmarks = [press("Match three landmarks"), mark, mark, mark, mark, mark, mark];
    function setLandmarks() {
      hits([
        ["reference", 0.04, 0.02],
        ["human", 0.04, 0.02],
        ["reference", -0.04, 0.02],
        ["human", -0.04, 0.02],
        ["reference", 0, -0.055],
        ["human", 0, -0.055],
      ]);
    }
    setLandmarks();
    await core.driveAct(
      [
        ...landmarks,
        checked("Refine facial contours", true),
        checked("Keep my eye openings", true),
      ],
      0,
      9000,
    );
    expect(screen.getByText("Match both outer eye corners and the chin.")).toBeDefined();

    hits([
      ["reference", 0, 0],
      ["reference", 0, 0],
    ]);
    await core.driveAct(
      [
        press("Hide parts that are not skin"),
        value("Patch radius (mm)", 20),
        mark,
        press("Undo hide"),
        value("A click hides", "above"),
        mark,
        press("Show everything"),
      ],
      0,
      9000,
    );

    setLandmarks();
    loaded.pick.mockReturnValueOnce({ side: "reference", point: new Vector3(0.02, -0.02, 0.06) });
    loaded.pick.mockReturnValueOnce({
      side: "human",
      point: new Vector3(0.02, -0.02, 0.05),
      face: 0,
      quad: 0,
      latest: true,
    });
    const feature = await core.driveAct(
      [
        ...landmarks,
        press("Match a feature"),
        value("Area around the click (cm)", 8),
        checked("Mirror left and right", true),
        mark,
        mark,
        press("Apply to character"),
      ],
      1,
      12000,
    );
    expect(JSON.stringify(feature)).toContain('"jaw":0.3');

    hits([
      ["reference", -0.03, -0.02],
      ["reference", 0.03, -0.02],
      ["reference", -0.04, -0.02],
      ["reference", 0.04, -0.02],
    ]);
    const proportions = await core.driveAct(
      [
        press("Stop matching features"),
        press("Match proportions"),
        value("Proportion to mark", "mouthWidth"),
        mark,
        mark,
        press("Remove the mark for Mouth width"),
        mark,
        mark,
        checked("lips", false),
        checked("lips", true),
        press("Fit controls to the marks"),
        press("Apply to character"),
      ],
      1,
      11000,
    );
    expect(JSON.stringify(proportions)).toContain('"lips":0.3');
    await core.driveAct([press("Start over"), press("Close fitting room")], 0);
  } finally {
    core.session.dispose();
    cleanup();
  }
}, 45000);

test("an agent can stage transfer from matching neutral and member meshes", async () => {
  const body = await adultBody();
  const params = seededHumanAdult(body, 491, "neutral", "Natural");
  if (!isJson(params)) throw new Error("The fitting fixture needs serializable measurements.");
  const doc = generatedCharacter(character("human-42").id, humanAdultGenerator(body), params);
  const mesh = (name: string, headWidth: number) => {
    const mesh = evaluateHuman(body, { headWidth });
    return {
      name,
      credit: "",
      meshes: 1,
      positions: mesh.positions,
      indices: Uint32Array.from(mesh.indices),
    };
  };
  const core = await coreFixture(doc);
  vi.spyOn(core.api, "referenceModels").mockResolvedValue([]);
  try {
    core.render(
      <FittingRoom
        opening={{ body, params, doc, base: { documentId: doc.id, revision: 1 } }}
        references={{ neutral: mesh("Estuary neutral", 0), source: mesh("Estuary member", 0.55) }}
        close={() => {}}
        family
      />,
    );
    const captured = await core.driveAct(
      [
        checked("Head measurements", false),
        checked("Head measurements", true),
        checked("Fine head layer", false),
        checked("Fine head layer", true),
        press("Transfer head"),
        press("Apply to character"),
      ],
      1,
      60000,
    );
    expect(JSON.stringify(captured)).toContain("human.fine-head");
    await core.driveAct(
      [
        { ref: "Remove fine layer", action: "press" },
        { ref: "Apply to character", action: "press" },
      ],
      1,
    );
    await core.drive("Start over", "press");
  } finally {
    core.session.dispose();
    cleanup();
  }
}, 75000);

test("the person can rebase a staged fitting after an unrelated revision", async () => {
  const body = await adultBody();
  const params = seededHumanAdult(body, 491, "neutral", "Natural");
  const doc = generatedCharacter(character("human-42").id, humanAdultGenerator(body), params);
  const mesh = evaluateHuman(body, { height: 1.55, frame: 0.35 });
  const references = {
    source: {
      name: "Estuary fitting",
      credit: "",
      meshes: 1,
      positions: mesh.positions,
      indices: Uint32Array.from(mesh.indices),
    },
  };
  const opening = { body, params, doc, base: { documentId: doc.id, revision: 1 } };
  const core = await coreFixture(doc);
  vi.spyOn(core.api, "referenceModels").mockResolvedValue([]);
  function Room() {
    const { state } = useWorkshopWindow();
    const currentOpening = {
      ...opening,
      doc: state.document ?? doc,
      base: { ...opening.base, revision: state.inspect?.revision ?? 1 },
    };
    return (
      <FittingRoom
        opening={opening}
        currentOpening={currentOpening}
        references={references}
        close={() => {}}
      />
    );
  }
  try {
    core.render(<Room />);
    await core.driveAct(
      [value("Region", "trunk"), press("Fit shape"), press("Apply to character")],
      1,
      16000,
    );
    const newer = { ...doc, label: "Estuary revision" };
    await act(async () => {
      const inspect = core.store.read().inspect;
      assert.ok(inspect);
      core.store.set({ document: newer, inspect: { ...inspect, revision: 2 } });
    });
    const apply = screen.getByRole("button", { name: "Apply to character" });
    expect(apply).toHaveProperty("disabled", true);
    await act(async () => {
      screen
        .getByRole("button", { name: "Rebase staged fitting" })
        .dispatchEvent(core.personEvent("click"));
    });
    expect(apply).toHaveProperty("disabled", false);
    expect(screen.getByRole("status").textContent).toMatch(/rebased/);
    expect(core.humanCommit).not.toHaveBeenCalled();
  } finally {
    core.session.dispose();
    cleanup();
  }
}, 45000);
