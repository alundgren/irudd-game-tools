import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { Locator } from "@playwright/test";
import { revealProgressAfter } from "../src/renderer/action-feedback.js";
import { createCreature, section, tab } from "./core-controls.js";
import { hardwareRenderer } from "./display-check.js";
import { launchEditor, waitForEditor } from "./editor-session.js";
import { appEnvironment } from "./electron.js";

const [executable, directory, mode] = process.argv.slice(2).filter((argument) => argument !== "--");
if (!executable || !directory) throw new Error("Pass a packaged executable and capture directory.");
const shots = resolve(directory);
mkdirSync(shots, { recursive: true });
const scratch = mkdtempSync(join(tmpdir(), "irudd-action-qa-"));
const problems: string[] = [];
const baseline = mode === "baseline";
const state = join(scratch, "state");
const app = await launchEditor(
  resolve(executable),
  [
    ...(baseline ? ["--project", join(scratch, "project"), "--create"] : []),
    "--force-device-scale-factor=1",
  ],
  join(scratch, "profile"),
  appEnvironment({ IRUDD_STATE_DIR: state, IRUDD_QA_SESSION: "1" }),
  problems,
  undefined,
  true,
);
const { page } = app;

function measure(button: Locator) {
  return button.evaluateHandle((element, delay) => {
    const gaps: number[] = [];
    const tasks: number[] = [];
    let clickedAt: number | undefined;
    let completedAt: number | undefined;
    let progressMs: number | null = null;
    let deadlineFrameMs: number | null = null;
    let pendingWidth: number | null = null;
    element.addEventListener("click", () => (clickedAt = performance.now()), {
      capture: true,
      once: true,
    });
    function sampleFeedback() {
      if (clickedAt === undefined) return;
      if (document.querySelector(".shell-operation-progress [role=progressbar]")?.checkVisibility())
        progressMs ??= performance.now() - clickedAt;
      if (element.querySelector("[data-workshop-spinner]"))
        pendingWidth = element.getBoundingClientRect().width;
      if (element.querySelector("[data-workshop-done]")) completedAt ??= performance.now();
    }
    const feedback = new MutationObserver(sampleFeedback);
    feedback.observe(document.body, { childList: true, subtree: true });
    const observer = new PerformanceObserver((list) => {
      for (const task of list.getEntries()) tasks.push(task.duration);
    });
    observer.observe({ type: "longtask" });
    let last = performance.now();
    let request = 0;
    function frame() {
      const now = performance.now();
      if (clickedAt !== undefined && now - clickedAt >= delay) deadlineFrameMs ??= now - clickedAt;
      gaps.push(now - last);
      last = now;
      request = requestAnimationFrame(frame);
    }
    request = requestAnimationFrame(frame);
    return () => {
      sampleFeedback();
      feedback.disconnect();
      cancelAnimationFrame(request);
      for (const task of observer.takeRecords()) tasks.push(task.duration);
      observer.disconnect();
      return {
        elapsedMs:
          clickedAt === undefined || completedAt === undefined ? null : completedAt - clickedAt,
        progressMs,
        deadlineFrameMs,
        pendingWidth,
        longestGapMs: Math.round(Math.max(0, ...gaps)),
        longestTaskMs: Math.round(Math.max(0, ...tasks)),
        frames: gaps.length,
      };
    };
  }, revealProgressAfter);
}

