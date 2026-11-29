import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { expect, type Page } from "@playwright/test";
import { build } from "vite-plus";
import { lockedLook, parseVariants, variantIds } from "../style-lab/registry.js";
import { launchEditor, type Running } from "./editor-session.js";
import { appDir, appEnvironment, ensureElectron } from "./electron.js";
import { checkPalette } from "./style-lab-contrast.js";

async function verifyLab(page: Page) {
  const scene = page.locator("[data-lab-scene]");
  const screenPicker = page.getByRole("combobox", { name: "Screen", exact: true });
  await page.goto(
    new URL("#screen=A&palette=anvil&style=rust-steel&type=condensed&compare=1", page.url()).href,
  );
  await expect(scene).toHaveCount(1);
  await expect(scene).toHaveAttribute("data-screen", "A");
  for (const [attribute, id] of Object.entries(lockedLook))
    await expect(scene).toHaveAttribute(attribute, id);
  await expect(scene).not.toHaveAttribute("data-variant");
  await expect(page.locator("[data-lab-switcher]")).toHaveCount(0);
  await page.keyboard.press("Digit1");
  await page.keyboard.press("Shift+Digit1");
  await page.keyboard.press("KeyS");
  await expect(scene).not.toHaveAttribute("data-variant");
  await expect(page.locator("[data-lab-switcher]")).toHaveCount(0);

  await page.goto(new URL("#screen=A&variant=painted-top,unknown,bold-stages", page.url()).href);
  await expect(scene).toHaveAttribute("data-variant", "bold-stages painted-top");
  await screenPicker.click();
  await page.getByRole("option", { name: "B · Header" }).click();
  await expect(scene).toHaveAttribute("data-screen", "B");
  await expect(scene).toHaveAttribute("data-variant", "bold-stages painted-top");
  await page.reload();
  await expect(scene).toHaveAttribute("data-screen", "B");
  await expect(scene).toHaveAttribute("data-variant", "bold-stages painted-top");

  await page.keyboard.press("Control+k");
  await expect(scene).toHaveAttribute("data-screen", "G");
  const unavailable = scene.locator("[data-lab=command-card][data-unavailable]");
  await expect(unavailable).toBeDisabled();
  await expect(unavailable).toHaveAccessibleDescription("Create or load a motion clip first.");
}

async function verifyStageAttachment(page: Page) {
  const active = page.locator('[data-lab="stage-rail"] [data-slot="tabs-tab"][data-selected]');
  const inactive = page.getByRole("tab", { name: "Start" });
  const context = page.locator('[data-lab="context-bar"]');
  await expect(active).toHaveCSS("font-family", /^Bungee/);
  const [selected, other, panel] = await Promise.all([
    active.boundingBox(),
    inactive.boundingBox(),
    context.boundingBox(),
  ]);
  assert.ok(selected && other && panel);
  assert.ok(selected.height > other.height, "The current stage should lead the stage rail");
  assert.ok(
    Math.abs(selected.y + selected.height - (panel.y + 2)) < 1,
    "The current stage should meet the context panel across its top border",
  );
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

const { values } = parseArgs({ options: { variant: { type: "string" } } });
const requested = values.variant ?? "";
const variants = parseVariants(requested);
if (values.variant !== undefined) {
  for (const id of requested.split(",").map((id) => id.trim())) {
    assert.ok(
      variantIds.some((variant) => variant === id),
      `Unknown style lab variant: ${id}`,
    );
  }
}
const hash = new URLSearchParams({ screen: "A", capture: "1" });
if (variants.length) hash.set("variant", variants.join(","));

checkPalette();

const bounds = { x: 0, y: 0, width: 1120, height: 720 };
const scratch = mkdtempSync(join(tmpdir(), "irudd-style-lab-"));
const renderer = join(scratch, "dist", "renderer");
const output = join(appDir, "dist", "style-lab", variants.join(",") || "baseline");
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
    hash: ${JSON.stringify(hash.toString())},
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
    for (const [attribute, id] of Object.entries(lockedLook))
      assert.equal(await scene.getAttribute(attribute), id);
    assert.equal(await scene.getAttribute("data-variant"), variants.join(" ") || null);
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
    if (screen === "B") {
      if (variants.includes("bold-stages")) await verifyStageAttachment(page);
      await verifyHeader(page);
    }
  }
  await verifyLab(page);
  if (variants.includes("bold-stages")) {
    await running.sizeWindow(420, bounds.height);
    await page.goto(new URL("#screen=B&variant=" + variants.join(","), page.url()).href);
    await verifyStageAttachment(page);
  }
  assert.deepEqual(failures, []);
  console.log(`Wrote A.png through H.png to ${output}`);
} finally {
  try {
    await running?.close();
  } finally {
    rmSync(scratch, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
}
