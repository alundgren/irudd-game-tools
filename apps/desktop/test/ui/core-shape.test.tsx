import { mountShape, SculptModeChoices } from "../../src/renderer/panels/shape.js";
import { ShapeSection } from "../../src/renderer/panels/core-registration.js";
import { CommandPalette } from "../../src/renderer/command-palette.js";
import {
  createRegistry,
  familyFeatures,
  figureSweep,
  figurePlateSite,
  figurePlateField,
  humanCorrections,
  requireDeclaredFeatures,
} from "@irudd/document";
import { buildCharacter, clayMaterials, cutGarment } from "@irudd/character";
import { Blob as NodeBlob } from "node:buffer";
import { workshop } from "../../src/renderer/bridge.js";
import { TraceTools } from "../../src/renderer/panels/trace-workbench.js";
import assert from "node:assert/strict";
import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { expect, test, vi } from "vite-plus/test";
import { Matrix4 } from "three";
import { character, viewportFixture, coreFixture } from "./core-fixture.js";

vi.mock(import("../../src/renderer/panels/sheet-tools.js"), async (load) => {
  const real = await load();
  const { panelFromPixels } = await import("@irudd/character/art-fit");
  return {
    ...real,
    quadrants() {
      const size = 256;
      const data = new Uint8ClampedArray(size * size * 4);
      for (let y = size / 8; y < (size * 7) / 8; y++) {
        const row = y / size;
        for (let x = 0; x < size; x++) {
          const middle = Math.abs(x / size - 0.5);
          const head = row < 0.23 && middle < 0.052;
          const torso = row >= 0.23 && row < 0.56 && middle < 0.105;
          const arms =
            row > 0.235 && row < 0.53 && Math.abs(middle - (0.095 + (row - 0.235) * 0.5)) < 0.038;
          const legs = row >= 0.56 && Math.abs(middle - 0.064) < 0.047;
          if (head || torso || arms || legs)
            data.fill(255, (y * size + x) * 4, (y * size + x + 1) * 4);
        }
      }
      const panel = panelFromPixels(data, size);
      const view = () => ({ panel, canvas: document.createElement("canvas") });
      return [view(), view(), view(), view()] as const;
    },
  };
});

