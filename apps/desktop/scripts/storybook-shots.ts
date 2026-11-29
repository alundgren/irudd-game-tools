import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { appDir } from "./electron.js";
import {
  bounds,
  cssSession,
  forcePseudo,
  logGpu,
  matchingNodes,
  renderedFrame,
  sample,
  visitStories,
  withStorybook,
} from "./storybook-session.js";
import { storyIds } from "../src/renderer/storybook/catalog.js";

const { values } = parseArgs({
  options: { scale: { type: "string", default: "1" }, record: { type: "boolean" } },
});
const scale = Number(values.scale);
assert.ok(Number.isSafeInteger(scale) && scale >= 1, "--scale must be a positive integer");
const output = join(appDir, "dist", "storybook", values.record ? "baseline" : "shots");
const started = performance.now();

await withStorybook(
  async ({ page, browser }, problems) => {
    await logGpu(browser);
    const cdp = await cssSession(page);
    if (scale > 1) {
      await cdp.send("Emulation.setDeviceMetricsOverride", {
        width: bounds.width,
        height: bounds.height,
        deviceScaleFactor: scale,
        mobile: false,
      });
    }
    mkdirSync(output, { recursive: true });
    await visitStories(page, async (id) => {
      for (const [state, pseudoclasses] of [
        ["hover", ["hover"]],
        ["pressed", ["hover", "active"]],
        ["focus-visible", ["focus", "focus-visible"]],
      ] as const) {
        const selector = `${sample(state)} :is(button, input:not([type=hidden]), [role=tab], [role=combobox])`;
        for (const nodeId of await matchingNodes(cdp, selector))
          await forcePseudo(cdp, nodeId, ...pseudoclasses);
      }
      if (id === "button") {
        await page.getByRole("button", { name: "Prepare export" }).click();
        await page.locator("[data-workshop-spinner]").waitFor();
        await page.getByRole("button", { name: "Save variation" }).click();
        await page.locator("[data-workshop-done]").waitFor();
      }
      if (id === "dropdown") {
        const trigger = page.locator(`${sample("open")} [data-slot="select-trigger"]`);
        if ((await trigger.getAttribute("aria-expanded")) !== "true")
          await trigger.press("ArrowDown");
        await page.getByRole("option", { name: "Chalk" }).hover();
        await page.locator('[data-choice="Chalk"][data-highlighted]').waitFor();
      }
      if (id === "slider") {
        const thumb = await page
          .locator(`${sample("dragging")} [data-slot="slider-thumb"]`)
          .boundingBox();
        assert.ok(thumb, "visible slider thumb");
        await page.mouse.move(thumb.x + thumb.width / 2, thumb.y + thumb.height / 2);
        await page.mouse.down();
        await page
          .locator(`${sample("dragging")} [data-slot="slider-thumb"][data-dragging]`)
          .waitFor();
      } else if (id !== "dropdown") {
        await page.mouse.move(0, 0);
      }
      if (id === "toast") {
        for (const state of ["success", "info", "warning", "error", "loading", "default"]) {
          const area = page.locator(sample(state));
          const toast = area.locator(`[data-slot="toast"][data-type="${state}"]`);
          await toast.waitFor();
          const [sampleBounds, toastBounds] = await Promise.all([
            area.boundingBox(),
            toast.boundingBox(),
          ]);
          assert.ok(
            sampleBounds &&
              toastBounds &&
              toastBounds.x >= sampleBounds.x &&
              toastBounds.y >= sampleBounds.y &&
              toastBounds.x + toastBounds.width <= sampleBounds.x + sampleBounds.width &&
              toastBounds.y + toastBounds.height <= sampleBounds.y + sampleBounds.height,
            `${state} toast fits its sample`,
          );
        }
      }
      await renderedFrame(page);
      const viewport = await page.evaluate(() => ({
        width: innerWidth,
        height: innerHeight,
        scale: devicePixelRatio,
        scrollWidth: document.documentElement.scrollWidth,
        scrollHeight: document.documentElement.scrollHeight,
      }));
      assert.deepEqual(
        viewport,
        {
          width: bounds.width,
          height: bounds.height,
          scale,
          scrollWidth: bounds.width,
          scrollHeight: bounds.height,
        },
        `${id} fits the capture viewport`,
      );
      const png = Buffer.from(
        (
          await cdp.send("Page.captureScreenshot", {
            format: "png",
            clip: { ...bounds, scale: 1 },
            captureBeyondViewport: true,
          })
        ).data,
        "base64",
      );
      assert.equal(png.readUInt32BE(16), bounds.width * scale, `${id} PNG width`);
      assert.equal(png.readUInt32BE(20), bounds.height * scale, `${id} PNG height`);
      writeFileSync(join(output, `${id}.png`), png);
      if (id === "slider") await page.mouse.up();
    });
    assert.deepEqual(problems, []);
  },
  { offscreen: true },
);

console.log(
  `Wrote ${storyIds.length} PNGs at ${bounds.width * scale} × ${bounds.height * scale} to ${output} in ${Math.round(performance.now() - started)} ms.`,
);
