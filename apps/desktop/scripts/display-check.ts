import { camera, press, setShading, tab } from "./core-controls.js";
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";

export async function changedPixels(page: Page, left: Buffer, right: Buffer): Promise<number> {
  return page.evaluate(
    async ([a, b]) => {
      async function pixels(base64: string): Promise<Uint8ClampedArray> {
        const image = await createImageBitmap(
          new Blob([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))], { type: "image/png" }),
        );
        const canvas = new OffscreenCanvas(image.width, image.height);
        const ctx = canvas.getContext("2d");
        if (!ctx) throw new Error("Cannot compare screenshots.");
        ctx.drawImage(image, 0, 0);
        image.close();
        return ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      }
      const [first, second] = await Promise.all([pixels(a), pixels(b)]);
      if (first.length !== second.length) throw new Error("Viewport dimensions changed.");
      let count = 0;
      for (let i = 0; i < first.length; i += 4)
        if (
          [0, 1, 2].some(
            (channel) => Math.abs((first[i + channel] ?? 0) - (second[i + channel] ?? 0)) > 12,
          )
        )
          count++;
      return count;
    },
    [left.toString("base64"), right.toString("base64")] as const,
  );
}

export async function hardwareRenderer(page: Page) {
  const gpu = await page.locator("#viewport canvas").evaluate((canvas) => {
    const gl = canvas instanceof HTMLCanvasElement && canvas.getContext("webgl2");
    const debug = gl && gl.getExtension("WEBGL_debug_renderer_info");
    if (!gl || !debug) throw new Error("Cannot identify editor GPU.");
    return String(gl.getParameter(debug.UNMASKED_RENDERER_WEBGL));
  });
  assert.doesNotMatch(gpu, /swiftshader|llvmpipe|softpipe|basic render|warp|software/i);
  return gpu;
}

export async function viewportScreenshot(page: Page) {
  const regions = page.locator(".shell-hud, .shell-outliner, .shell-deck, .viewport-anchors");
  const states = await regions.evaluateAll((nodes) =>
    nodes.map((node) => {
      if (!(node instanceof HTMLElement)) return null;
      const previous = node.style.visibility;
      node.style.visibility = "hidden";
      return previous;
    }),
  );
  try {
    return await page.locator("#viewport canvas").screenshot({ scale: "device" });
  } finally {
    await regions.evaluateAll(
      (nodes, visibility) =>
        nodes.forEach((node, index) => {
          if (node instanceof HTMLElement) node.style.visibility = visibility[index] ?? "";
        }),
      states,
    );
  }
}

export async function verifyDisplay(page: Page, directory: string): Promise<string> {
  mkdirSync(directory, { recursive: true });
  const gpu = await hardwareRenderer(page);
  const shot = () => viewportScreenshot(page);
  await tab(page, "Refine");
  await setShading(page, "Colour");
  await camera(page, "Front");
  await press(page, "Focus view");
  const studio = await shot();
  writeFileSync(join(directory, "studio.png"), studio);
  await setShading(page, "Clay");
  const clay = await shot();
  writeFileSync(join(directory, "clay.png"), clay);
  const difference = await changedPixels(page, studio, clay);
  assert.ok(difference > 1000, "studio paint differs from the clay surface");
  await setShading(page, "Silhouette");
  const silhouette = await shot();
  writeFileSync(join(directory, "silhouette.png"), silhouette);
  const angles = [silhouette];
  for (const angle of ["Side", "Back", "Three-quarter", "Portrait"]) {
    await camera(page, angle);
    const current = await shot();
    for (const previous of angles)
      assert.ok(
        (await changedPixels(page, previous, current)) > 200,
        "each camera angle changes the projection",
      );
    angles.push(current);
  }
  await camera(page, "Front");
  await setShading(page, "Colour");
  assert.ok(
    (await changedPixels(page, studio, await shot())) < 100,
    "studio restores the original paint and camera",
  );
  await page
    .getByRole("button", { name: /^Select .*head/i })
    .first()
    .click();
  const selected = await shot();
  await press(page, "Focus view");
  assert.ok(
    (await changedPixels(page, selected, await shot())) > 2000,
    "focus reframes the selected head",
  );
  await page.locator("#viewport").focus();
  await page.keyboard.press("Escape");
  await page.keyboard.press("f");
  await camera(page, "Front");
  await press(page, "Focus view");
  assert.ok(
    (await changedPixels(page, studio, await shot())) < 100,
    "F with an empty selection frames the whole character",
  );
  return gpu + ", studio/clay changed pixels " + difference;
}
