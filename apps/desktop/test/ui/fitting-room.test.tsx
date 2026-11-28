import { cleanup, screen } from "@testing-library/react";
import { evaluateHuman, humanAdultGenerator, seededHumanAdult } from "@irudd/character/human";
import { expect, test, vi } from "vite-plus/test";
import { isJson } from "@irudd/document";
import { FitReferenceTools } from "../../src/renderer/panels/reference-tools.js";
import { FittingRoom } from "../../src/renderer/panels/fitting-room.js";
import { adultBody, character, coreFixture, generatedCharacter } from "./core-fixture.js";

const loaded = vi.hoisted(() => ({ read: vi.fn() }));
vi.mock("@irudd/character/human/reference", async (load) => ({
  ...(await load<typeof import("@irudd/character/human/reference")>()),
  readFittingFile: loaded.read,
}));
vi.mock("../../src/renderer/panels/fitting-viewport.js", () => ({
  referenceViewport: () => ({
    actor: () => ({ regions: {}, hiddenShare: 0 }),
    dispose: () => {},
    frame: () => {},
    look: () => {},
    markers: () => {},
    setReference: () => {},
    settings: () => {},
  }),
}));

test("a staged fit becomes one agent document request when Apply is pressed", async () => {
  const body = await adultBody();
  const adult = generatedCharacter(
    character("human-42").id,
    humanAdultGenerator(body),
    seededHumanAdult(body, 491, "neutral", "Natural"),
  );
  const reference = evaluateHuman(body, { height: 1.47, weight: 0.4, frame: 0.55, muscle: 0.45 });
  loaded.read.mockResolvedValue({
    positions: reference.positions,
    indices: Uint32Array.from(reference.indices),
    credit: "",
    meshes: 1,
  });
  const core = await coreFixture(adult);
  vi.spyOn(core.editor, "humanBody").mockReturnValue(body);
  vi.spyOn(core.api, "referenceModels").mockResolvedValue(["mhr-m1"]);
  vi.spyOn(core.api, "referenceModel").mockResolvedValue(new Uint8Array());
  try {
    core.render(<FitReferenceTools />);
    await core.drive("Open Fitting room", "press");
    await core.driveAct([{ ref: "Model", action: "setValue", args: ["mhr-m1"] }], 0, 6500);
    await core.drive("Comparison view", "setValue", ["overlay"]);
    await core.drive("Reference opacity", "setValue", [85]);
    await core.drive("Comparison view", "setValue", ["wipe"]);
    await core.drive("Reference coverage", "setValue", [65]);
    await core.drive("Comparison view", "setValue", ["deviation"]);
    await core.drive("Three-quarter", "press");
    await core.drive("Back", "press");
    await core.drive("Front", "press");
    await core.drive("Frame", "setValue", ["trunk"]);
    await core.drive("Side", "press");
    await core.drive("Show my original shape", "setChecked", [true]);
    await core.drive("Show my original shape", "setChecked", [false]);
    await core.drive("Region", "setValue", ["trunk"]);
    await core.driveAct([{ ref: "Fit shape", action: "press" }], 0, 6500);
    expect(screen.getByRole("button", { name: "Apply to character" })).not.toHaveProperty(
      "disabled",
      true,
    );
    await core.drive("Undo step", "press");
    expect(screen.getByRole("button", { name: "Apply to character" })).toHaveProperty(
      "disabled",
      true,
    );
    const captured = await core.driveAct(
      [
        { ref: "Fit shape", action: "press" },
        { ref: "Apply to character", action: "press" },
      ],
      1,
      6500,
    );
    expect(JSON.stringify(captured)).toMatch(/generation.steer|human.surface-corrections/);
    await core.drive("Close fitting room", "press");
  } finally {
    core.session.dispose();
    cleanup();
  }
}, 30000);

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
    await core.drive("Fine head layer", "setChecked", [false]);
    await core.drive("Fine head layer", "setChecked", [true]);
    await core.driveAct([{ ref: "Transfer head", action: "press" }], 0, 23000);
    expect(screen.getByRole("status").textContent).toContain("Apply to keep it");
    const captured = await core.driveAct([{ ref: "Apply to character", action: "press" }], 1);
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
}, 35000);
