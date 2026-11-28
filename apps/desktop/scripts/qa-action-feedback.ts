import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { Page } from "@playwright/test";
import { createCreature, section, tab } from "./core-controls.js";
import { launchEditor, waitForEditor } from "./editor-session.js";
import { appEnvironment } from "./electron.js";

const [executable, directory, mode] = process.argv.slice(2).filter((argument) => argument !== "--");
if (!executable || !directory) throw new Error("Pass a packaged executable and capture directory.");
const shots = resolve(directory);
mkdirSync(shots, { recursive: true });
const scratch = mkdtempSync(join(tmpdir(), "irudd-action-qa-"));
const problems: string[] = [];
const app = await launchEditor(
  resolve(executable),
  ["--project", join(scratch, "project"), "--create", "--force-device-scale-factor=1"],
  join(scratch, "profile"),
  appEnvironment({ IRUDD_STATE_DIR: join(scratch, "state"), IRUDD_QA_SESSION: "1" }),
  problems,
  undefined,
  true,
);
const { page } = app;
const baseline = mode === "baseline";

function measure(page: Page) {
  return page.evaluateHandle(() => {
    const gaps: number[] = [];
    let last = performance.now();
    let request = 0;
    function frame() {
      const now = performance.now();
      gaps.push(now - last);
      last = now;
      request = requestAnimationFrame(frame);
    }
    request = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(request);
      return { longestGapMs: Math.round(Math.max(0, ...gaps)), frames: gaps.length };
    };
  });
}

try {
  await page.setViewportSize({ width: 1440, height: 900 });
  await waitForEditor(page);
  await createCreature(page, 1042, "Glider");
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
    const meter = await measure(page);
    await button.click();
    if (!baseline) {
      await page.locator(".shell-operation-progress [role=progressbar]").waitFor();
      await button.locator("[data-workshop-spinner]").waitFor();
      const pending = await button.boundingBox();
      assert.ok(
        idle && pending && Math.abs(idle.width - pending.width) <= 1,
        name + " resized while busy.",
      );
      if (name === "Shuffle body")
        await page.screenshot({ path: join(shots, "shuffle-busy.png"), scale: "css" });
    }
    await button.locator("[data-workshop-done]").waitFor({ timeout: 30_000 });
    const result = { action: name, ...(await meter.evaluate((stop) => stop())) };
    await meter.dispose();
    results.push(result);
    console.log(JSON.stringify(result));
    if (!baseline) {
      assert.ok(result.frames >= 3, name + " should paint throughout the operation.");
      assert.ok(result.longestGapMs < 950, name + " should split the hide bake across frames.");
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
    await page.screenshot({ path: join(shots, "export-progress-1024.png"), scale: "css" });
    await cancel.click();
    await page.getByText("Export cancelled", { exact: true }).waitFor();
  }
  assert.deepEqual(problems, []);
  writeFileSync(join(shots, "frame-gaps.json"), JSON.stringify(results, null, 2) + "\n");
} finally {
  await app.close();
}