test("Trace builds a silhouette, fits a biped, and reads and writes local part maps", async () => {
  const doc = character("feline-worker");
  const part = doc.parts.find(({ paint }) => !!paint);
  assert.ok(part?.paint);
  const core = await coreFixture(doc);
  const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  vi.stubGlobal("createImageBitmap", async () => ({ width: 64, height: 64, close() {} }));
  const create = vi.spyOn(core.editor, "createTracedCharacter").mockResolvedValue("");
  const send = vi.fn<(params: unknown) => void>();
  const region = {
    id: "crest",
    method: "path",
    spine: [
      [0.3, 0.4, 0.4, 0.4, 0.04, 0.03],
      [0.5, 0.7, 0.5, 0.7, 0.02, 0.02],
    ],
  };
  const map = { format: "irudd.trace-map.v1", height: 1.75, regions: [region] };
  const toBlob = vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((callback) => {
    const blob = new NodeBlob([png]);
    callback(Object.assign(new Blob([png]), { arrayBuffer: () => blob.arrayBuffer() }));
  });
  const host = workshop({
    async call(method, params) {
      if (method === "recipient.list")
        return {
          ok: true,
          value: [{ agent: "atlas", name: "Atlas", availability: { state: "ready" } }],
        };
      if (method === "art.put") return { ok: true, value: { stored: { byteLength: png.length } } };
      if (method === "art.request") {
        send(params);
        return { ok: true, value: { artId: "art-fixture" } };
      }
      if (method === "art.get")
        return {
          ok: true,
          value: {
            state: "open",
            submissions: [
              {
                state: "recorded",
                reply: {
                  kind: "trace",
                  traceMap: { ...map, regions: [{ ...region, id: "agent-crest" }] },
                },
              },
            ],
          },
        };
      throw new Error(`Unexpected trace request ${method}.`);
    },
  });
  const bundledImage = vi.spyOn(core.context.api, "bundledImage").mockResolvedValue(png);
  vi.spyOn(core.context.api, "onArt").mockReturnValue(() => {});
  vi.spyOn(core.editor, "traceContext").mockReturnValue({ ...core.context, host });
  async function personPress(name: string) {
    await act(async () => {
      screen.getByRole("button", { name }).dispatchEvent(core.personEvent("click"));
    });
  }
  try {
    act(() => core.store.set({ selection: part.id }));
    core.render(<TraceTools />);
    await core.drive("Trace another region", "press");
    await core.driveAct(
      [
        { ref: "Registered turnaround", action: "setValue", args: [part.paint.atlas] },
        { ref: "Region name", action: "setValue", args: ["Harbour ruff"] },
        { ref: "Subject height (m)", action: "setValue", args: [1.94] },
        { ref: "Destination", action: "setValue", args: ["New character"] },
        ...["Solid hull", "Rounded loft", "Thin membrane"].map((name) => ({
          ref: "Region shape",
          action: "setValue",
          args: [name],
        })),
        { ref: "Matching edges", action: "setValue", args: ["Opposite direction"] },
        { ref: "Region shape", action: "setValue", args: ["Curved centreline"] },
        { ref: "Root radius as % of height", action: "setValue", args: [5.4] },
        { ref: "Undo point", action: "press" },
        { ref: "Clear outlines", action: "press" },
        ...[
          "Fit whole biped",
          "Build from part map",
          "Mark facial landmarks",
          "Match front and profile",
        ].map((name) => ({ ref: "Region shape", action: "setValue", args: [name] })),
        { ref: "Depth influence as % of height", action: "setValue", args: [16] },
        { ref: "Region shape", action: "setValue", args: ["Fit with agent"] },
        { ref: "Workshop agent", action: "setValue", args: ["Atlas"] },
        { ref: "Agent steering", action: "setValue", args: ["Trace the ruff with room to bend."] },
      ],
      0,
    );
    expect(screen.getByLabelText<HTMLTextAreaElement>("Agent steering").value).toBe(
      "Trace the ruff with room to bend.",
    );
    await personPress("Ask agent to fit parts");
    expect((await screen.findByText("1 fitted regions")).getAttribute("data-state")).toBe("draft");
    const sent = send.mock.calls[0]?.[0];
    expect(sent).toMatchObject({
      agent: "atlas",
      brief: {
        direction: "Trace the ruff with room to bend.",
        attachments: [{ role: "front" }, { role: "side" }, { role: "source-sheet" }],
      },
    });
    await core.drive("Region shape", "setValue", ["Build from part map"]);
    const source = JSON.stringify(map);
    const file = Object.assign(
      new File([source], "trace-part-map.json", { type: "application/json" }),
      { text: async () => source },
    );
    const picker = document.querySelector('input[type="file"][accept=".json"]');
    assert.ok(picker instanceof HTMLInputElement);
    fireEvent.change(picker, { target: { files: [file] } });
    expect(await screen.findByRole("button", { name: "Save part map" })).toBeTruthy();
    const saved = vi.fn(() => "blob:trace-map");
    let filename = "";
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      filename = this.download;
    });
    vi.stubGlobal(
      "URL",
      class extends URL {
        static override createObjectURL = saved;
        static override revokeObjectURL() {}
      },
    );
    try {
      await personPress("Save part map");
      expect(saved).toHaveBeenCalledWith(expect.objectContaining({ type: "application/json" }));
      expect(filename).toBe("trace-part-map.json");
    } finally {
      click.mockRestore();
    }
    await personPress("Build traced form");
    await waitFor(() => expect(create).toHaveBeenCalledTimes(1));
    expect(create.mock.calls[0]?.[0].parts).toEqual(
      expect.arrayContaining([expect.objectContaining({ label: "crest" })]),
    );
    await core.drive("Region shape", "setValue", ["Fit whole biped"]);
    await personPress("Build traced form");
    await waitFor(() => expect(create).toHaveBeenCalledTimes(2));
    expect(create.mock.calls[1]?.[0].parts.length).toBeGreaterThan(3);
    await core.drive("Region shape", "setValue", ["Rounded loft"]);
    await core.drive("Destination", "setValue", ["Add to current character"]);
    await personPress("Build traced form");
    await waitFor(() => expect(core.humanCommit).toHaveBeenCalledOnce());
    const [silhouette] = core.humanCommit.mock.calls[0] ?? [];
    expect(JSON.stringify(silhouette)).toContain('"op":"part.add"');
    core.humanCommit.mockClear();
    expect(bundledImage).toHaveBeenCalled();
    await core.drive("Close trace workbench", "press");
    const replacement = doc.assets.find(({ digest }) => digest !== part.paint?.atlas);
    assert.ok(replacement);
    await core.drive("Reuse turnaround", "press");
    await core.driveAct(
      [
        { ref: "Registered turnaround", action: "setValue", args: [replacement.digest] },
        { ref: `Repaint ${part.label}`, action: "setChecked", args: [false] },
        { ref: `Repaint ${part.label}`, action: "setChecked", args: [true] },
        { ref: "Repaint selected regions", action: "press" },
      ],
      1,
    );
    await core.drive("Close trace workbench", "press");
  } finally {
    vi.unstubAllGlobals();
    toBlob.mockRestore();
    core.session.dispose();
    cleanup();
  }
}, 9_000);

