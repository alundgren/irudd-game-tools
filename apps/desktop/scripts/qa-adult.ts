import {
  currentCharacter,
  choose,
  createHuman,
  partItems,
  press,
  section,
  selectPart,
  tab,
} from "./core-controls.js";
import { launchEditor, type Running } from "./editor-session.js";
import assert from "node:assert/strict";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { type Page } from "@playwright/test";
import { readProvenance } from "@irudd/character";
import { humanSlot } from "@irudd/character/human";
import { BaseSlot, decodeWith, transportOffset } from "@irudd/document";
import { connect, type WorkshopClient } from "@irudd/workshop/client";
import { verifyWardrobe } from "./wardrobe-check.js";
import { verifyHumanEditing } from "./human-edit-check.js";
import { appEnvironment } from "./electron.js";

const { values } = parseArgs({
  options: {
    keep: { type: "boolean" },
    hidden: { type: "boolean" },
    out: { type: "string" },
    executable: { type: "string" },
  },
  args: process.argv.slice(2).filter((arg) => arg !== "--"),
});
const keep = values.keep === true;
const outDir = values.out
  ? resolve(values.out)
  : mkdtempSync(join(tmpdir(), "irudd-adult-output-"));
const scratch = mkdtempSync(join(tmpdir(), "irudd-desktop-adult-"));
const projectDir = join(scratch, "project");
const userData = join(scratch, "user-data");
const stateDir = join(scratch, "state");
if (!values.executable) throw new Error("Give the packaged app with --executable.");
const executable = resolve(values.executable);
const results: { step: string; ms: number; detail?: string }[] = [];
const problems: string[] = [];
const presets = ["clay", "full", "game"] as const;

async function step<T>(name: string, run: () => Promise<T>): Promise<T> {
  const started = performance.now();
  try {
    const value = await run();
    results.push({ step: name, ms: Math.round(performance.now() - started) });
    console.log(`ok   ${name} (${Math.round(performance.now() - started)} ms)`);
    return value;
  } catch (error) {
    console.log(`FAIL ${name}: ${error instanceof Error ? error.message : String(error)}`);
    const page = app?.page;
    if (page)
      for (const id of ["status", "banner", "proposals", "history"])
        console.log(
          `  #${id}: ${((await page.textContent(`#${id}`).catch(() => "")) ?? "").slice(0, 400)}`,
        );
    throw error;
  }
}

const launch = () =>
  launchEditor(
    executable,
    ["--project", projectDir, "--create"],
    userData,
    appEnvironment({ IRUDD_STATE_DIR: stateDir }),
    problems,
    undefined,
    !values.hidden,
  );

async function waitRevision(page: Page, at: number): Promise<void> {
  await page.waitForFunction(
    (n) =>
      new RegExp(`revision ${n}\\b`).test(
        document.querySelector('[aria-label="Character revision"]')?.textContent ?? "",
      ),
    at,
    { timeout: 30_000 },
  );
}

async function exportAt(page: Page, preset: string): Promise<string> {
  const exportsDir = join(projectDir, "exports");
  const before = new Set(existsSync(exportsDir) ? readdirSync(exportsDir) : []);
  await tab(page, "Export");
  await section(page, "Game export");
  await choose(page, "Export preset", preset.charAt(0).toUpperCase() + preset.slice(1));
  await press(page, "Export GLB");
  await page.waitForFunction(
    () =>
      /Exported|Export failed/.test(document.querySelector("#status")?.textContent ?? "") ||
      !!document.querySelector("[data-workshop-banner=error]:not([hidden])"),
    undefined,
    { timeout: 180_000 },
  );
  const banner = await page.locator("[data-workshop-banner=error]:not([hidden])").count();
  if (banner)
    throw new Error((await page.textContent("[data-workshop-banner]")) ?? "Export failed.");
  const added = readdirSync(exportsDir).filter((f) => !before.has(f));
  assert.equal(added.length, 1, `one new ${preset} export`);
  return join(exportsDir, added[0] ?? "");
}

