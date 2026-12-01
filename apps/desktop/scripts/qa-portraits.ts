import {
  currentCharacter,
  camera,
  choose,
  createHuman,
  openCharacter,
  saveCharacter,
  namedPart,
  openExample,
  pickCharacter,
  press,
  redo,
  section,
  selectPart,
  tab,
  undo,
} from "./core-controls.js";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { launchEditor, callEditor } from "./editor-session.js";
import { loadHumanPacks, evaluateHuman } from "@irudd/character/human";
import { appDir, appEnvironment } from "./electron.js";
import { viewportScreenshot, changedPixels, hardwareRenderer } from "./display-check.js";
import { portraitContactSheet } from "./contact-sheet.js";

const started = performance.now();
const { values } = parseArgs({
  options: { executable: { type: "string" }, out: { type: "string" } },
  args: process.argv.slice(2).filter((arg) => arg !== "--"),
});
if (!values.executable) throw new Error("Give the packaged app with --executable.");
const executable = resolve(values.executable);
const root = resolve(appDir, "../..");
const directory = values.out
  ? resolve(values.out)
  : mkdtempSync(join(tmpdir(), "irudd-portraits-output-"));
mkdirSync(directory, { recursive: true });
const work = mkdtempSync(join(tmpdir(), "irudd-portraits-"));
const problems: string[] = [];
const saved: { path: string; id: string; digest: unknown }[] = [];
const launch = (profile: string) =>
  launchEditor(
    executable,
    ["--project", join(work, profile), "--create"],
    join(work, "user-" + profile),
    appEnvironment({ IRUDD_STATE_DIR: join(work, "state-" + profile) }),
    problems,
    undefined,
    true,
  );
let running = await launch("portrait");
let page = running.page;
let revision = 1;

async function ready() {
  await page.waitForFunction(
    (at) =>
      new RegExp("revision " + at + "\\b").test(
        document.querySelector('[aria-label="Character revision"]')?.textContent ?? "",
      ),
    revision,
    { timeout: 60000 },
  );
}
async function act(label: string) {
  await press(page, label);
  revision++;
  await ready();
}
async function photo(label: string, file: string) {
  await load('input[type="file"][aria-label=' + JSON.stringify(label) + "]", file);
}
async function load(selector: string, file: string) {
  const cdp = await page.context().newCDPSession(page);
  try {
    const { root } = await cdp.send("DOM.getDocument");
    const { nodeId } = await cdp.send("DOM.querySelector", { nodeId: root.nodeId, selector });
    assert.ok(nodeId, selector);
    await cdp.send("DOM.setFileInputFiles", { nodeId, files: [file] });
  } finally {
    await cdp.detach();
  }
}
async function refs(title: string) {
  await tab(page, "Refine");
  await tab(page, "Refs");
  if (title === "Tracing") await section(page, title);
}
async function portrait(mode: string) {
  await refs("Portrait");
  await press(page, "Open Portrait workbench");
  await page.getByRole("radio", { name: mode, exact: true }).click();
}
async function marks(label: string, points: readonly (readonly [number, number])[]) {
  const canvas = page
    .getByLabel(label + " image", { exact: true })
    .or(page.locator("canvas").and(page.getByLabel(label + " marks", { exact: true })));
  await canvas.waitFor();
  await canvas.scrollIntoViewIfNeeded();
  const bounds = await canvas.boundingBox();
  assert.ok(bounds);
  for (const [x, y] of points)
    await page.mouse.click(bounds.x + bounds.width * x, bounds.y + bounds.height * y);
}
async function compare(name: string, edit: () => Promise<void>, threshold = 250) {
  console.log("Exercise " + name);
  const before = await viewportScreenshot(page);
  writeFileSync(join(directory, name + "-before.png"), before);
  await edit();
  const after = await viewportScreenshot(page);
  writeFileSync(join(directory, name + "-after.png"), after);
  const changed = await changedPixels(page, before, after);
  assert.ok(changed > threshold, name + " changed " + changed + " pixels");
}
const current = async (id: string): Promise<unknown> =>
  Reflect.get(Object(await callEditor(page, "current", { documentId: id })), "documentDigest");
async function save(name: string) {
  const id = await currentCharacter(page);
  const path = join(work, name + ".irudd-character");
  await running.answerDialogs({ save: path });
  await saveCharacter(page);
  await page.getByText(new RegExp("Saved.*" + name)).waitFor();
  saved.push({ path, id, digest: await current(id) });
}

