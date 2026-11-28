import assert from "node:assert/strict";
import {
  CharacterDocument,
  commandFormat,
  commandVersion,
  decodeWith,
  figurePlateField,
  figurePlateSite,
  humanCorrections,
  isJson,
  isJsonObject,
} from "@irudd/document";
import { adultWardrobeParams } from "@irudd/character";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Locator } from "@playwright/test";
import {
  camera,
  choose,
  createCreature,
  createHuman,
  currentCharacter,
  openExample,
  pickCharacter,
  press,
  section,
  selectPart,
  tab,
} from "./core-controls.js";
import { appEnvironment } from "./electron.js";
import { callEditor, launchEditor } from "./editor-session.js";

const executable = process.argv.find((_, i, args) => args[i - 1] === "--executable");
if (!executable) throw new Error("Pass --executable with the packaged desktop path.");
const directory = mkdtempSync(join(tmpdir(), "irudd-parity-details-"));
const problems: string[] = [];
const running = await launchEditor(
  executable,
  [
    "--project",
    join(directory, "project"),
    "--create",
    "--study",
    "glider",
    "--force-device-scale-factor=1",
  ],
  join(directory, "profile"),
  appEnvironment({ IRUDD_STATE_DIR: join(directory, "state"), IRUDD_QA_SESSION: "1" }),
  problems,
  undefined,
  true,
);

