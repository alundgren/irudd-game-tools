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

  await page.goto(new URL("#screen=A&variant=painted-3,unknown,painted-1", page.url()).href);
  await expect(scene).toHaveAttribute("data-variant", "painted-1 painted-3");
  await screenPicker.click();
  await page.getByRole("option", { name: "B · Header" }).click();
  await expect(scene).toHaveAttribute("data-screen", "B");
  await expect(scene).toHaveAttribute("data-variant", "painted-1 painted-3");
  await page.reload();
  await expect(scene).toHaveAttribute("data-screen", "B");
  await expect(scene).toHaveAttribute("data-variant", "painted-1 painted-3");

  await page.keyboard.press("Control+k");
  await expect(scene).toHaveAttribute("data-screen", "G");
  const unavailable = scene.locator("[data-lab=command-card][data-unavailable]");
  await expect(unavailable).toBeDisabled();
  await expect(unavailable).toHaveAccessibleDescription("Create or load a motion clip first.");
}

async function verifyViewport(page: Page, width: number, height: number, scale: number) {
  const viewport = await page.evaluate(() => ({
    width: innerWidth,
    height: innerHeight,
    scale: devicePixelRatio,
    scrollWidth: document.documentElement.scrollWidth,
  }));
  assert.equal(viewport.width, width, "Logical viewport width");
  assert.equal(viewport.height, height, "Logical viewport height");
  assert.equal(viewport.scale, scale, "Device scale factor");
  assert.ok(
    viewport.scrollWidth <= width,
    `Page overflows horizontally: ${viewport.scrollWidth}px`,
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

const { values } = parseArgs({
  options: { variant: { type: "string" }, scale: { type: "string", default: "1" } },
});
const scale = Number(values.scale);
assert.ok(Number.isSafeInteger(scale) && scale >= 1, "--scale must be a positive integer");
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
    enableLargerThanScreen: true,
    webPreferences: { backgroundThrottling: false, zoomFactor: 1, offscreen: ${scale > 1} },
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

  const captureSession = scale > 1 ? await page.context().newCDPSession(page) : undefined;
  async function setCaptureViewport(width: number) {
    await captureSession?.send("Emulation.setDeviceMetricsOverride", {
      width,
      height: bounds.height,
      deviceScaleFactor: scale,
      mobile: false,
    });
  }
  await setCaptureViewport(bounds.width);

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
    await verifyViewport(page, bounds.width, bounds.height, scale);
    const png: Buffer = captureSession
      ? Buffer.from(
          (
            await captureSession.send("Page.captureScreenshot", {
              format: "png",
              clip: { ...bounds, scale: 1 },
              captureBeyondViewport: true,
            })
          ).data,
          "base64",
        )
      : await running.capture(bounds);
    assert.equal(png.readUInt32BE(16), bounds.width * scale, `Screen ${screen} PNG width`);
    assert.equal(png.readUInt32BE(20), bounds.height * scale, `Screen ${screen} PNG height`);
    writeFileSync(join(output, `${screen}.png`), png);
    if (screen === "B") await verifyHeader(page);
  }
  await verifyLab(page);
  await setCaptureViewport(420);
  await running.sizeWindow(420, bounds.height);
  hash.set("screen", "B");
  hash.delete("capture");
  await page.goto(new URL(`#${hash}`, page.url()).href);
  await expect(page.locator('[data-lab-scene][data-screen="B"]')).toBeVisible();
  await verifyViewport(page, 420, bounds.height, scale);
  await verifyHeader(page);
  assert.deepEqual(failures, []);
  console.log(`Wrote A.png through H.png to ${output}`);
} finally {
  try {
    await running?.close();
  } finally {
    rmSync(scratch, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
}
