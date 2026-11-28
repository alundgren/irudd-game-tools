import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build } from "vite-plus";
import { launchEditor, type Running } from "./editor-session.js";
import { appDir, appEnvironment, electronExecutable } from "./electron.js";

const started = performance.now();
const production = readFileSync(join(appDir, "dist", "renderer", "index.html"), "utf8");
const metas = production.match(/<meta\b[^>]*>/gi) ?? [];
const scratch = mkdtempSync(join(tmpdir(), "irudd-workshop-design-"));
const renderer = join(scratch, "dist", "renderer");
let running: Running | undefined;
try {
  await build({
    configFile: false,
    root: appDir,
    base: "./",
    logLevel: "error",
    build: {
      outDir: renderer,
      emptyOutDir: true,
      modulePreload: false,
      cssCodeSplit: false,
      target: "es2024",
      rolldownOptions: {
        input: join(appDir, "test", "ui", "design-system-fixture.tsx"),
        output: { entryFileNames: "fixture.js", assetFileNames: "assets/[name][extname]" },
      },
    },
  });
  writeFileSync(
    join(renderer, "index.html"),
    `<!doctype html>
<html lang="en" data-workshop-theme><head>
${metas.join("\n")}
<title>Workshop design system QA</title>
<link rel="stylesheet" href="./assets/style.css">
</head><body><main id="root"></main><script type="module" src="./fixture.js"></script></body></html>
`,
  );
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
    width: 1040, height: 760, show: process.env["IRUDD_QA_VISIBLE"] === "1",
    webPreferences: { backgroundThrottling: false },
  });
  await window.loadFile(fileURLToPath(new URL("./dist/renderer/index.html", import.meta.url)));
}).catch(error => { console.error(error); app.exit(1); });
`,
  );

  const problems: string[] = [];
  running = await launchEditor(
    electronExecutable(),
    [],
    join(scratch, "profile"),
    appEnvironment(),
    problems,
    scratch,
    true,
  );
  const { page, browser } = running;
  page.setDefaultTimeout(5_000);
  const requests: string[] = [];
  page.on("request", (request) => {
    if (/^https?:/.test(request.url())) requests.push(request.url());
  });

  const fonts = await page.evaluate(async () => {
    const faces = [
      "400 18px Bungee",
      "400 16px Barlow",
      "500 16px Barlow",
      "600 16px Barlow",
      "700 16px Barlow",
      '600 14px "Barlow Condensed"',
      '700 14px "Barlow Condensed"',
      '500 12px "JetBrains Mono"',
    ];
    return (await Promise.all(faces.map((face) => document.fonts.load(face, "Workshop")))).map(
      ([face]) => face?.status,
    );
  });
  assert.deepEqual(fonts, Array<string>(8).fill("loaded"));

  const grid = page.getByRole("switch", { name: "Show grid" });
  await grid.press("Space");
  assert.equal(await grid.getAttribute("aria-checked"), "true");
  const wireframe = page.getByRole("button", { name: "Wireframe" });
  await wireframe.press("Space");
  assert.equal(await wireframe.getAttribute("aria-pressed"), "true");
  const span = page.getByRole("slider", { name: "Wingspan" });
  await span.press("ArrowRight");
  assert.equal(await span.inputValue(), "33");
  await page.getByRole("tab", { name: "Body" }).press("ArrowRight");
  assert.equal(
    await page.getByRole("tab", { name: "Surface" }).getAttribute("aria-selected"),
    "true",
  );
  await page.getByRole("button", { name: "Atlas drafting" }).click();
  await page.getByText("Agent connection").waitFor({ state: "visible" });
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Notify" }).click();
  await page.getByRole("button", { name: "Dismiss View restored" }).waitFor({ state: "visible" });
  await page.waitForFunction(() => {
    const pin = document.querySelector("[data-workshop-pin]");
    return pin !== null && getComputedStyle(pin).clipPath === "none";
  });

  const visual = await page.evaluate(() => {
    function style(selector: string, pseudo?: string) {
      const target = document.querySelector(selector);
      if (!target) throw new Error(`Missing ${selector}`);
      return getComputedStyle(target, pseudo);
    }
    const moves = '[data-slot="button"][data-tier="1"]';
    const detail = '[data-slot="button"][data-tier="3"]';
    const pin = document.querySelector("[data-workshop-pin]");
    return {
      heights: [
        style(`${moves}[data-tone="primary"]`).height,
        style(`${moves}:not([data-tone])`).height,
        style('[data-size="hud"]').height,
        style(detail).height,
      ],
      outline: style(`${moves}:not([data-tone])`).borderTopColor,
      secondaryText: style(`${moves}:not([data-tone])`).color,
      primaryFill: style(`${moves}[data-tone="primary"]`).backgroundColor,
      pressedFill: style('[data-slot="toggle"][data-pressed]').backgroundColor,
      checkedFill: style('[data-slot="switch"][data-checked]').backgroundColor,
      detailBorder: style(detail).borderTopColor,
      draftInput: style('[data-slot="input"]').borderTopStyle,
      track: style('[data-slot="slider-track"]').height,
      thumb: style('[data-slot="slider-thumb"]').width,
      draftGhost: style('[data-slot="slider-thumb"]', "::after").borderTopStyle,
      chip: style('[data-workshop-presence][data-author="agent"]').height,
      pulse: style("[data-workshop-pulse]").animationName,
      stamp: style("[data-workshop-toast-stamp]").width,
      pin: pin === null ? null : Math.round(pin.getBoundingClientRect().x),
      pinClip: style("[data-workshop-pin]").clipPath,
    };
  });
  assert.deepEqual(visual, {
    heights: ["56px", "44px", "30px", "28px"],
    outline: "rgb(101, 122, 113)",
    secondaryText: "rgb(236, 244, 240)",
    primaryFill: "rgb(53, 181, 111)",
    pressedFill: "rgb(53, 181, 111)",
    checkedFill: "rgb(53, 181, 111)",
    detailBorder: "rgba(0, 0, 0, 0)",
    draftInput: "dashed",
    track: "8px",
    thumb: "18px",
    draftGhost: "dashed",
    chip: "34px",
    pulse: "workshop-pulse",
    stamp: "44px",
    pin: 65,
    pinClip: "none",
  });

  await page.emulateMedia({ reducedMotion: "reduce" });
  const secondary = page.getByRole("button", { name: "Draw variation" });
  await secondary.hover();
  assert.equal(
    await secondary.evaluate((element) => getComputedStyle(element).borderTopColor),
    "rgb(77, 255, 154)",
  );
  await page.mouse.move(0, 0);
  await secondary.press("Tab");
  await page.keyboard.press("Shift+Tab");
  assert.equal(
    await secondary.evaluate(
      (element) => element.matches(":focus-visible") && getComputedStyle(element).borderTopColor,
    ),
    "rgb(77, 255, 154)",
  );
  const largeNeonFills = await page.evaluate(() => {
    const probe = document.createElement("span");
    probe.style.color = "var(--phosphor)";
    document.body.append(probe);
    const phosphor = getComputedStyle(probe).color;
    probe.remove();
    const large = (width: number, height: number) => width * height > 2_000;
    return [...document.querySelectorAll("*")].flatMap((element) => {
      const { width, height } = element.getBoundingClientRect();
      if (!width || !height) return [];
      const label = element.getAttribute("data-slot") ?? element.tagName.toLowerCase();
      return [null, "::before", "::after"].flatMap((pseudo) => {
        const style = getComputedStyle(element, pseudo);
        const hasLargeFill = pseudo
          ? style.content !== "none" &&
            large(Number.parseFloat(style.width), Number.parseFloat(style.height))
          : large(width, height);
        return hasLargeFill && style.backgroundColor === phosphor ? [label + (pseudo ?? "")] : [];
      });
    });
  });
  assert.deepEqual(largeNeonFills, [], "Phosphor backgrounds may cover up to 2,000 square pixels");
  assert.equal(await page.evaluate(() => document.getAnimations().length), 0);
  const crossfade = await page.locator("#camera").evaluate((camera) => {
    camera.setAttribute("data-workshop-motion", "camera-crossfade");
    const style = getComputedStyle(camera);
    return [style.animationName, style.animationDuration, document.getAnimations().length];
  });
  assert.deepEqual(crossfade, ["workshop-fade", "0.12s", 1]);
  await page.waitForFunction(() => document.getAnimations().length === 0);

  const security = await page.evaluate(() => ({
    csp: document.documentElement.dataset["cspViolation"] ?? null,
    styles: document.querySelectorAll("style").length,
    injected: document.documentElement.dataset["injectedStyle"] ?? null,
    external: performance.getEntriesByType("resource").filter(({ name }) => /^https?:/.test(name))
      .length,
  }));
  assert.deepEqual(security, { csp: null, styles: 0, injected: null, external: 0 });
  assert.deepEqual(requests, []);
  assert.deepEqual(problems, []);

  const cdp = await browser.newBrowserCDPSession();
  const system: unknown = await cdp.send("SystemInfo.getInfo");
  const gpu = typeof system === "object" && system !== null && "gpu" in system ? system.gpu : null;
  const features =
    typeof gpu === "object" && gpu !== null && "featureStatus" in gpu ? gpu.featureStatus : null;
  const compositing =
    typeof features === "object" && features !== null && "gpu_compositing" in features
      ? features.gpu_compositing
      : "unknown";
  const frame = await running.capture({ x: 0, y: 0, width: 1000, height: 700 });
  assert.equal(frame.subarray(1, 4).toString(), "PNG");
  console.log(
    `Design-system gate passed in ${Math.round(performance.now() - started)} ms. GPU compositing: ${String(compositing)}${compositing === "enabled" ? "" : " (software fallback)"}. Eight local fonts, zero CSP violations or external requests.`,
  );
} finally {
  try {
    await running?.close();
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}