try {
  const { page } = running;
  const loadedDocument = async () => {
    const result = await callEditor(page, "current", { documentId: await currentCharacter(page) });
    assert.ok(isJson(result) && isJsonObject(result));
    const decoded = decodeWith(CharacterDocument, result["document"]);
    assert.ok(decoded.ok);
    return decoded.value;
  };
  page.setDefaultTimeout(12_000);
  await page.locator('body[data-ready="true"]').waitFor({ timeout: 90_000 });
  await running.sizeWindow(1440, 900);
  const security = await running.observeReload();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page
    .locator('[data-current-character^="doc-studyglider-"]')
    .waitFor({ state: "attached", timeout: 35_000 });
  assert.match((await loadedDocument()).label, /glider/i);
  console.log("PASS 66b bundled study opens from --study glider");
  const studies = await page.evaluate(async () => {
    const list: unknown = await fetch("./studies.json").then((response) => response.json());
    return Array.isArray(list)
      ? list.flatMap((item) => {
          const id: unknown = Reflect.get(Object(item), "id");
          return typeof id === "string" ? [id] : [];
        })
      : [];
  });
  for (const id of ["mhr-torso", "head-scan"])
    if (!studies.includes(id)) console.log(`66a/66b ${id} skipped: asset absent`);

  await tab(page, "Start");
  await section(page, "Starters and studies");
  await page.getByRole("combobox", { name: "Reference study", exact: true }).click();
  assert.equal(await page.getByRole("option").count(), studies.length);
  await page.keyboard.press("Escape");
  console.log(`PASS 66a all ${studies.length} bundled studies are available in the catalogue`);
  await createCreature(page, 4242, "glider");
  await page.locator('[data-stage="draft"]').waitFor();
  await camera(page, "Side");
  await page.locator("#viewport").press("h");
  const girth = page.getByRole("button", { name: "Belly thickness", exact: true });
  const limb = page.getByRole("button", { name: /Move wing group/ }).first();
  async function grab(handle: Locator) {
    const box = await handle.boundingBox();
    assert.ok(box);
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    return { x, y };
  }
  const before = await loadedDocument();
  const first = await grab(girth);
  await page.mouse.move(first.x, first.y - 32, { steps: 8 });
  await page.keyboard.press("Escape");
  await page.mouse.up();
  assert.deepEqual((await loadedDocument()).generation, before.generation);
  await page.getByText("Drag cancelled.", { exact: true }).waitFor();
  await girth.press("ArrowUp");
  await page.waitForFunction(() =>
    document.querySelector("[data-workshop-revision]")?.textContent?.includes("revision 2"),
  );
  const nudged = await loadedDocument();
  assert.notDeepEqual(nudged.generation, before.generation);
  const socket = await grab(limb);
  await page.mouse.move(socket.x + 48, socket.y + 5, { steps: 8 });
  await page.mouse.up();
  await page.waitForFunction(() =>
    document.querySelector("[data-workshop-revision]")?.textContent?.includes("revision 3"),
  );
  assert.notDeepEqual((await loadedDocument()).generation, nudged.generation);
  console.log("PASS 21a Escape cancels a drag, arrows nudge, and the wing socket commits");

  const revisionStatus = page.locator("[data-workshop-revision]");
  async function afterEdit(run: () => Promise<unknown>) {
    const before = await revisionStatus.textContent();
    await run();
    await page.waitForFunction(
      (last) => document.querySelector("[data-workshop-revision]")?.textContent !== last,
      before,
    );
  }

  await section(page, "Wings");
  await section(page, "Edit selected group");
  const spanSlider = page.getByRole("slider", { name: "Wing length", exact: true });
  await spanSlider.scrollIntoViewIfNeeded();
  const canvas = page.locator("#viewport canvas").first();
  const beforeSpan = await loadedDocument();
  const beforePreview = await canvas.screenshot();
  const thumb = await grab(spanSlider);
  await page.mouse.move(thumb.x + 34, thumb.y, { steps: 8 });
  assert.deepEqual((await loadedDocument()).generation, beforeSpan.generation);
  assert.notDeepEqual(await canvas.screenshot(), beforePreview);
  await afterEdit(() => page.mouse.up());
  assert.notDeepEqual((await loadedDocument()).generation, beforeSpan.generation);
  console.log("PASS 20a wing length previews while held and commits on release");

  await openExample(page, "moraine-highcrest");
  await page.locator('[data-stage="draft"]').waitFor();
  await tab(page, "Refine");
  const plated = await loadedDocument();
  const carrier = plated.parts.find((part) => figurePlateField.read(part.features));
  assert.ok(carrier);
  const places = (document: CharacterDocument) =>
    document.parts
      .filter((part) => figurePlateSite.read(part.features))
      .map(({ id, position }) => [id, position]);
  const beforePlaces = places(plated);
  assert.ok(beforePlaces.length > 0);
  await selectPart(page, carrier.id);
  await camera(page, "Side");
  await section(page, "Shape");
  await page.locator('[aria-label="Shape mode"]').getByText("Spine", { exact: true }).click();
  const point = await grab(page.getByRole("button", { name: "Spine point 2", exact: true }));
  await page.mouse.move(point.x + 14, point.y - 26, { steps: 8 });
  await afterEdit(() => page.mouse.up());
  const refitted = places(await loadedDocument());
  assert.equal(refitted.length, beforePlaces.length);
  assert.notDeepEqual(refitted, beforePlaces);
  console.log("PASS 39a a carrier point drag refits its existing plate field");

  await tab(page, "Start");
  await createHuman(page, 491);
  await page.locator('[data-stage="draft"]').waitFor();
  await tab(page, "Refine");
  if (adultWardrobeParams(await loadedDocument())?.outfit !== "Anatomy")
    await afterEdit(() => page.locator("#viewport").press("Shift+b"));
  await camera(page, "Front");
  await page.locator("#viewport").press("Shift+p");
  await choose(page, "Drag direction", "Normal");
  const mirror = page.getByRole("switch", { name: "Mirror across the character" });
  assert.equal(await mirror.getAttribute("aria-checked"), "true");
  const box = await page.locator("#viewport canvas").first().boundingBox();
  assert.ok(box);
  const ring = page.locator(".skin-brush-ring");
  let skin: { x: number; y: number } | undefined;
  for (const row of [0.49, 0.42, 0.35, 0.56, 0.63, 0.28]) {
    for (const column of [0.53, 0.5, 0.47, 0.56, 0.44]) {
      const candidate = { x: box.x + box.width * column, y: box.y + box.height * row };
      await page.mouse.move(candidate.x, candidate.y);
      if (await ring.isVisible()) {
        skin = candidate;
        break;
      }
    }
    if (skin) break;
  }
  assert.ok(skin, "Find a point where the connected-skin brush is visible.");
  const { x, y } = skin;
  async function stroke(dy: number) {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y + dy, { steps: 8 });
    await page.mouse.up();
  }
  await afterEdit(() => stroke(-26));
  const corrected = humanCorrections.read((await loadedDocument()).features);
  assert.ok(corrected?.controls.length, "The mirrored normal stroke must write skin corrections.");
  console.log("PASS 7a mirrored normal drag writes connected skin corrections");
  await choose(page, "Drag direction", "Soften corrections");
  await afterEdit(() => stroke(-14));
  assert.notDeepEqual(humanCorrections.read((await loadedDocument()).features), corrected);
  await afterEdit(() => press(page, "Remove surface corrections"));
  assert.equal(humanCorrections.read((await loadedDocument()).features), undefined);
  console.log("PASS 7b soften and remove connected skin corrections");

  await pickCharacter(page, beforeSpan.id);
  const flight = await loadedDocument();
  const wing = flight.parts.find(({ label }) => /\bwing\b/i.test(label));
  assert.ok(wing);
  const head = await callEditor(page, "current", { documentId: flight.id });
  assert.ok(isJson(head) && isJsonObject(head) && typeof head["revision"] === "number");
  const proposed = await callEditor(page, "apply", {
    request: {
      format: commandFormat,
      version: commandVersion,
      requestId: "parity-render-frames",
      documentId: flight.id,
      expectedRevision: head["revision"],
      command: {
        type: "proposal.create",
        proposal: "prop-parity-frames",
        summary: "Widen the wing for export review",
        content: {
          kind: "ops",
          ops: [{ op: "part.transform", part: wing.id, scale: [1.15, 1.15, 1.15] }],
        },
      },
    },
  });
  assert.ok(isJson(proposed) && isJsonObject(proposed) && proposed["kind"] === "committed");
  await press(page, "Draft options");
  await press(page, "Inspect game export");
  const review = page.getByRole("region", { name: "Proposal export review", exact: true });
  const rest = review.getByRole("img", { name: /^Rest \// }).first();
  await rest.waitFor({ timeout: 90_000 });
  const current = await rest.getAttribute("src");
  await review.getByText("In motion", { exact: true }).click();
  const movement = review.locator('.collab-review-images img:not([alt^="Rest /"])').first();
  await movement.waitFor();
  assert.notEqual(await movement.getAttribute("src"), current);
  await review.getByText("Earlier export", { exact: true }).click();
  await review.getByText("At rest", { exact: true }).click();
  await rest.waitFor();
  assert.notEqual(await rest.getAttribute("src"), current);
  await review.getByText("Garment coverage by view", { exact: true }).click();
  await review.locator("details[open]").waitFor();
  await press(page, "Close export review");
  console.log("PASS 59a packaged proposal review renders current, earlier and motion frames");

  const renderer = await page
    .locator("#viewport canvas")
    .first()
    .evaluate((canvas) => {
      if (!(canvas instanceof HTMLCanvasElement)) return "";
      const gl = canvas.getContext("webgl2");
      const debug = gl?.getExtension("WEBGL_debug_renderer_info");
      return gl && debug ? String(gl.getParameter(debug.UNMASKED_RENDERER_WEBGL)) : "";
    });
  assert.ok(renderer);
  assert.doesNotMatch(renderer, /swiftshader|software|llvmpipe|warp/i);
  assert.deepEqual(await security(), { requests: [], violations: [] });
  assert.deepEqual(problems, []);
} finally {
  await running.close();
}