test("Face explains a blocked figure selection and stays findable for a creature", async () => {
  const figure = character("figure-42");
  const creature = character("marsh-draw-3");
  const figureBody = figure.parts[0];
  const creatureBody = creature.parts.find(({ label }) => label === "body");
  assert.ok(figureBody && creatureBody);
  const core = await coreFixture(creature);
  const setMode = vi.fn();
  const faceReason = "Select a figure head or traced face.";
  try {
    const figureControls = core.render(
      <SculptModeChoices mode="Select" document={figure} part={figureBody} setMode={setMode} />,
    );
    const face = screen.getByRole("radio", { name: "Face", description: faceReason });
    expect(face.hasAttribute("data-disabled")).toBe(true);
    expect(screen.getByText(faceReason).hidden).toBe(false);
    figureControls.unmount();

    core.store.set({ selection: creatureBody.id, stage: "refine" });
    core.render(
      <SculptModeChoices mode="Select" document={creature} part={creatureBody} setMode={setMode} />,
    );
    expect(screen.queryByRole("radio", { name: "Face" })).toBeNull();
    core.render(
      <CommandPalette
        open
        onClose={() => {}}
        context={{ state: core.store.read(), editor: core.editor, store: core.store }}
        commands={core.registry.read()}
        session={core.session}
      />,
    );
    fireEvent.change(screen.getByRole("combobox", { name: "Search workshop commands" }), {
      target: { value: "Sculpt face" },
    });
    const card = await screen.findByRole("option", { name: /Sculpt face/ });
    expect(card.hasAttribute("data-unavailable")).toBe(true);
    expect(card.textContent).toContain("This character has no figure head or traced face.");
  } finally {
    core.session.dispose();
    cleanup();
  }
});

