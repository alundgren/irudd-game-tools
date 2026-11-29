import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { expect, type Page } from "@playwright/test";
import { build } from "vite-plus";
import { launchEditor, type Running } from "./editor-session.js";
import { appDir, appEnvironment, ensureElectron } from "./electron.js";
import { checkPalettes } from "./style-lab-contrast.js";

async function verifySwitcher(page: Page) {
  await page.goto(new URL("#screen=A&palette=current&style=rust-steel", page.url()).href);
  await page.reload();
  const primary = page.locator("[data-lab-scene]").first();
  await expect(primary).toHaveAttribute("data-palette", "current");
  await expect(primary).toHaveAttribute("data-style", "rust-steel");
  await page.getByRole("button", { name: "Compare", exact: true }).click();
  const right = page.getByRole("region", { name: "Right preview" });
  await expect(right).toHaveAttribute("data-palette", "current");
  await expect(right).toHaveAttribute("data-style", "dusk-foundry");
  await page.getByRole("combobox", { name: "Right Type", exact: true }).click();
  await page.getByRole("option", { name: "condensed", exact: true }).click();
  await expect(right).toHaveAttribute("data-type", "condensed");
  await page.getByRole("button", { name: "Compare", exact: true }).focus();
  await page.keyboard.press("Digit1");
  await page.keyboard.press("Shift+Digit1");
  await expect(primary).toHaveAttribute("data-palette", "current");
  await expect(primary).toHaveAttribute("data-style", "flat-current");
  await page.reload();
  await expect(primary).toHaveAttribute("data-palette", "current");
  await expect(right).toHaveAttribute("data-type", "condensed");
  const before = await primary.evaluate((element) => [
    element.dataset["palette"],
    element.dataset["style"],
    element.dataset["type"],
  ]);
  await page.getByRole("button", { name: "Randomize", exact: true }).click();
  await expect
    .poll(() =>
      primary.evaluate((element) => [
        element.dataset["palette"],
        element.dataset["style"],
        element.dataset["type"],
      ]),
    )
    .not.toEqual(before);
  await page.keyboard.press("Control+k");
  await expect(primary).toHaveAttribute("data-screen", "G");
  const unavailable = primary.locator("[data-lab=command-card][data-unavailable]");
  await expect(unavailable).toBeDisabled();
  await expect(unavailable).toHaveAccessibleDescription("Create or load a motion clip first.");
}

async function verifyHeader(page: Page) {
  const draft = page.getByRole("tab", { name: "Draft" });
  await expect(draft).toHaveAttribute("aria-selected", "true");
  await draft.press("ArrowRight");
  await expect(page.getByRole("tab", { name: "Refine" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("tab", { name: "Refine" })).toHaveAttribute("aria-selected", "true");
  const move = page.getByRole("radio", { name: "Move" });
  await move.click();
  await expect(move).toBeChecked();
  const shading = page.getByRole("combobox", { name: "Viewport shading" });
  await shading.click();
  await page.getByRole("option", { name: "Clay" }).click();
  await expect(shading).toHaveText("Clay");
  const guides = page.getByRole("button", { name: "Show guides" });
  await guides.click();
  await expect(guides).toHaveAttribute("aria-pressed", "true");
}

const { values } = parseArgs({
  options: {
    palette: { type: "string", default: "current" },
    style: { type: "string", default: "flat-current" },
    type: { type: "string", default: "workshop" },
  },
});

for (const [folder, id] of [
  ["palettes", values.palette],
  ["styles", values.style],
  ["type", values.type],
]) {
  assert.ok(
    id && folder && readdirSync(join(appDir, "style-lab", folder)).includes(`${id}.css`),
    `Unknown ${folder} entry: ${id}`,
  );
}
checkPalettes();

const bounds = { x: 0, y: 0, width: 1120, height: 720 };
const scratch = mkdtempSync(join(tmpdir(), "irudd-style-lab-"));
const renderer = join(scratch, "dist", "renderer");
const output = join(appDir, "dist", "style-lab", values.palette, values.style, values.type);
const failures: string[] = [];
let running: Running | undefined;
try {
  await build({
    configFile: join(appDir, "scripts", "style-lab-vite.ts"),
    logLevel: "error",
    build: { outDir: renderer },
  });
  writeFileSync(
    join(scratch, "package.json"),
    JSON.stringify({ main: "main.mjs", type: "module" }),
  );
  writeFileSync(
    join(scratch, "main.mjs"),
    `import { app, BrowserWindow } from "electron";
import { fileURLToPath } from "node:url";
app.on("window-all-closed", () => app.quit());
app.whenReady().then(async () => {
  const window = new BrowserWindow({
    width: ${bounds.width}, height: ${bounds.height}, useContentSize: true, show: false,
    webPreferences: { backgroundThrottling: false, zoomFactor: 1 },
  });
  await window.loadFile(fileURLToPath(new URL("./dist/renderer/index.html", import.meta.url)), {
    hash: ${JSON.stringify(new URLSearchParams({ screen: "A", capture: "1", ...values }).toString())},
  });
}).catch(error => { console.error(error); app.exit(1); });
`,
  );

  running = await launchEditor(
    ensureElectron(),
    ["--force-device-scale-factor=1"],
    join(scratch, "profile"),
    appEnvironment(),
    failures,
    scratch,
  );
  const { page, browser } = running;
  const cdp = await browser.newBrowserCDPSession();
  const { gpu } = await cdp.send("SystemInfo.getInfo");
  const features = gpu.featureStatus ?? {};
  const compositing: unknown = features["gpu_compositing"];
  const raster: unknown = features["rasterization"];
  console.log(`Electron GPU compositing: ${String(compositing)}; rasterization: ${String(raster)}`);
  if (compositing !== "enabled")
    console.log("Hardware compositing is unavailable. Capturing with Electron's fallback.");
  await cdp.detach();

  mkdirSync(output, { recursive: true });
  page.setDefaultTimeout(8_000);
  for (const screen of "ABCDEFGH") {
    await page.evaluate((screen) => {
      const hash = new URLSearchParams(location.hash.slice(1));
      hash.set("screen", screen);
      location.hash = hash.toString();
    }, screen);
    const scene = page.locator(`[data-lab-scene][data-screen="${screen}"]`);
    await scene.waitFor();
    for (const [layer, id] of Object.entries(values))
      assert.equal(await scene.getAttribute(`data-${layer}`), id);
    if (screen === "E") await page.getByText("View restored", { exact: true }).waitFor();
    await page.evaluate(async () => {
      await document.fonts.ready;
      await Promise.all(Array.from(document.images, (image) => image.decode()));
      await new Promise<void>((done) =>
        requestAnimationFrame(() => requestAnimationFrame(() => done())),
      );
    });
    const height = await scene.evaluate((element) => element.scrollHeight);
    assert.ok(
      height <= bounds.height,
      `Screen ${screen} overflows the capture height: ${height}px`,
    );
    writeFileSync(join(output, `${screen}.png`), await running.capture(bounds));
    if (screen === "B") await verifyHeader(page);
  }
  await verifySwitcher(page);
  assert.deepEqual(failures, []);
  console.log(`Wrote A.png through H.png to ${output}`);
} finally {
  try {
    await running?.close();
  } finally {
    rmSync(scratch, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
}
