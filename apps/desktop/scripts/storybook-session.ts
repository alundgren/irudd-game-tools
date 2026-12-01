import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Browser, CDPSession, Page } from "@playwright/test";
import { build } from "../../../tools/build/warnings.js";
import { storyIds, type StoryId } from "../src/renderer/storybook/catalog.js";
import { launchEditor, type Running } from "./editor-session.js";
import { appDir, appEnvironment, ensureElectron } from "./electron.js";

export const bounds = { x: 0, y: 0, width: 1120, height: 720 };
export const focusable = "button, input:not([type=hidden]), a[href], [tabindex]";
export const sample = (state: string) => `[data-story-sample][data-story-state="${state}"]`;

export async function withStorybook(
  run: (running: Running, problems: string[]) => Promise<void>,
  { visible = false, offscreen = false } = {},
) {
  const scratch = mkdtempSync(join(tmpdir(), "irudd-storybook-"));
  const renderer = join(scratch, "dist", "renderer");
  const problems: string[] = [];
  let running: Running | undefined;
  try {
    await build({
      configFile: join(appDir, "scripts", "storybook-vite.ts"),
      logLevel: "error",
      build: { outDir: renderer },
    });
    writeFileSync(
      join(scratch, "package.json"),
      JSON.stringify({ main: "main.mjs", type: "module" }),
    );
    writeFileSync(
      join(scratch, "main.mjs"),
      `
import { app, BrowserWindow } from "electron";
import { fileURLToPath } from "node:url";
app.on("window-all-closed", () => app.quit());
app.whenReady().then(async () => {
  const window = new BrowserWindow({
    width: ${bounds.width}, height: ${bounds.height}, useContentSize: true, show: ${visible},
    enableLargerThanScreen: true,
    webPreferences: { backgroundThrottling: false, zoomFactor: 1, offscreen: ${offscreen} },
  });
  await window.loadFile(fileURLToPath(new URL("./dist/renderer/index.html", import.meta.url)), { hash: "capture" });
}).catch(error => { console.error(error); app.exit(1); });
`,
    );
    running = await launchEditor(
      ensureElectron(),
      ["--force-device-scale-factor=1"],
      join(scratch, "profile"),
      appEnvironment(),
      problems,
      scratch,
      visible,
    );
    running.page.setDefaultTimeout(5_000);
    await run(running, problems);
  } finally {
    try {
      await running?.close();
    } finally {
      rmSync(scratch, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    }
  }
}

export async function logGpu(browser: Browser) {
  const cdp = await browser.newBrowserCDPSession();
  try {
    const { gpu } = await cdp.send("SystemInfo.getInfo");
    const compositing = String(gpu.featureStatus?.["gpu_compositing"] ?? "unknown");
    const rasterization = String(gpu.featureStatus?.["rasterization"] ?? "unknown");
    const renderer = gpu.devices[0]?.deviceString ?? "unknown device";
    const fallback = compositing === "enabled" ? "" : " (software compositing fallback)";
    console.log(
      `GPU compositing: ${compositing}; rasterization: ${rasterization}; ${renderer}${fallback}`,
    );
  } finally {
    await cdp.detach();
  }
}

export async function openStory(page: Page, id: StoryId, capture = true) {
  const hash = new URLSearchParams({ entry: id });
  if (capture) hash.set("capture", "");
  await page.evaluate((hash) => {
    location.hash = hash;
  }, hash.toString());
  await page.locator(`[data-story-entry="${id}"]`).waitFor();
}

export async function renderedFrame(page: Page) {
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all(Array.from(document.images, (image) => image.decode()));
    await new Promise<void>((done) =>
      requestAnimationFrame(() => requestAnimationFrame(() => done())),
    );
  });
}

export async function cssSession(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("DOM.enable");
  await cdp.send("CSS.enable");
  return cdp;
}

export async function matchingNodes(cdp: CDPSession, selector: string) {
  const { root } = await cdp.send("DOM.getDocument");
  return (await cdp.send("DOM.querySelectorAll", { nodeId: root.nodeId, selector })).nodeIds;
}

export function forcePseudo(cdp: CDPSession, nodeId: number, ...forcedPseudoClasses: string[]) {
  return cdp.send("CSS.forcePseudoState", { nodeId, forcedPseudoClasses });
}

export async function visitStories(page: Page, run: (id: StoryId) => Promise<void>) {
  for (const id of storyIds) {
    await openStory(page, id);
    await run(id);
  }
}