function binaryChunk(bytes: Buffer): Buffer {
  const jsonLength = bytes.readUInt32LE(12);
  const at = 20 + jsonLength;
  return bytes.subarray(at + 8, at + 8 + bytes.readUInt32LE(at));
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

interface AdultPart {
  readonly id: string;
  readonly label: string;
  readonly slot: unknown;
  readonly position: ReadonlyArray<number>;
}

function adultOf(doc: unknown): {
  readonly parts: ReadonlyArray<AdultPart>;
  readonly params: Record<string, unknown>;
  readonly human: Record<string, unknown>;
  readonly base: (slot: unknown) => BaseSlot;
} {
  if (!isRecord(doc) || !Array.isArray(doc["parts"])) throw new Error("Not a document.");
  const parts = doc["parts"].filter(isRecord).map((p) => ({
    id: String(p["id"]),
    label: String(p["label"]),
    slot: p["slot"],
    position: Array.isArray(p["position"]) ? p["position"].map(Number) : [],
  }));
  const generation = doc["generation"];
  const params = isRecord(generation) ? generation["params"] : undefined;
  if (!isRecord(params) || !isRecord(params["human"]))
    throw new Error("The document carries no adult parameters.");
  const base = isRecord(generation) ? generation["base"] : undefined;
  const slots =
    isRecord(base) && Array.isArray(base["slots"]) ? base["slots"].filter(isRecord) : [];
  return {
    parts,
    params,
    human: params["human"],
    base(slot) {
      const read = decodeWith(
        BaseSlot,
        slots.find((b) => b["slot"] === slot),
      );
      if (!read.ok) throw new Error(`No base slot ${String(slot)}.`);
      return read.value;
    },
  };
}

let agent: WorkshopClient | undefined;
let app: Running | undefined;
try {
  const running = (app = await step("launch the packaged app on a new project", launch));
  const { page } = running;
  const capture = values.hidden ? running.capture.bind(running) : undefined;
  await step("start the adult from seed 491", async () => {
    await createHuman(page, 491);
    await waitRevision(page, 1);
    await tab(page, "Refine");
    await partItems(page).first().waitFor({ state: "attached" });
    assert.equal(await partItems(page).count(), 52, "52 editable body regions");
    assert.equal(
      await page.locator("[data-workshop-banner=error]:not([hidden])").count(),
      0,
      "no error banner",
    );
  });
  await step("pair an agent and connect it", async () => {
    await page.getByRole("button", { name: /Workshop presence and access/ }).click();
    await press(page, "Other agents (advanced)");
    await page.getByRole("textbox", { name: "Agent ID" }).fill("qa-agent");
    await press(page, "Pair");
    await page.getByRole("status").filter({ hasText: "Paired qa-agent" }).waitFor();
    const hosts = join(stateDir, "hosts");
    const credential = readdirSync(hosts)
      .map((key) => join(hosts, key, "agents", "qa-agent.json"))
      .find((candidate) => existsSync(candidate));
    assert.ok(credential, "the pairing wrote a credential file");
    agent = await connect({
      credential: { role: "agent", file: credential },
      client: { name: "desktop-adult-qa", version: "1" },
      stateDir,
    });
  });

  await page.keyboard.press("Escape");
  const documentId = await currentCharacter(page);
  const head = async () => {
    assert.ok(agent);
    return adultOf((await agent.call("inspect", { documentId })).document);
  };
  const started = await head();

  mkdirSync(outDir, { recursive: true });
  writeFileSync(
    join(outDir, "regions.json"),
    JSON.stringify(Object.fromEntries(started.parts.map((p) => [p.label, p.id])), null, 2),
  );
  for (const preset of presets)
    await step(`export revision 1 at ${preset}`, async () => {
      const file = await exportAt(page, preset);
      copyFileSync(file, join(outDir, `adult-491-${preset}.glb`));
    });

  const forearm = started.parts.find((p) => p.slot === humanSlot("lowerarm_l"));
  assert.ok(forearm, "the left forearm is a part");
  const moved = Number(((forearm.position[0] ?? 0) + 0.02).toFixed(3));

  await step("move the left forearm by hand in the properties", async () => {
    await tab(page, "Refine");
    await selectPart(page, forearm.id);
    await section(page, "Transform");
    await page.getByLabel("Position X", { exact: true }).fill(moved.toFixed(6));
    await press(page, "Apply transform");
    await waitRevision(page, 2);
  });
  const edited = await head();

  await step("accept the agent's steer to more muscle after a preview", async () => {
    assert.ok(agent);
    const { params, human } = await head();
    const created = await agent.call("apply", {
      request: {
        format: "irudd.command",
        version: 1,
        requestId: `qa-${crypto.randomUUID()}`,
        documentId,
        expectedRevision: 2,
        command: {
          type: "proposal.create",
          proposal: "prop-qa-muscle",
          summary: "More muscle",
          content: {
            kind: "ops",
            ops: [
              { op: "generation.steer", params: { ...params, human: { ...human, muscle: 0.1 } } },
            ],
          },
        },
      },
    });
    assert.equal(created.kind, "committed", JSON.stringify(created));
    await page
      .locator("[data-workshop-draft-bar]")
      .getByText("More muscle", { exact: true })
      .waitFor();
    await press(page, "Accept draft");
    await waitRevision(page, 3);
  });

  await step("export revision 3 fresh at full: the steer and the hand edit both hold", async () => {
    const file = await exportAt(page, "full");
    const provenance = readProvenance(readFileSync(file));
    assert.ok(isRecord(provenance), "the export carries its provenance");
    assert.ok(agent);
    const view = await agent.call("inspect", { documentId });
    assert.equal(provenance["revision"], 3);
    assert.equal(provenance["document"], documentId);
    assert.equal(provenance["digest"], view.documentDigest, "exported from the steered head");
    const doc = adultOf(view.document);
    assert.equal(doc.human["muscle"], 0.1, "the steer took");
    const before = edited.parts.find((p) => p.id === forearm.id);
    const held = doc.parts.find((p) => p.id === forearm.id);
    assert.ok(before && held);
    assert.ok(Math.abs((before.position[0] ?? 0) - moved) < 1e-6, "the hand edit committed");
    const [x = 0, y = 0, z = 0] = before.position;
    const carried = transportOffset([x, y, z], edited.base(forearm.slot), doc.base(forearm.slot));
    const steeredBase = doc.base(forearm.slot).position;
    for (let d = 0; d < 3; d++)
      assert.ok(
        Math.abs((held.position[d] ?? 0) - (carried[d] ?? 0)) < 1e-9,
        `the hand edit is carried through the steer (axis ${d})`,
      );
    assert.ok(
      Math.abs((held.position[0] ?? 0) - (steeredBase[0] ?? 0)) > 0.01,
      "the forearm still stands off the steered base",
    );
    results.push({
      step: "held edit",
      ms: 0,
      detail: `forearm ${JSON.stringify(held.position)}, steered base ${JSON.stringify(steeredBase)}`,
    });
    const first = readFileSync(
      join(
        projectDir,
        "exports",
        readdirSync(join(projectDir, "exports")).find((f) => f.includes("-r1-full")) ?? "",
      ),
    );
    assert.notDeepEqual(
      binaryChunk(first),
      binaryChunk(readFileSync(file)),
      "the steered body is a new shape",
    );
  });

  await step("tailor, cut, restyle and recall outfits in the wardrobe", () =>
    verifyWardrobe(page, join(outDir, "wardrobe"), capture),
  );

  await step("tune a new random human through the desktop panels and undo", async () => {
    assert.ok(agent);
    await verifyHumanEditing(page, agent, join(outDir, "editing"), capture);
  });
  agent?.close();
  agent = undefined;
  await step("quit", () => (app ? app.close() : Promise.resolve()));
  app = undefined;
} finally {
  agent?.close();
  await app?.close().catch(() => undefined);
  const report = { results, problems, out: outDir, scratch: keep ? scratch : undefined };
  console.log(JSON.stringify(report, null, 2));
  if (!keep) rmSync(scratch, { recursive: true, force: true, maxRetries: 10 });
}
if (problems.length) {
  console.error("Page errors were reported.");
  process.exitCode = 1;
}
