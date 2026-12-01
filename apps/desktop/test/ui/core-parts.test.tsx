import { figureEyes, figureHand, figureGroom, figurePiece, outfitWear } from "@irudd/document";
import { addDetail, buildCharacter, clayMaterials } from "@irudd/character";
import {
  Matrix3,
  Mesh,
  PerspectiveCamera,
  Quaternion,
  Raycaster,
  Triangle,
  Vector3,
  type Object3D,
} from "three";
import { creatureGenerator, randomCreature } from "@irudd/character/creature";
import {
  Outliner,
  PartBuild,
  PartCommandButton,
  PartNudge,
  PartTransform,
  SelectionActions,
} from "../../src/renderer/panels/core-parts.js";
import { SurfacePanel } from "../../src/renderer/panels/core-surface.js";
import { familyCommands } from "../../src/renderer/panels/family-registration.js";
import { ActionButton } from "../../src/renderer/ui/controls.js";
import { HandsOff } from "../../src/renderer/panels/agent-presence.js";
import { ActionDeck } from "../../src/renderer/action-deck.js";
import { useWorkshopWindow } from "../../src/renderer/workshop-context.js";
import assert from "node:assert/strict";
import {
  act,
  cleanup,
  createEvent,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { expect, test, vi } from "vite-plus/test";
import { character, generatedCharacter, viewportFixture, coreFixture } from "./core-fixture.js";

function isMesh(object: Object3D | undefined): object is Mesh {
  return object instanceof Mesh;
}

test("the default detail origin lies on the rendered parent surface", () => {
  const parent = { ...addDetail(undefined, "ellipsoid"), position: [0, 0, 0] as const };
  const doc = { ...character("figure-42"), parts: [parent], features: {} };
  const built = buildCharacter(doc, { materials: clayMaterials() });
  const host = built.parts.get(parent.id);
  assert.ok(host && isMesh(host.object));
  const camera = new PerspectiveCamera(48, 1, 0.01, 10);
  camera.position.set(0, 0, 2);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld(true);
  const canvas = document.createElement("canvas");
  canvas.getBoundingClientRect = () => new DOMRect(0, 0, 400, 400);
  built.group.updateMatrixWorld(true);
  const viewport = viewportFixture();
  Object.assign(viewport, { built, camera, renderer: { domElement: canvas } });
  try {
    const hit = new Raycaster(camera.position, new Vector3(0, 0, -1)).intersectObject(
      host.object,
      false,
    )[0];
    assert.ok(hit?.face);
    const detail = viewport.detailAtViewCentre(parent, "ellipsoid");
    expect(
      host.mount.localToWorld(new Vector3(...detail.position)).distanceTo(hit.point),
    ).toBeLessThan(1e-6);
    expect(detail.parent).toBe(parent.id);
    const up = new Vector3(0, 1, 0)
      .applyQuaternion(new Quaternion(...detail.rotation))
      .transformDirection(host.mount.matrixWorld);
    const normal = hit.face.normal
      .clone()
      .applyNormalMatrix(new Matrix3().getNormalMatrix(hit.object.matrixWorld));
    expect(up.dot(normal)).toBeCloseTo(1, 6);
    expect(detail.size[1]).toBeCloseTo(0.24 * Math.max(...parent.size));
    camera.lookAt(0.8, 0, 0);
    camera.updateMatrixWorld(true);
    const edge = viewport.detailAtViewCentre(parent, "ellipsoid");
    const point = host.mount.localToWorld(new Vector3(...edge.position));
    const edgeUp = new Vector3(0, 1, 0)
      .applyQuaternion(new Quaternion(...edge.rotation))
      .transformDirection(host.mount.matrixWorld);
    expect(edgeUp.dot(camera.position.clone().sub(point))).toBeGreaterThan(0);
    const triangles = host.object.geometry.index;
    assert.ok(triangles);
    const triangle = new Triangle();
    const closest = new Vector3();
    let distance = Infinity;
    for (let i = 0; i < triangles.count; i += 3) {
      host.object
        .getVertexPosition(triangles.getX(i), triangle.a)
        .applyMatrix4(host.object.matrixWorld);
      host.object
        .getVertexPosition(triangles.getX(i + 1), triangle.b)
        .applyMatrix4(host.object.matrixWorld);
      host.object
        .getVertexPosition(triangles.getX(i + 2), triangle.c)
        .applyMatrix4(host.object.matrixWorld);
      distance = Math.min(distance, triangle.closestPointToPoint(point, closest).distanceTo(point));
    }
    expect(distance).toBeLessThan(1e-6);
  } finally {
    built.dispose();
  }
});

test("the agent Add part control attaches at the viewport's default contact", async () => {
  const doc = character("arched-glider");
  const parent = doc.parts.find((part) => part.parent === null);
  assert.ok(parent);
  const viewport = viewportFixture();
  const detailAtViewCentre = vi.fn(addDetail);
  Object.assign(viewport, { detailAtViewCentre });
  const core = await coreFixture(doc, viewport);
  try {
    core.store.switchStage("refine");
    core.store.set({ selection: parent.id });
    core.render(<PartBuild />);
    await core.driveAct(
      [
        { ref: "New part shape", action: "setValue", args: ["sweep"] },
        { ref: "Add part", action: "press" },
      ],
      1,
    );
    expect(detailAtViewCentre).toHaveBeenCalledOnce();
    expect(detailAtViewCentre).toHaveBeenCalledWith(parent, "sweep");
  } finally {
    core.session.dispose();
    cleanup();
  }
});

test("Part controls and the Tree route selection and edits through the session", async () => {
  const doc = character("arched-glider");
  const viewport = viewportFixture();
  Object.assign(viewport, { previewAffectedParts: vi.fn() });
  const core = await coreFixture(doc, viewport);
  try {
    const part = doc.parts.find(({ parent }) => parent !== null);
    assert.ok(part);
    const outliner = core.render(<Outliner />);
    await core.drive("Parts", "setValue", [part.id]);
    expect(core.store.read().selection).toBe(part.id);
    await core.drive(`Actions for ${part.label}`, "press");
    await core.drive(`Actions for ${part.label}`, "press", ["Keep shape in AI edits"]);
    expect(core.editor.isProtected(part.id)).toBe(true);
    const row = screen.getByRole("treeitem", { name: part.label });
    expect(row.getAttribute("aria-selected")).toBe("true");
    expect(row.querySelector("[data-workshop-selection-mark]")).toBeTruthy();
    expect(row.querySelector("button")?.tabIndex).toBe(-1);
    outliner.unmount();

    core.store.switchStage("refine");
    const chip = core.render(<SelectionActions />);
    await core.drive("Open nudge controls", "press");
    await core.drive("Keep shape", "press");
    expect(core.editor.isProtected(part.id)).toBe(false);
    await core.drive("Keep shape", "press");
    expect(core.editor.isProtected(part.id)).toBe(true);
    for (const [label, requests] of [
      ["Add a part", 0],
      ["Mirror branch", 1],
      ["Duplicate branch", 1],
      ["Remove branch", 1],
      ["Seat or release", 0],
      ["Choose a graft source", 0],
      ["Pin selection", 0],
    ] as const) {
      await core.driveAct(
        [
          { ref: "Selected part actions", action: "setOpen", args: [true] },
          { ref: "Selected part actions", action: "press", args: [label] },
        ],
        requests,
      );
    }
    expect(core.store.read().viewportPins[0]?.author.kind).toBe("agent");
    chip.unmount();

    const panels = core.render(<PartBuild />);
    for (const action of ["Mirror branch", "Duplicate branch", "Remove branch"])
      await core.drive(action, "press", undefined, 1);
    panels.unmount();

    const nudge = core.render(<PartNudge />);
    await core.drive("Small reroll", "press");
    await core.drive("Reset nudge", "press");
    await core.driveAct(
      [
        { ref: "Nudge operation", action: "setValue", args: ["Move (cm)"] },
        { ref: "Nudge axis", action: "setValue", args: ["Z"] },
        { ref: "Nudge amount", action: "setValue", args: [7] },
        { ref: "Apply nudge", action: "press" },
      ],
      1,
    );
    nudge.unmount();

    core.render(<PartTransform />);
    await core.driveAct(
      [
        ...["X", "Y", "Z"].flatMap((axis) => [
          { ref: `Position ${axis}`, action: "setValue", args: [0.15] },
          { ref: `Turn ${axis}`, action: "setValue", args: [30] },
          { ref: `Size ${axis}`, action: "setValue", args: [0.22] },
        ]),
        { ref: "Apply transform", action: "press" },
      ],
      1,
    );
  } finally {
    core.session.dispose();
    cleanup();
  }
}, 14_000);

test("Hands off stops an act and keeps the nudge values it set", async () => {
  const core = await coreFixture(character("arched-glider"));
  let finish = () => {};
  const held = new Promise<void>((resolve) => {
    finish = resolve;
  });
  try {
    core.render(
      <>
        <PartNudge />
        <ActionButton onClick={() => void core.session.runEdit(() => held, {}, false)}>
          Hold action
        </ActionButton>
      </>,
    );
    const operation = screen.getByRole("combobox", { name: "Nudge operation" });
    const axis = screen.getByRole("combobox", { name: "Nudge axis" });
    const job = core.start([
      { ref: "Nudge operation", action: "setValue", args: ["Turn (degrees)"] },
      { ref: "Nudge axis", action: "setValue", args: ["Z"] },
      { ref: "Hold action", action: "press" },
    ]);
    await waitFor(() => expect(axis.textContent).toBe("Z"), { timeout: 5_000 });
    expect(operation.textContent).toBe("Turn (degrees)");
    act(() => {
      core.session.setHandsOff(true, core.personEvent("click"));
    });
    expect(operation.textContent).toBe("Turn (degrees)");
    expect(axis.textContent).toBe("Z");
    await waitFor(() => {
      const reply = core.responses.find(
        (item) => "requestId" in item && item.requestId === job.requestId,
      );
      assert.ok(reply && "outcome" in reply && !reply.outcome.ok);
      expect(reply.outcome.message).toContain("The person turned on Hands off.");
    });
  } finally {
    finish();
    core.session.dispose();
    cleanup();
  }
}, 10_000);

test("only the person can flip Hands off, which agents cannot see", async () => {
  const core = await coreFixture(character("arched-glider"));
  try {
    core.render(<HandsOff />);
    const toggle = screen.getByRole("switch", { name: "Hands off" });
    expect(toggle.closest("[data-agent-hidden]")).not.toBeNull();
    const job = core.start([{ ref: "Hands off", action: "setChecked", args: [true] }]);
    await waitFor(() => {
      const reply = core.responses.find(
        (item) => "requestId" in item && item.requestId === job.requestId,
      );
      expect(JSON.stringify(reply)).toContain('No component \\"Hands off\\" on the page');
    });
    expect(core.store.read().handsOff).toBe(false);
    act(() => {
      fireEvent(toggle, core.personEvent(createEvent.click(toggle)));
    });
    expect(core.store.read().handsOff).toBe(true);
    expect(toggle.getAttribute("aria-checked")).toBe("true");
  } finally {
    core.session.dispose();
    cleanup();
  }
});

test("surface materials and markings on a figure draft through the bridge", async () => {
  const core = await coreFixture(character("figure-42"));
  try {
    const view = core.render(
      <>
        <SurfacePanel group="partSurface" />
        <SurfacePanel group="surface" />
      </>,
    );
    await core.drive("Material and roles", "setOpen", [true]);
    await core.driveAct(
      [
        { ref: "Part colour", action: "setValue", args: ["#416c81"] },
        { ref: "Surface finish", action: "setValue", args: ["metal"] },
        { ref: "Clothing region", action: "setValue", args: ["accessory"] },
        { ref: "Movement role", action: "setValue", args: ["head"] },
        { ref: "Apply material", action: "press" },
      ],
      1,
    );
    await core.drive("Surface markings", "setOpen", [true]);
    await core.driveAct(
      [
        { ref: "Marking pattern", action: "setValue", args: ["Rosettes"] },
        { ref: "Marking colour", action: "setValue", args: ["#822f4c"] },
        { ref: "Mark spacing", action: "setValue", args: [0.3] },
        { ref: "Coverage", action: "setValue", args: [0.7] },
        { ref: "Mark angle", action: "setValue", args: [30] },
        { ref: "Apply markings", action: "press" },
      ],
      1,
    );
    await core.drive("Redraw markings", "press", undefined, 1);
    await core.drive("Clear markings", "press", undefined, 1);
    await core.drive("Shared skin", "setOpen", [true]);
    await core.drive("Skin tint", "setValue", ["#946755"]);
    await core.drive("Blend softness (mm)", "setValue", [22]);
    await core.drive("Skin texture", "setValue", ["scales"]);
    await core.drive("Join body surfaces", "press", undefined, 1);
    await core.drive("Join shared skin", "press", undefined, 1);
    view.unmount();
  } finally {
    core.session.dispose();
    cleanup();
  }
}, 30_000);

test("a figure's part menu shows commands that apply in the current stage", async () => {
  const core = await coreFixture(character("figure-42"));
  core.registry.register(familyCommands);
  try {
    core.store.switchStage("draft");
    core.render(<SelectionActions />);
    const trigger = screen.getByRole("button", { name: "Selected part actions" });
    fireEvent.click(trigger);
    const menu = await screen.findByRole("menu", { name: "Selected part actions" });
    const labels = () =>
      within(menu)
        .getAllByRole("menuitem")
        .map((item) => item.getAttribute("aria-label"));
    expect(labels()).toEqual([
      "Nudge",
      "Keep shape in AI edits",
      "Add a part",
      "Duplicate branch",
      "Mirror branch",
      "Remove branch",
      "Seat or release",
      "Release seated surface",
      "Choose a graft source",
      "Pin selection",
    ]);
    act(() => core.store.switchStage("refine"));
    expect(labels()).toEqual([
      "Keep shape in AI edits",
      "Add a part",
      "Duplicate branch",
      "Mirror branch",
      "Remove branch",
      "Seat or release",
      "Release seated surface",
      "Choose a graft source",
      "Pin selection",
      "Cut garment here",
      "Painted edit",
    ]);
    expect(
      within(menu)
        .getByRole("menuitem", {
          name: "Release seated surface",
          description: "Seat this surface first.",
        })
        .getAttribute("aria-disabled"),
    ).toBe("true");
  } finally {
    core.session.dispose();
    cleanup();
  }
});

test("deck and selection commands draft on a generated creature", async () => {
  const doc = generatedCharacter(
    character("creature-42").id,
    creatureGenerator,
    randomCreature(42, "glider", "Natural", "reef"),
  );
  const core = await coreFixture(doc);
  function Deck() {
    const context = useWorkshopWindow();
    return (
      <ActionDeck
        runtime={context}
        session={context.session}
        commands={context.registry.read()}
        deckRef={null}
        slot={() => null}
      />
    );
  }
  try {
    core.store.switchStage("draft");
    core.render(
      <>
        <Deck />
        {core.registry
          .read()
          .flatMap((command) =>
            ["start-new", "generate-coat"].includes(command.id)
              ? [<PartCommandButton key={command.id} command={command} />]
              : [],
          )}
        <SelectionActions />
      </>,
    );
    const deck = screen.getByRole("toolbar", { name: "Action deck" });
    expect(deck.querySelectorAll(".shell-deck-move").length).toBeLessThanOrEqual(3);
    expect(deck.querySelectorAll('[data-tone="primary"]')).toHaveLength(1);
    expect(
      screen
        .getByRole("button", { name: "Shuffle scope and strength" })
        .querySelector("[data-workshop-chevron]"),
    ).toBeTruthy();
    const [shuffle] = await core.driveAct(
      [
        { ref: "Shuffle scope and strength", action: "setOpen", args: [true] },
        { ref: "Shuffle scope and strength", action: "press", args: ["Head"] },
        { ref: "Shuffle body", action: "press" },
      ],
      1,
    );
    expect(shuffle?.command).toMatchObject({ summary: "Shuffle head" });
    expect(core.editor.coreChoices.get().scope).toBe("Head");
    await core.drive("Generate coat", "press", undefined, 1);
    await core.drive("Selected part actions", "press");
    await core.drive("Selected part actions", "press", ["Shuffle selected region"], 1);
    await core.drive("New character", "press");
    expect(core.store.read().stage).toBe("start");
  } finally {
    core.session.dispose();
    cleanup();
  }
});

test("agent form values stay in the form for the person's Apply", async () => {
  const core = await coreFixture(character("figure-42"));
  try {
    core.render(<SurfacePanel group="partSurface" />);
    await core.drive("Surface markings", "setOpen", [true]);
    const input = screen.getByLabelText<HTMLInputElement>("Mark spacing");
    const committed = input.value;
    const requests = await core.driveAct(
      [
        { ref: "Mark spacing", action: "setValue", args: [0.37] },
        { ref: "Apply markings", action: "press" },
      ],
      1,
    );
    expect(JSON.stringify(requests)).toContain('"spacing":0.37');
    expect(input.value).not.toBe(committed);
    expect(input.value).toBe("0.37");
    act(() => {
      screen
        .getByRole("button", { name: "Apply markings" })
        .dispatchEvent(core.personEvent("click"));
    });
    await waitFor(() => expect(core.humanCommit).toHaveBeenCalledOnce());
    expect(JSON.stringify(core.humanCommit.mock.calls[0]?.[0])).toContain('"spacing":0.37');
  } finally {
    core.session.dispose();
    cleanup();
  }
});

test("fitted eyes, groom, attachments, hand and seat are agent-editable", async () => {
  const figure = character("figure-42");
  const head = figure.parts.find(({ id }) => id === "p-head");
  assert.ok(head && figurePiece.read(head.features) && figureGroom.read(head.features));
  const accessory = addDetail(head, "ellipsoid");
  const plates = character("moraine-highcrest");
  const doc = { ...figure, parts: [...figure.parts, accessory] };
  const eyes = figureEyes.read(head.features);
  assert.ok(eyes);
  const viewport = viewportFixture();
  Object.assign(viewport, { fitEyes: () => eyes, accessoryAnchor: () => [0.1, 0.2, 0.3] });
  const core = await coreFixture(doc, viewport);
  const fields = (values: ReadonlyArray<readonly [string, string | number]>) =>
    values.map(([ref, value]) => ({ ref, action: "setValue", args: [value] }));
  const press = (ref: string) => ({ ref, action: "press" });
  try {
    act(() => core.store.set({ selection: head.id }));
    const face = core.render(<SurfacePanel group="fit" />);
    await core.drive("Movable eyes", "setOpen", [true]);
    await core.driveAct(
      [
        ...fields([
          ["Iris colour", "#9b7254"],
          ["Opening", 1.02],
          ["Eye width", 1.12],
          ["Spacing", 1.12],
          ["Eye lift", 0.03],
          ["Iris size", 1.15],
          ["Left across", 0.02],
          ["Right across", -0.02],
          ["Left up", 0.01],
          ["Right up", 0.01],
        ]),
        press("Fit eyes"),
        press("Fit from face paint"),
        press("Remove eyes"),
      ],
      3,
    );
    face.unmount();
    const hair = core.render(<SurfacePanel group="fit" />);
    await core.drive("Hair groom", "setOpen", [true]);
    await core.driveAct(
      [
        ...fields([
          ["Hair pattern", "Coils"],
          ["Hair colour", "#41332a"],
          ["Hair length", 0.32],
          ["Hair curl", 0.3],
          ["Gather", 0.31],
          ["Sweep", 0.2],
          ["Volume", 0.2],
          ["Parting", -0.2],
          ["Nape", 0.2],
        ]),
        press("Apply groom"),
        press("Reroll groom"),
        press("Remove groom"),
      ],
      3,
    );
    hair.unmount();
    core.render(<SurfacePanel group="fit" />);
    await core.drive("Rigid accessories", "setOpen", [true]);
    await core.driveAct(
      [
        ...fields([
          ["Pivot piece", accessory.id],
          ["Face clearance (mm)", 4],
        ]),
        { ref: `Attach ${accessory.label}`, action: "setChecked", args: [true] },
        press("Fit accessory"),
        press("Release accessory"),
      ],
      2,
    );
    const hand = figure.parts.find((part) => figureHand.read(part.features));
    assert.ok(hand);
    act(() => core.store.set({ selection: hand.id }));
    await core.drive("Hand", "setOpen", [true]);
    await core.driveAct(
      [
        ...fields([
          ["Fingers", 5],
          ["Finger curl", 0.44],
          ["Finger spread", 0.32],
        ]),
        press("Shape hand"),
      ],
      1,
    );
    const sweep = addDetail(head, "sweep");
    const palm = {
      ...sweep,
      features: { ...sweep.features, [outfitWear.id]: outfitWear.json({ role: "hand" }) },
    };
    Object.assign(viewport, {
      fitHand: () => [
        {
          op: "feature.set",
          part: palm.id,
          feature: figureHand.id,
          value: figureHand.json({ fingers: 4 }),
        },
      ],
    });
    act(() =>
      core.store.set({ document: { ...doc, parts: [...doc.parts, palm] }, selection: palm.id }),
    );
    await core.drive("Hand", "setOpen", [true]);
    await core.drive("Fit palm and fingers", "press", undefined, 1);
    const plate = plates.parts.find(({ id }) => id === "p-breast-keel-plate-1-1");
    assert.ok(plate);
    act(() => core.store.set({ document: { ...doc, parts: plates.parts }, selection: plate.id }));
    await core.drive("Parent attachment", "setOpen", [true]);
    await core.driveAct(
      [
        ...fields([
          ["Seat depth (mm)", 10],
          ["Cage face", 2],
        ]),
        press("Seat surface"),
        press("Release surface"),
      ],
      2,
    );
    const chip = core.render(<SelectionActions />);
    for (const label of ["Reroll this tip", "Release seated surface"]) {
      await core.driveAct(
        [
          { ref: "Selected part actions", action: "setOpen", args: [true] },
          { ref: "Selected part actions", action: "press", args: [label] },
        ],
        1,
      );
    }
    chip.unmount();
    const conductor = character("jointed-conductor");
    const guide = conductor.parts.find(({ id }) => id === "p-left-back-fringe");
    assert.ok(guide);
    act(() =>
      core.store.set({ document: { ...doc, parts: conductor.parts }, selection: guide.id }),
    );
    core.render(<SurfacePanel group="fit" />);
    await core.drive("Guide strands", "setOpen", [true]);
    await core.driveAct(
      [
        ...fields([
          ["Strand count", 43],
          ["Wave", 0.36],
          ["Fall", 0.35],
          ["Grey fraction", 0.18],
        ]),
        { ref: `Grow along ${guide.label}`, action: "setChecked", args: [true] },
        { ref: "Root strands", action: "setChecked", args: [false] },
        press("Grow strands"),
        press("Reroll strands"),
        press("Restore guide"),
      ],
      3,
    );
  } finally {
    core.session.dispose();
    cleanup();
  }
}, 30_000);
