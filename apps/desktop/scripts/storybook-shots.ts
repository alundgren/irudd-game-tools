import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import type { Page } from "@playwright/test";
import { appDir } from "./electron.js";
import { measureLayout } from "./layout-audit.js";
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
  options: {
    scale: { type: "string", default: "1" },
    record: { type: "boolean" },
    compare: { type: "boolean" },
  },
  args: process.argv.slice(2).filter((arg) => arg !== "--"),
});
const scale = Number(values.scale);
assert.ok(Number.isSafeInteger(scale) && scale >= 1, "--scale must be a positive integer");
assert.ok(!(values.compare && values.record), "Choose --compare or --record.");
const baseline = join(appDir, "dist", "storybook", "baseline");
const output = values.record ? baseline : join(appDir, "dist", "storybook", "shots");
const started = performance.now();
const differences: string[] = [];
const layoutFailures: string[] = [];
let layoutMs = 0;

function compare(page: Page, before: Buffer, after: Buffer) {
  return page.evaluate(
    async ([before, after]) => {
      async function pixels(png: string) {
        const bitmap = await createImageBitmap(
          new Blob([Uint8Array.from(atob(png), (char) => char.charCodeAt(0))], {
            type: "image/png",
          }),
        );
        const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
        const context = canvas.getContext("2d");
        if (!context) throw new Error("Cannot decode the storybook capture.");
        context.drawImage(bitmap, 0, 0);
        bitmap.close();
        return context.getImageData(0, 0, canvas.width, canvas.height);
      }
      const [expected, actual] = await Promise.all([pixels(before), pixels(after)]);
      const { width, height, data } = actual;
      if (expected.width !== width || expected.height !== height)
        return { size: [expected.width, expected.height, width, height] } as const;
      const tile = 32;
      const columns = Math.ceil(width / tile);
      const rows = Math.ceil(height / tile);
      const changedByTile = new Uint32Array(columns * rows);
      const channels = [0, 1, 2, 3] as const;
      let changed = 0;
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const offset = 4 * (y * width + x);
          if (
            !channels.some(
              (channel) =>
                Math.abs((data[offset + channel] ?? 0) - (expected.data[offset + channel] ?? 0)) >
                8,
            )
          )
            continue;
          changed++;
          const index = Math.floor(y / tile) * columns + Math.floor(x / tile);
          changedByTile[index] = (changedByTile[index] ?? 0) + 1;
        }
      }
      let localRatio = 0;
      for (let row = 0; row < rows; row++) {
        for (let col = 0; col < columns; col++) {
          const area = Math.min(tile, width - col * tile) * Math.min(tile, height - row * tile);
          localRatio = Math.max(localRatio, (changedByTile[row * columns + col] ?? 0) / area);
        }
      }
      return { ratio: changed / (width * height), localRatio } as const;
    },
    [before.toString("base64"), after.toString("base64")] as const,
  );
}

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
      const layout = await measureLayout(page);
      layoutMs += layout.milliseconds;
      layoutFailures.push(...layout.failures.map((failure) => `${id}: ${failure}`));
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
      if (values.compare) {
        const file = join(baseline, `${id}.png`);
        if (!existsSync(file)) {
          differences.push(`${id}: baseline capture missing`);
          return;
        }
        const result = await compare(page, readFileSync(file), png);
        if ("size" in result)
          differences.push(
            `${id}: baseline ${result.size.slice(0, 2).join(" × ")}, capture ${result.size.slice(2).join(" × ")}`,
          );
        else if (result.ratio > 0.005 || result.localRatio > 0.015)
          differences.push(
            `${id}: ${(100 * result.ratio).toFixed(3)}% differing pixels, worst tile ${(100 * result.localRatio).toFixed(2)}%`,
          );
      }
    });
    console.log(`Storybook layout measurements took ${layoutMs.toFixed(2)} ms.`);
    assert.deepEqual(layoutFailures, []);
    assert.deepEqual(problems, []);
  },
  { offscreen: true },
);

console.log(
  `Wrote ${storyIds.length} PNGs at ${bounds.width * scale} × ${bounds.height * scale} to ${output} in ${Math.round(performance.now() - started)} ms.`,
);
if (values.compare) {
  for (const difference of differences) console.error(difference);
  if (differences.length) process.exitCode = 1;
  else console.log(`All ${storyIds.length} storybook captures match within tolerance.`);
}