try {
  console.log("Portrait GPU", await hardwareRenderer(page));
  const body = await loadHumanPacks((file) =>
    readFileSync(join(root, "packages/character/assets/human", file)),
  );
  const reference = evaluateHuman(body, { height: 1.46, weight: 1, frame: 1, muscle: 0.8 }),
    points = reference.positions,
    vertices = [];
  for (let i = 0; i < points.length; i += 3)
    vertices.push("v " + Array.from(points.subarray(i, i + 3)).join(" "));
  const obj = join(work, "short-broad.obj");
  writeFileSync(obj, vertices.join("\n"));
  const faces = [];
  for (let i = 0; i < reference.indices.length; i += 3)
    faces.push(
      "f " + Array.from(reference.indices.subarray(i, i + 3), (index) => index + 1).join(" "),
    );
  const mesh = join(work, "short-broad-mesh.obj");
  writeFileSync(mesh, [...vertices, ...faces].join("\n"));
  const sheet = join(root, "character-view/coast-portrait.atlas.webp");
  const images = await page.evaluate(async (base64) => {
    const src = await createImageBitmap(
      new Blob([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))]),
    );
    function quadrant(index: number) {
      const c = document.createElement("canvas");
      c.width = c.height = 512;
      const g = c.getContext("2d");
      if (!g) throw new Error("No canvas");
      g.drawImage(
        src,
        ((index % 2) * src.width) / 2,
        (Math.floor(index / 2) * src.height) / 2,
        src.width / 2,
        src.height / 2,
        0,
        0,
        512,
        512,
      );
      if (index === 0) {
        g.fillStyle = "rgba(20,75,204,.85)";
        g.beginPath();
        g.moveTo(160, 95);
        g.lineTo(232, 85);
        g.lineTo(395, 308);
        g.lineTo(339, 366);
        g.fill();
      }
      return c.toDataURL().split(",")[1] ?? "";
    }
    const c = document.createElement("canvas");
    c.width = c.height = 384;
    const g = c.getContext("2d");
    if (!g) throw new Error("No canvas");
    const field = g.createImageData(c.width, c.height);
    for (let row = 0; row < c.height; row++)
      for (let col = 0; col < c.width; col++) {
        const x = (col - 192) / 145,
          y = (row - 192) / 175,
          oval = 1 - x * x - y * y;
        const bump = (cx: number, cy: number, w: number, h: number) =>
          Math.exp(-(((x - cx) / w) ** 2 + ((y - cy) / h) ** 2));
        const nose = 100 * bump(0, 0.08, 0.17, 0.23) + 34 * bump(0, -0.12, 0.14, 0.43);
        const cheeks = 38 * (bump(-0.42, 0.1, 0.27, 0.24) + bump(0.42, 0.1, 0.27, 0.24));
        const brow = 20 * bump(0, -0.32, 0.74, 0.15),
          lips = 38 * bump(0, 0.43, 0.3, 0.13),
          chin = 28 * bump(0, 0.69, 0.37, 0.23);
        const shade =
          oval > 0
            ? Math.min(255, 23 + 86 * Math.sqrt(oval) + nose + cheeks + brow + lips + chin)
            : 0;
        field.data.set([shade, shade, shade, 255], 4 * (row * c.width + col));
      }
    g.putImageData(field, 0, 0);
    return [quadrant(0), quadrant(1), c.toDataURL().split(",")[1] ?? "", quadrant(3)];
  }, readFileSync(sheet).toString("base64"));
  const [front, side, depth, right] = ["front", "side", "depth", "right"].map((s, i) => {
    const path = join(work, s + ".png");
    writeFileSync(path, Buffer.from(images[i] ?? "", "base64"));
    return path;
  });
  assert.ok(front && side && depth && right);
  await createHuman(page, 491);
  await ready();
  await tab(page, "Refine");
  await camera(page, "Front");
  await press(page, "Focus view");
  await compare("06-reference-build", async () => {
    await refs("Fit to reference");
    await photo("3D reference file", obj);
    revision++;
    await ready();
  });
  await refs("Fit to reference");
  await press(page, "Open Fitting room");
  await load("#hfit-file", mesh);
  await page
    .locator("#hfit-note")
    .filter({ hasText: "Reference aligned" })
    .waitFor({ timeout: 60000 });
  await choose(page, "Region", "Trunk");
  await press(page, "Fit shape");
  await page.locator("#hfit-steps li").first().waitFor({ timeout: 60000 });
  await page.screenshot({ path: join(directory, "fitting-room.png") });
  await press(page, "Undo step");
  assert.equal(await page.locator("#hfit-steps li").count(), 0);
  await press(page, "Fit shape");
  await page.locator("#hfit-steps li").first().waitFor({ timeout: 60000 });
  await act("Apply to character");

  await selectPart(page, await namedPart(page, /^head$/i));
  await press(page, "Focus view");
  await compare("19-native-portrait", async () => {
    await portrait("Paint portrait");
    await photo("Front portrait", front);
    await marks("Front portrait", [
      [0.38, 0.38],
      [0.62, 0.38],
      [0.5, 0.62],
    ]);
    await photo("Right-facing profile (optional)", right);
    await marks("Right-facing profile (optional)", [
      [0.52, 0.39],
      [0.72, 0.5],
      [0.65, 0.61],
    ]);
    await page.screenshot({ path: join(directory, "portrait-workbench.png") });
    await act("Paint native portrait");
  });
  await save("Native portrait");
  await portrait("Paint portrait");
  await act("Remove portrait paint");
  await undo(page);
  revision++;
  await ready();
  await tab(page, "Face");
  await section(page, "Face family");
  await compare("15-studio-head", async () => {
    await choose(page, "Face family", "Studio Rain");
    revision++;
    await ready();
  });
  await save("Studio head");
  await openExample(page, /jointed[- ]conductor/i);
  revision = 1;
  await ready();
  await tab(page, "Refine");
  await selectPart(page, await namedPart(page, /head and neck/i));
  await camera(page, "Front");
  await press(page, "Focus view");
  await compare(
    "24-landmarks",
    async () => {
      await portrait("Landmarks");
      await photo("Portrait", front);
      await marks("Model face", [
        [0.38, 0.38],
        [0.62, 0.38],
        [0.5, 0.6],
      ]);
      await marks("Portrait", [
        [0.37, 0.4],
        [0.65, 0.4],
        [0.47, 0.68],
      ]);
      await act("Match facial landmarks");
    },
    60,
  );
  await camera(page, "Side");
  await compare("26-profile", async () => {
    await portrait("Profile trace");
    await photo("Side portrait", side);
    await choose(page, "Facing", "left");
    await marks("Side portrait", [
      [0.61, 0.27],
      [0.55, 0.39],
      [0.48, 0.5],
      [0.53, 0.57],
      [0.54, 0.63],
      [0.61, 0.72],
    ]);
    await act("Trace side portrait");
  });
  await save("Landmark profile");
  await compare("66-reference-study", async () => {
    await tab(page, "Start");
    await section(page, "Starters and studies");
    await choose(page, "Reference study", /tide-pool naturalist/i);
    const prior = await currentCharacter(page);
    await press(page, "Open study");
    await page.waitForFunction(
      (id) =>
        document
          .querySelector("[data-current-character]")
          ?.getAttribute("data-current-character") !== id,
      prior,
    );
    revision = 1;
    await ready();
    await tab(page, "Refine");
  });
  await openExample(page, /fitted[- ]portrait/i);
  revision = 1;
  await ready();
  await tab(page, "Refine");
  await selectPart(page, await namedPart(page, /^head and neck$/i));
  await press(page, "Focus view");
  await camera(page, "Side");
  await compare("27-depth", async () => {
    await portrait("Depth map");
    await photo("Grayscale depth map", depth);
    await page.getByLabel("Grayscale depth map image").waitFor();
    await act("Adjust portrait depth");
  });
  await portrait("Depth map");
  await page.getByLabel("Depth strength", { exact: true }).fill("0.6");
  await act("Adjust portrait depth");
  await save("Depth study");
  await tab(page, "Export");
  await section(page, "Game export");
  await page.keyboard.press("Control+l");
  const fileCheck = page.getByRole("region", { name: "Check file", exact: true });
  await fileCheck.getByText("Check the current character", { exact: true }).click();
  await fileCheck.getByRole("button", { name: "Inspect Game preset", exact: true }).click();
  await page.locator("#game-results img").first().waitFor({ timeout: 90000 });
  assert.match(await page.locator("#game-results").innerText(), /triangles.*joints/);
  await tab(page, "Start");
  await press(page, "Trace from artwork");
  const artwork = '.core-trace-dialog input[type="file"]';
  await load(artwork, join(root, "character-view/trader.atlas.webp"));
  await page.getByRole("textbox", { name: "Region name" }).fill("Courier body");
  const previousId = await currentCharacter(page);
  await press(page, "Build traced form");
  await page.waitForFunction(
    (id) =>
      document.querySelector("[data-current-character]")?.getAttribute("data-current-character") !==
      id,
    previousId,
  );
  revision = 1;
  await ready();
  await tab(page, "Refine");
  await selectPart(page, await namedPart(page, /Courier body/i));
  await refs("Tracing");
  await press(page, "Trace another region");
  await page.getByRole("textbox", { name: "Region name" }).fill("Courier head");
  await choose(page, "Region shape", "Solid hull");
  await marks("Front outline", [
    [0.48, 0.025],
    [0.56, 0.065],
    [0.53, 0.175],
    [0.44, 0.118],
  ]);
  await marks("Profile outline", [
    [0.47, 0.022],
    [0.565, 0.06],
    [0.54, 0.175],
    [0.44, 0.11],
  ]);
  await act("Build traced form");
  await selectPart(page, await namedPart(page, /Courier body/i));
  await refs("Tracing");
  await press(page, "Reuse turnaround");
  await load(artwork, join(root, "character-view/coast-portrait.atlas.webp"));
  await act("Repaint selected regions");
  const traced = await currentCharacter(page);
  const painted = await current(traced);
  await undo(page);
  revision++;
  await ready();
  assert.notEqual(await current(traced), painted);
  await redo(page);
  revision++;
  await ready();
  assert.equal(await current(traced), painted);
  await save("Hand traced courier");

  await tab(page, "Draft");
  await tab(page, "Variation");
  await section(page, "Variation archive");
  await page.getByRole("textbox", { name: "Variation name" }).fill("Courier alternate");
  await press(page, "Keep current variation");
  await tab(page, "Start");
  await section(page, "Variations and alternates");
  await page.getByRole("button", { name: "Open Courier alternate" }).waitFor();
  await page.keyboard.press("Escape");
  await page.locator("#status").click();
  await undo(page);
  revision++;
  await ready();
  assert.notEqual(await current(traced), painted);
  await tab(page, "Start");
  await section(page, "Variations and alternates");
  await press(page, "Open Courier alternate");
  await page
    .locator(
      `.workshop-shell:not([data-stage="start"]) [data-current-character]:not([data-current-character=""]):not([data-current-character=${JSON.stringify(traced)}])`,
    )
    .waitFor({ state: "attached" });
  const alternate = await currentCharacter(page);
  assert.notEqual(alternate, traced, "the alternate opens as its own character");
  await pickCharacter(page, traced);
  await tab(page, "Start");
  await section(page, "Variations and alternates");
  await press(page, "Remove Courier alternate");
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Remove alternate", exact: true })
    .click();
  await page.getByRole("button", { name: "Open Courier alternate" }).waitFor({ state: "hidden" });
  await page.keyboard.press("Escape");
  assert.equal(await currentCharacter(page), traced);
  await page.locator("#status").click();
  await redo(page);
  revision++;
  await ready();
  assert.equal(await current(traced), painted);

  await tab(page, "Export");
  await section(page, "Game export");
  await choose(page, "Export preset", "Game");
  await page.getByText("Include skeleton and motion in exports", { exact: true }).click();
  await press(page, "Export GLB");
  await page.locator("#status").filter({ hasText: "Exported" }).waitFor({ timeout: 90000 });
  const exports = join(work, "portrait", "exports");
  const file = readdirSync(exports).find((name) => name.endsWith(".glb"));
  assert.ok(file);
  const glb = readFileSync(join(exports, file));
  const json: unknown = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)).toString());
  assert.ok(
    typeof json === "object" && json !== null && !("skins" in json) && !("animations" in json),
  );
  await portraitContactSheet(page, directory);
  for (const [index, item] of saved.entries()) {
    await running.close();
    running = await launch("reload-" + index);
    page = running.page;
    await running.answerDialogs({ open: item.path });
    await openCharacter(page);
    await page.waitForFunction(
      (id) =>
        document
          .querySelector("[data-current-character]")
          ?.getAttribute("data-current-character") === id,
      item.id,
    );
    assert.equal(await current(item.id), item.digest);
  }
  assert.deepEqual(problems, []);
  console.log(
    "Reopened " +
      saved.length +
      " character files in " +
      Math.round((performance.now() - started) / 1000) +
      " seconds.",
  );
} catch (error) {
  console.error(await page.locator("#status,[data-workshop-banner],#hfit-note").allTextContents());
  throw error;
} finally {
  await running.close().catch(() => undefined);
  rmSync(work, { recursive: true, force: true, maxRetries: 10 });
}