test("Shape and Scale drive the same edit operations as the workshop panels", async () => {
  const values = (entries: readonly (readonly [string, string | number])[]) =>
    entries.map(([ref, value]) => ({ ref, action: "setValue", args: [value] }));
  const press = (ref: string) => ({ ref, action: "press" });
  const toggle = (ref: string) => ({ ref, action: "setChecked", args: [true] });
  const doc = character("figure-42");
  const donor = character("arched-glider");
  const original = character("marsh-draw-3");
  const hostPart = original.parts[0];
  assert.ok(hostPart);
  const source = buildCharacter(original, { materials: clayMaterials() });
  const garment = cutGarment(source, hostPart.id, "Cape", "#445566");
  source.dispose();
  const imported = requireDeclaredFeatures(
    { ...original, parts: [...original.parts, garment] },
    createRegistry({ features: familyFeatures }),
  );
  const openDonor = vi.fn(async () => ({
    ok: true as const,
    action: "opened" as const,
    document: imported,
    name: "Marsh runner.irudd-character",
    documentId: imported.id,
    label: imported.label,
    revision: 1,
    entries: 0,
    assets: imported.assets.length,
  }));
  const viewport = viewportFixture();
  const canvas = document.createElement("canvas");
  const built = buildCharacter(doc, { materials: clayMaterials() });
  Object.assign(viewport, {
    renderer: { domElement: canvas },
    doc,
    built,
    setLocations: vi.fn(),
    request: vi.fn(),
    shows: () => true,
    height: () => 1.75,
    comparisonImage: () => "data:image/png;base64,",
    partPoint: () => [0, 0, 0],
    project: () => [5, 5],
  });
  const core = await coreFixture(doc, viewport);
  const originalFetch = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("[]"));
  const unused = () => {
    throw new Error("The shape fixture cannot open files.");
  };
  try {
    const ui = core.render(<div id="viewport" />);
    const host = document.querySelector("#viewport");
    assert.ok(host instanceof HTMLDivElement);
    const shape = mountShape(
      {
        get doc() {
          return core.store.read().document;
        },
        get view() {
          return core.store.read().inspect;
        },
        get selection() {
          return core.store.read().selection;
        },
        part: (id) => core.store.read().document?.parts.find((part) => part.id === id),
        api: { bundledImage: unused, openCharacterDonor: openDonor },
        host: { call: unused },
        showBanner: (_kind, status) =>
          core.store.set({
            status,
          }),
        say: () => {},
        selectPart: (part) => core.store.set({ selection: part }),
      },
      host,
      viewport,
      async () => {
        await new Promise((resolve) => setTimeout(resolve, 25));
        return donor;
      },
      () => createRegistry({ features: familyFeatures }),
      (shapeMode) => core.store.set({ shapeMode }),
      core.session,
      () => [{ documentId: donor.id, label: donor.label }],
      () => true,
    );
    Object.assign(core.editor, { shape });
    shape.render();
    ui.unmount();
    core.render(
      <>
        <ShapeSection name="Shape" />
        <ShapeSection name="World scale" />
        <ShapeSection name="Tool" />
        <ShapeSection name="Spine plates" />
        <ShapeSection name="Graft a saved part" />
      </>,
    );
    await core.driveAct(
      [
        ...values([
          ["Shape mode", "Build"],
          ["Build feature", "mass"],
          ["Build multiplier", 1.25],
        ]),
        press("Shape build"),
      ],
      1,
    );
    await core.driveAct([...values([["Target height (m)", 2.1]]), press("Set height")], 1);
    await core.drive("Pin height for comparison", "press");
    expect(screen.getByText(/current character 1.00 times as tall/i)).toBeTruthy();
    act(() => shape.setMode("Pull"));
    await core.driveAct(
      [
        ...values([
          ["Reach (cm)", 20],
          ["Drag direction", "Normal"],
        ]),
        toggle("Mirror across this part"),
      ],
      0,
    );
    act(() => shape.setMode("Draw"));
    await core.driveAct(
      [
        ...values([
          ["Radius (m)", 0.085],
          ["Appendage", "Fin"],
          ["Branch colour", "#765132"],
        ]),
        toggle("Mirror across the character"),
      ],
      0,
    );
    act(() => shape.setMode("Mark"));
    await core.drive("Location name", "setValue", ["Wing guide"]);
    act(() => shape.setMode("Place branch"));
    await core.driveAct(
      [
        ...values([
          ["Placement", "Move branch"],
          ["Branch size (%)", 80],
          ["Turn around", "View axis"],
          ["Turn (degrees)", 40],
          ["Seat inside surface (mm)", 10],
        ]),
        toggle("Match destination height"),
      ],
      0,
    );
    const anchor = doc.parts.find(({ parent }) => parent !== null);
    const receiver = doc.parts.find(({ id }) => id === anchor?.parent);
    assert.ok(anchor && receiver);
    Object.assign(viewport, {
      branchMatrix: () => new Matrix4(),
      viewAxis: () => [0, 0, 1],
      surfaceHit: (x: number) => ({
        id: x < 10 ? anchor.id : receiver.id,
        normal: [0, 0, 1],
        world: [x * 0.02, 0, 0],
      }),
    });
    await act(async () => {
      core.store.set({ selection: anchor.id });
      shape.render();
      for (const clientX of [6, 24]) {
        for (const type of ["pointerdown", "pointerup"])
          canvas.dispatchEvent(
            core.personEvent(
              new PointerEvent(type, { pointerId: 1, isPrimary: true, clientX, bubbles: true }),
            ),
          );
      }
    });
    expect(core.humanCommit).toHaveBeenCalledTimes(1);
    const [command, summary, base] = core.humanCommit.mock.calls[0] ?? [];
    expect(JSON.stringify(command)).toContain(
      JSON.stringify({ op: "part.set", part: anchor.id }).slice(1, -1),
    );
    expect(summary).toBe("Move branch");
    expect(base).toEqual({ documentId: doc.id, revision: 1 });
    core.humanCommit.mockClear();
    const swept = doc.parts.find((part) => part.id === "p-body" && figureSweep.read(part.features));
    assert.ok(swept);
    act(() => {
      core.store.set({ selection: swept.id });
      shape.setMode("Cloth");
    });
    await core.driveAct(
      [
        ...values([
          ["Fold count", 12],
          ["Fold depth", 0.12],
          ["Hem opening", 0.11],
          ["Slit height", 0.6],
        ]),
        press("Drape cloth"),
      ],
      1,
    );
    await core.driveAct(
      [
        ...values([
          ["Field rows", 4],
          ["Field columns", "5"],
          ["Field face", "Right"],
          ["Tips point toward", "first"],
          ["Field colour", "#484137"],
          ["Start along spine", 0.14],
          ["End along spine", 0.86],
          ["Wrap (degrees)", 90],
          ["Plate overlap", 0.14],
          ["Crest height", 0.3],
          ["Plate relief", 1.15],
          ["Plate rows", 4],
          ["Plate columns", 3],
          ["Plate face", "Left"],
          ["Repeated plate width (cm)", 9],
          ["Armour colour", "#837753"],
        ]),
        toggle("Wear plates only with this outfit"),
        press("Grow plate field"),
        press("Repeat plates"),
      ],
      2,
    );
    await core.driveAct(
      [
        { ref: "Source character", action: "setValue", args: [donor.id] },
        { ref: "Source part", action: "setValue", args: [donor.parts[0]?.id ?? ""] },
        { ref: "Attachment", action: "setValue", args: ["Replace part, keep children"] },
        { ref: "Graft branch", action: "press" },
      ],
      1,
    );
    await act(async () => {
      screen
        .getByRole("button", { name: "Use a saved form" })
        .dispatchEvent(core.personEvent("click"));
    });
    expect(openDonor.mock.calls).toEqual([[]]);
    for (const attachment of [
      "Attach above selection",
      "Replace whole branch",
      "Wear in current outfit",
    ]) {
      await core.driveAct(
        [
          ...values([
            ["Source part", imported.parts[0]?.id ?? ""],
            ["Attachment", attachment],
          ]),
          press("Graft branch"),
        ],
        1,
      );
    }
    const [recut] = await core.driveAct(
      [
        ...values([
          ["Source part", garment.id],
          ["Attachment", "Recut garment pattern"],
        ]),
        press("Graft branch"),
      ],
      1,
    );
    expect(JSON.stringify(recut?.command)).toContain('"kind":"Cape"');
    const conductor = character("jointed-conductor");
    const select = (id: string, mode: Parameters<typeof shape.setMode>[0]) =>
      act(() => {
        core.store.set({
          document: {
            ...doc,
            parts: conductor.parts,
            features: {
              ...doc.features,
              [humanCorrections.id]: humanCorrections.json({ controls: [[1, 0, 2, 0]] }),
            },
          },
          selection: id,
        });
        shape.setMode(mode);
      });
    select("p-head-and-neck", "Face");
    await core.driveAct(
      [
        { ref: "Face feature", action: "setValue", args: ["jaw"] },
        { ref: "Face multiplier", action: "setValue", args: [1.13] },
        { ref: "Shape face", action: "press" },
      ],
      1,
    );
    select("p-skirt", "Cloth");
    await core.driveAct(
      [
        { ref: "Fold count", action: "setValue", args: [6] },
        { ref: "Hem flare", action: "setValue", args: [1.45] },
        { ref: "Shape cloth", action: "press" },
      ],
      1,
    );
    select("p-festival-shoulder-cape", "Cage");
    await core.driveAct(
      [
        { ref: "Face number", action: "setValue", args: [1] },
        { ref: "Face operation", action: "setValue", args: ["Extrude"] },
        { ref: "Tunnel to face", action: "setValue", args: [2] },
        { ref: "Face amount", action: "setValue", args: [0.17] },
        { ref: "Edit cage face", action: "press" },
      ],
      1,
    );
    select("p-head-and-neck", "Sculpt skin");
    await core.driveAct(
      [
        { ref: "Reach (cm)", action: "setValue", args: [5] },
        { ref: "Drag direction", action: "setValue", args: ["Soften corrections"] },
        { ref: "Remove surface corrections", action: "press" },
      ],
      1,
    );
    const plates = character("moraine-highcrest");
    const tip = plates.parts.find((part) => figurePlateSite.read(part.features));
    const carrier = plates.parts.find((part) => figurePlateField.read(part.features));
    assert.ok(tip);
    assert.ok(carrier);
    act(() => {
      core.store.set({ document: { ...doc, parts: plates.parts }, selection: tip.id });
      shape.setMode("Select");
    });
    await core.drive("Reroll this tip and pin it", "press", undefined, 1);
    const site = figurePlateSite.read(tip.features);
    assert.ok(site);
    const pinned = {
      ...tip,
      features: {
        ...tip.features,
        [figurePlateSite.id]: figurePlateSite.json({ ...site, tipSeed: 17 }),
      },
    };
    act(() => {
      core.store.set({
        document: {
          ...doc,
          parts: plates.parts.map((part) => (part.id === pinned.id ? pinned : part)),
        },
      });
      shape.render();
    });
    await core.drive("Unpin this tip", "press", undefined, 1);
    act(() => {
      core.store.set({ selection: carrier.id });
      shape.render();
    });
    for (const action of [
      "Update plate field",
      "Refit to spine",
      "Reroll field tips",
      "Reroll layout",
    ])
      await core.drive(action, "press", undefined, 1);
  } finally {
    built.dispose();
    originalFetch.mockRestore();
    core.session.dispose();
    cleanup();
  }
}, 30_000);