try {
  await page.setViewportSize({ width: 1440, height: 900 });
  await waitForEditor(page);
  await createCreature(page, 1042, "Glider");
  console.log("Action feedback GPU", await hardwareRenderer(page));
  await page.locator('[data-stage="draft"].workshop-shell').waitFor({ timeout: 30_000 });
  await page.evaluate(() => {
    const random = crypto.getRandomValues.bind(crypto);
    crypto.getRandomValues = (buffer) => {
      if (buffer instanceof Uint32Array && buffer.length === 1) {
        buffer[0] = 34819;
        return buffer;
      }
      return random(buffer);
    };
  });
  if (!baseline) {
    for (const name of ["Limbs", "Draw variation"]) {
      const look = page.getByRole("button", { name, exact: true });
      await look.click();
      await look.locator("[data-pending]").waitFor({ state: "hidden" });
      assert.equal(await look.locator("[data-workshop-done]").count(), 0);
    }
    const body = page.getByRole("tab", { name: "Body plan", exact: true });
    if (await body.count()) await body.last().click();
  }

  const results = [];
  for (const [stage, name] of [
    ["Draft", "Apply wing details"],
    ["Draft", "Shuffle body"],
    ["Refine", "Generate coat"],
  ] as const) {
    await tab(page, stage);
    if (name === "Apply wing details") {
      await section(page, "Wings");
      const group = page
        .getByRole("button", { name: /^(Edit selected group|Wing shape)$/ })
        .first();
      if ((await group.count()) && (await group.getAttribute("aria-expanded")) !== "true")
        await group.click();
      await page.getByRole("slider", { name: "Wing rise", exact: true }).press("ArrowRight");
    }
    const button = page.getByRole("button", { name, exact: true });
    await button.hover();
    if (!baseline && name === "Generate coat") {
      await page.waitForFunction(() =>
        Array.from(
          document.querySelectorAll<HTMLButtonElement>("[data-workshop-edit-preview]"),
        ).some((button) => button.title.startsWith("Coat:")),
      );
      await page.screenshot({ path: join(shots, "coat-hover.png"), scale: "css" });
    }
    if (!baseline && name === "Shuffle body")
      await page.waitForFunction(() => document.querySelector('[title="Whole body"]'));
    const idle = await button.boundingBox();
    const meter = await measure(button);
    await button.click();
    if (!baseline && name === "Shuffle body") {
      const spinner = button.locator("[data-workshop-spinner]");
      const done = button.locator("[data-workshop-done]");
      await spinner.or(done).first().waitFor();
      if (await spinner.isVisible())
        await page.screenshot({ path: join(shots, "shuffle-busy.png"), scale: "css" });
    }
    await button.locator("[data-workshop-done]").waitFor({ timeout: 30_000 });
    const result = { action: name, ...(await meter.evaluate((stop) => stop())) };
    await meter.dispose();
    results.push(result);
    console.log(JSON.stringify(result));
    if (!baseline) {
      assert.ok(result.elapsedMs !== null, name + " should finish on the same button.");
      if (
        result.elapsedMs >= revealProgressAfter + 50 ||
        result.progressMs !== null ||
        result.pendingWidth !== null
      ) {
        assert.ok(result.progressMs !== null, name + " should show operation progress.");
        const deadline = (result.deadlineFrameMs ?? revealProgressAfter) + Math.ceil(1000 / 60);
        assert.ok(
          result.progressMs <= deadline,
          `${name} first showed progress at ${result.progressMs.toFixed(1)} ms, after the ${deadline.toFixed(1)} ms deadline.`,
        );
        assert.ok(result.pendingWidth !== null, name + " should show a button spinner.");
        assert.ok(
          idle && Math.abs(idle.width - result.pendingWidth) <= 1,
          name + " resized while busy.",
        );
      }
      assert.ok(result.frames >= 3, name + " should paint throughout the operation.");
      if (name === "Generate coat") {
        await page.screenshot({ path: join(shots, "coat-done.png"), scale: "css" });
        await page.getByText("Hold B to see before", { exact: false }).first().waitFor();
        await button.locator("[data-workshop-done]").waitFor({ state: "hidden" });
        await page.screenshot({ path: join(shots, "coat-after.png"), scale: "css" });
        await page.keyboard.down("b");
        await page.screenshot({ path: join(shots, "coat-before.png"), scale: "css" });
        await page.keyboard.up("b");
      } else {
        await button.locator("[data-workshop-done]").waitFor({ state: "hidden" });
        await page.waitForTimeout(75);
      }
    }
  }
  if (!baseline) {
    await page.setViewportSize({ width: 1024, height: 700 });
    await tab(page, "Export");
    await page.locator("#export").click();
    const cancel = page
      .locator(".shell-operation-progress")
      .getByRole("button", { name: "Cancel", exact: true });
    await cancel.waitFor();
    await page.locator("#export [data-workshop-spinner]").waitFor();
    const bounds = await cancel.boundingBox();
    assert.ok(bounds && bounds.x >= 0 && bounds.x + bounds.width <= 1024);
    assert.ok(bounds.y >= 0 && bounds.y + bounds.height <= 700);
    const placement = await cancel.evaluate((button) => {
      const strip = button.closest(".shell-operation-progress");
      const viewport = strip?.parentElement;
      if (!strip || !viewport) throw new Error("Export progress is missing its viewport.");
      const host = viewport.getBoundingClientRect();
      const rect = strip.getBoundingClientRect();
      const style = getComputedStyle(viewport);
      const left = Number.parseFloat(style.getPropertyValue("--viewport-safe-left")) || 0;
      const width =
        Number.parseFloat(style.getPropertyValue("--viewport-safe-width")) || host.width;
      return { center: rect.x + rect.width / 2, expected: host.x + left + width / 2 };
    });
    assert.ok(
      Math.abs(placement.center - placement.expected) <= 8,
      "The progress strip should be centered inside the visible viewport. " +
        JSON.stringify(placement),
    );
    await page.screenshot({ path: join(shots, "export-progress-1024.png"), scale: "css" });
    await cancel.click();
    await page.getByText("Export cancelled", { exact: true }).waitFor();
    const exports = join(state, "exports");
    const exportFiles = () =>
      existsSync(exports)
        ? readdirSync(exports, { recursive: true, encoding: "utf8" }).filter((file) =>
            file.endsWith(".glb"),
          )
        : [];
    assert.deepEqual(exportFiles(), []);
    await tab(page, "Refine");
    await page.keyboard.press("Control+k");
    await page.getByRole("combobox", { name: "Search workshop commands" }).fill("Export GLB");
    await page.keyboard.press("Enter");
    await page
      .locator("[role=status]")
      .filter({ hasText: /Exported .*exports.*\.glb/ })
      .first()
      .waitFor();
    assert.equal(exportFiles().length, 1);
    assert.equal(await page.locator("[data-workshop-toasts]").getByText("Export GLB").count(), 0);
  }
  writeFileSync(join(shots, "frame-gaps.json"), JSON.stringify(results, null, 2) + "\n");
  assert.deepEqual(problems, []);
  if (!baseline)
    for (const { action, longestGapMs } of results)
      assert.ok(longestGapMs < 950, action + " should split the mesh build across frames.");
} finally {
  await app.close(baseline ? undefined : { discardUntitled: true });
  rmSync(scratch, { recursive: true, force: true });
}
