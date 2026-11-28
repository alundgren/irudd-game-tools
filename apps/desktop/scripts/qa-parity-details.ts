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
import { adultWardrobeParams, buildCharacter, clayMaterials } from "@irudd/character";
import { Mesh, Quaternion, Triangle, Vector3, type Object3D } from "three";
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
  namedPart,
  openExample,
  pickCharacter,
  press,
  section,
  selectPart,
  tab,
} from "./core-controls.js";
import { appEnvironment } from "./electron.js";
import { callEditor, launchEditor } from "./editor-session.js";
import { changedPixels, viewportScreenshot } from "./display-check.js";

function isMesh(node: Object3D): node is Mesh {
  return node instanceof Mesh;
}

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

  await selectPart(page, await namedPart(page, /^left wing 1$/i));
  assert.equal(
    await page.getByRole("tab", { name: "Part", exact: true }).getAttribute("aria-selected"),
    "true",
  );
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

  const revisionBeforeKeys = Number(/revision (\d+)/.exec(await revisionStatus.innerText())?.[1]);
  await afterEdit(async () => {
    await spanSlider.focus();
    for (let step = 0; step < 10; step++) await page.keyboard.press("ArrowRight");
  });
  assert.match(
    await revisionStatus.innerText(),
    new RegExp(`revision ${revisionBeforeKeys + 1}\\b`),
  );
  console.log("PASS repeated Wing length keys commit one edit");

  const beforeCancelledLength = await loadedDocument();
  const wingThumb = await grab(spanSlider);
  await page.mouse.move(wingThumb.x + 30, wingThumb.y, { steps: 8 });
  await page.keyboard.press("Escape");
  await page.locator("[data-part-chip]").waitFor({ state: "hidden" });
  await page.mouse.up();
  assert.deepEqual((await loadedDocument()).generation, beforeCancelledLength.generation);
  console.log("PASS wing length cancels when the selection changes during a drag");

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
  await section(page, "Sculpt");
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
  await page.getByRole("button", { name: "Shading", exact: true }).waitFor();
  if (adultWardrobeParams(await loadedDocument())?.outfit !== "Anatomy")
    await afterEdit(() => page.locator("#viewport").press("Shift+b"));
  await camera(page, "Front");
  await page.locator("#viewport").press("Shift+p");
  await choose(page, "Drag direction", "Normal");
  const mirror = page.getByRole("switch", { name: "Mirror across the character" });
  assert.equal(await mirror.getAttribute("aria-checked"), "true");
  await mirror.click();
  assert.equal(await mirror.getAttribute("aria-checked"), "false");
  const box = await page.locator("#viewport canvas").first().boundingBox();
  assert.ok(box);
  const ring = page.locator(".skin-brush-ring");
  let skin: { x: number; y: number } | undefined;
  for (let row = 2; row <= 18 && !skin; row++) {
    for (let column = 3; column <= 17; column++) {
      const candidate = {
        x: box.x + (box.width * column) / 20,
        y: box.y + (box.height * row) / 20,
      };
      await page.mouse.move(candidate.x, candidate.y);
      if (await ring.isVisible()) {
        skin = candidate;
        break;
      }
    }
  }
  assert.ok(skin, "Find a point where the connected-skin brush is visible.");
  const { x, y } = skin;
  async function stroke(dy: number) {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y + dy, { steps: 8 });
    await page.mouse.up();
  }
  await afterEdit(() => stroke(-18));
  const normal = humanCorrections.read((await loadedDocument()).features);
  assert.ok(normal?.controls.length, "A normal stroke must write skin corrections.");
  await choose(page, "Drag direction", "Normal");
  if ((await mirror.getAttribute("aria-checked")) !== "true") await mirror.click();
  assert.equal(await mirror.getAttribute("aria-checked"), "true");
  await afterEdit(() => stroke(-26));
  const corrected = humanCorrections.read((await loadedDocument()).features);
  assert.ok(corrected?.controls.length, "The mirrored normal stroke must write skin corrections.");
  assert.notDeepEqual(corrected, normal);
  console.log("PASS 7a normal and mirrored drags write connected skin corrections");
  await choose(page, "Drag direction", "Soften corrections");
  await afterEdit(() => stroke(-14));
  assert.notDeepEqual(humanCorrections.read((await loadedDocument()).features), corrected);
  await afterEdit(() => press(page, "Remove surface corrections"));
  assert.equal(humanCorrections.read((await loadedDocument()).features), undefined);
  console.log("PASS 7b soften and remove connected skin corrections");

  await openExample(page, "four-hand-courier");
  await page.locator('[data-stage="draft"]').waitFor();
  await tab(page, "Test");
  await choose(page, "Pose or clip", "Rest");
  await camera(page, "Front");
  await press(page, "Focus view");
  await tab(page, "Pose");
  const joint = page.getByRole("combobox", { name: "Joint", exact: true });
  async function selectJoint(pattern: RegExp) {
    await joint.click();
    await page.getByRole("option", { name: pattern }).first().click();
  }
  async function dragTarget(delta: number) {
    const before = await viewportScreenshot(page);
    const hit = await page.evaluate(async (base64) => {
      const image = await createImageBitmap(
        new Blob([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))], { type: "image/png" }),
      );
      const offscreen = new OffscreenCanvas(image.width, image.height);
      const context = offscreen.getContext("2d");
      if (!context) throw new Error("Cannot locate the pose handle in the rendered image.");
      context.drawImage(image, 0, 0);
      image.close();
      const pixels = context.getImageData(0, 0, offscreen.width, offscreen.height).data;
      const columns = new Map<number, number[]>();
      for (let y = 0; y < offscreen.height; y++) {
        for (let x = 0; x < offscreen.width; x++) {
          const offset = (y * offscreen.width + x) * 4;
          if (
            (pixels[offset] ?? 255) >= 25 ||
            (pixels[offset + 1] ?? 0) < 230 ||
            (pixels[offset + 2] ?? 255) >= 25
          )
            continue;
          const existing = columns.get(x) ?? [];
          existing.push(y);
          columns.set(x, existing);
        }
      }
      const axis = [...columns].sort((a, b) => b[1].length - a[1].length)[0];
      if (!axis || axis[1].length < 4) return null;
      return [axis[0], axis[1][Math.floor(axis[1].length / 2)] ?? 0];
    }, before.toString("base64"));
    const area = await canvas.boundingBox();
    assert.ok(hit && area, "The green translation axis is visible on the GPU frame.");
    const [left, top] = hit;
    assert.ok(left !== undefined && top !== undefined);
    const x = area.x + left;
    const y = area.y + top;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y + delta, { steps: 8 });
    await page.mouse.up();
    assert.ok((await changedPixels(page, before, await viewportScreenshot(page))) > 30);
    assert.ok(await page.getByRole("button", { name: "Undo pose edit", exact: true }).isEnabled());
  }
  await selectJoint(/^left elbow$/i);
  const jointToggle = page.getByRole("button", { name: "Joints (J)", exact: true });
  const view = await canvas.boundingBox();
  assert.ok(view);
  const testTab = page.getByRole("tab", { name: "Test", exact: true });
  await testTab.focus();
  await page.mouse.move(view.x + view.width / 2, view.y + view.height / 2);
  assert.equal(await jointToggle.getAttribute("aria-pressed"), "true");
  await page.keyboard.press("j");
  assert.equal(await jointToggle.getAttribute("aria-pressed"), "false");
  await page.locator('input[aria-label="Joint step (degrees or metres)"]').focus();
  await page.keyboard.press("j");
  assert.equal(await jointToggle.getAttribute("aria-pressed"), "false");
  await testTab.focus();
  await page.keyboard.press("j");
  assert.equal(await jointToggle.getAttribute("aria-pressed"), "true");
  const cameraMenu = page.getByRole("button", { name: "Camera angles", exact: true });
  await page.getByRole("button", { name: "Shading", exact: true }).focus();
  await page.keyboard.press("ArrowRight");
  assert.equal(await cameraMenu.evaluate((button) => document.activeElement === button), true);
  await cameraMenu.click();
  assert.equal(await cameraMenu.getAttribute("aria-expanded"), "true");
  await page.mouse.move(view.x + view.width / 2, view.y + view.height / 2);
  await page.keyboard.press("j");
  assert.equal(await jointToggle.getAttribute("aria-pressed"), "true");
  await page.keyboard.press("Escape");
  await page
    .getByRole("dialog", { name: "Camera angles", exact: true })
    .waitFor({ state: "hidden" });
  console.log(
    "PASS J works over the viewport with button focus, except in fields and while Camera is open",
  );
  await choose(page, "Joint adjustment", "Guide wrist");
  await dragTarget(-14);
  await page
    .getByText("Wrist reached the target. The hand kept its orientation.", { exact: true })
    .waitFor();
  await press(page, "Choose a point on the model");
  const pickPoint = page.getByRole("button", { name: "Choose a point on the model", exact: true });
  const poseArea = await canvas.boundingBox();
  assert.ok(poseArea);
  for (const row of [0.45, 0.5, 0.4, 0.55]) {
    if ((await pickPoint.getAttribute("aria-pressed")) === "false") break;
    await page.mouse.click(poseArea.x + poseArea.width * 0.5, poseArea.y + poseArea.height * row);
  }
  assert.equal(await pickPoint.getAttribute("aria-pressed"), "false");
  console.log(
    "PASS 48a a wrist target drag preserves hand orientation and the viewport accepts a surface target",
  );
  await selectJoint(/^left knee$/i);
  await choose(page, "Joint adjustment", "Guide limb tip");
  await dragTarget(-18);
  await page.getByText("The limb tip reached the target.", { exact: true }).waitFor();
  console.log("PASS 48b a limb tip moves with a dragged viewport target");

  await pickCharacter(page, beforeSpan.id);
  await tab(page, "Draft");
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
  await page.locator("[data-workshop-draft-bar]").waitFor();
  await press(page, "Draft options");
  await page.keyboard.press("Control+l");
  const fileCheck = page.getByRole("region", { name: "Check file", exact: true });
  await fileCheck.getByText("Check the current character", { exact: true }).click();
  await fileCheck.getByRole("button", { name: "Inspect Game preset", exact: true }).click();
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

  await page.evaluate(() => {
    const create = URL.createObjectURL.bind(URL);
    URL.createObjectURL = (value) => {
      if (value instanceof Blob && value.type === "application/json") {
        void value.text().then((json) => {
          document.documentElement.dataset["refinementExport"] = json;
        });
      }
      return create(value);
    };
  });
  await press(page, "Draft options");
  await press(page, "Export refinement");
  await page.getByLabel("Refinement notes").fill("Leave more room between the wing and the body.");
  await press(page, "Save refinement file");
  const output = page.locator("html[data-refinement-export]");
  await output.waitFor({ state: "attached", timeout: 25_000 });
  const exported: unknown = JSON.parse((await output.getAttribute("data-refinement-export")) ?? "");
  assert.ok(isJson(exported) && isJsonObject(exported));
  const brief = exported["brief"];
  const files = exported["files"];
  assert.ok(isJsonObject(brief) && isJsonObject(brief["refinement"]));
  assert.equal(brief["direction"], "Leave more room between the wing and the body.");
  assert.ok(Array.isArray(files) && files.length === 2, "The export includes two captured views.");
  assert.equal(brief["refinement"]["proposal"], "prop-parity-frames");
  assert.equal(brief["refinement"]["version"], 1);
  await press(page, "Close chat");
  console.log("PASS 58b exporting a refinement captures the draft identity and two paired views");

  await openExample(page, "feline-worker");
  await page.locator('[data-stage="draft"]').waitFor();
  await tab(page, "Refine");
  const painted = (await loadedDocument()).parts.find(({ paint }) => paint);
  assert.ok(painted?.paint);
  await selectPart(page, painted.id);
  await tab(page, "Refs");
  await section(page, "Tracing");
  await press(page, "Trace another region");
  await choose(page, "Region shape", "Curved centreline");
  for (const name of ["Front outline marks", "Profile outline marks"]) {
    const guide = page.getByLabel(name, { exact: true });
    await guide.scrollIntoViewIfNeeded();
    const bounds = await guide.boundingBox();
    assert.ok(bounds);
    for (const [x, y] of [
      [0.47, 0.36],
      [0.54, 0.59],
      [0.52, 0.69],
    ] as const) {
      await page.mouse.click(bounds.x + bounds.width * x, bounds.y + bounds.height * y);
    }
  }
  assert.equal(await page.getByText("3 marks", { exact: true }).count(), 2);
  await page.getByLabel("Region name").fill("Woven ruff");
  await afterEdit(() => press(page, "Build traced form"));
  const traced = (await loadedDocument()).parts.find(({ label }) => label === "Woven ruff");
  assert.equal(traced?.paint?.atlas, painted.paint.atlas);
  assert.equal(traced?.parent, painted.id);
  console.log(
    "PASS 61b matched centres in front and profile build a painted path on the selected part",
  );

  await openExample(page, "composed-portrait");
  await page.locator('[data-stage="draft"]').waitFor();
  await tab(page, "Refine");
  const portrait = await loadedDocument();
  const headPart = portrait.parts.find(({ id }) => id === "p-head-and-neck");
  assert.ok(headPart?.paint);
  await selectPart(page, headPart.id);
  await press(page, "Request artwork");
  await choose(page, "Kind of artwork", "Turnaround paint");
  for (const [label, action] of [
    ["Revise this portrait from its source art", "revise"],
    ["Fit a clean scalp under this hair", "scalp"],
  ] as const) {
    await choose(page, "Painted edit", label);
    const direction = `Keep the registration for the ${action} study.`;
    await page.getByLabel("Direction", { exact: true }).fill(direction);
    await press(page, "Capture measured views");
    await page.getByRole("img", { name: "close-up", exact: true }).waitFor();
    await press(page, "Prepare offline brief");
    await page.locator(".art-request").getByText(direction, { exact: true }).waitFor();
    const requests = await callEditor(page, "art.list", { documentId: portrait.id, all: true });
    assert.ok(isJson(requests) && isJsonObject(requests) && Array.isArray(requests["requests"]));
    const brief = requests["requests"]
      .flatMap((row: unknown) =>
        isJson(row) && isJsonObject(row) && isJsonObject(row["brief"]) ? [row["brief"]] : [],
      )
      .find((brief) => brief["direction"] === direction);
    assert.equal(brief?.["paintAction"], action);
    assert.deepEqual(brief?.["parts"], [headPart.id]);
    assert.ok(
      Array.isArray(brief?.["attachments"]) &&
        brief["attachments"].some(
          (attachment: unknown) =>
            isJson(attachment) &&
            isJsonObject(attachment) &&
            attachment["role"] === "source-sheet" &&
            attachment["digest"] === headPart.paint?.atlas,
        ),
    );
  }
  console.log(
    "PASS 57b calibrated portrait and clean scalp briefs target the head and include its source sheet",
  );

  const closeChat = page.getByRole("button", { name: "Close chat", exact: true });
  if (await closeChat.isVisible()) await closeChat.click();
  await createCreature(page, 4242, "glider");
  await page.locator('[data-stage="draft"]').waitFor();
  await tab(page, "Refine");
  const placing = page.getByRole("button", { name: "Placing… Esc to cancel", exact: true });
  await page.getByText("Click a part to shape it", { exact: true }).waitFor();
  await press(page, "Add part");
  await press(page, "Create part");
  assert.equal(await placing.getAttribute("aria-pressed"), "true");
  await page.getByText("Click on Body to place the ellipsoid", { exact: true }).waitFor();
  await page.keyboard.press("Escape");
  await placing.waitFor({ state: "hidden" });
  console.log("PASS empty Refine opens a shape picker and enters Body placement");
  const body = await namedPart(page, /^body$/i);
  await selectPart(page, body);
  await camera(page, "Three-quarter");
  await press(page, "Focus view");
  await section(page, "Part construction");
  const original = await loadedDocument();
  await press(page, "Add part");
  assert.equal(await placing.getAttribute("aria-pressed"), "true");
  assert.equal(await page.locator("[data-part-chip]").count(), 0);
  await cameraMenu.click();
  assert.equal(await cameraMenu.getAttribute("aria-expanded"), "true");
  await page.keyboard.press("Escape");
  assert.equal(await placing.getAttribute("aria-pressed"), "true");
  const placementCanvas = await canvas.boundingBox();
  assert.ok(placementCanvas);
  const contactX = placementCanvas.x + placementCanvas.width * 0.48;
  const contactY = placementCanvas.y + placementCanvas.height * 0.5;
  await page.mouse.move(contactX, contactY);
  await afterEdit(() => page.mouse.click(contactX, contactY));
  const placed = (await loadedDocument()).parts.find(
    ({ id }) => !original.parts.some((part) => part.id === id),
  );
  assert.ok(placed && placed.parent === body);
  const built = buildCharacter(original, { materials: clayMaterials() });
  try {
    built.group.updateMatrixWorld(true);
    const host = built.parts.get(body);
    assert.ok(host);
    const origin = host.mount.localToWorld(new Vector3(...placed.position));
    const up = new Vector3(0, 1, 0)
      .applyQuaternion(new Quaternion(...placed.rotation))
      .transformDirection(host.mount.matrixWorld);
    const triangle = new Triangle();
    const closest = new Vector3();
    const normal = new Vector3();
    let onSurface = false;
    built.group.traverseVisible((node) => {
      if (!isMesh(node) || onSurface) return;
      const owners = built.blendOwners.get(node);
      let root: Object3D | null = node;
      while (root && typeof root.userData["partId"] !== "string") root = root.parent;
      if (root !== host.object && !owners?.ids.includes(body)) return;
      const index = node.geometry.index;
      const vertices = node.geometry.getAttribute("position").count;
      for (let i = 0; i + 2 < (index?.count ?? vertices); i += 3) {
        node.getVertexPosition(index?.getX(i) ?? i, triangle.a).applyMatrix4(node.matrixWorld);
        node
          .getVertexPosition(index?.getX(i + 1) ?? i + 1, triangle.b)
          .applyMatrix4(node.matrixWorld);
        node
          .getVertexPosition(index?.getX(i + 2) ?? i + 2, triangle.c)
          .applyMatrix4(node.matrixWorld);
        if (
          triangle.closestPointToPoint(origin, closest).distanceToSquared(origin) < 1e-10 &&
          triangle.getNormal(normal).dot(up) > 0.9999
        ) {
          onSurface = true;
          return;
        }
      }
    });
    assert.ok(
      onSurface,
      "The clicked attachment origin lies on a Body triangle and local +Y follows its normal.",
    );
  } finally {
    built.dispose();
  }
  console.log("PASS Add part attaches to the clicked Body surface and follows its normal");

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
