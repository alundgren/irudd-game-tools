import assert from "node:assert/strict";
import { isJson, isJsonObject } from "@irudd/document";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { callEditor, launchEditor } from "./editor-session.js";
import { appEnvironment } from "./electron.js";
import { selectPart, tab } from "./core-controls.js";
import { countControls } from "./window-controls.js";

const [, , main, branch] = process.argv;
if (!main || !branch) throw new Error("Pass the packaged main and branch executables.");

const root = mkdtempSync(join(tmpdir(), "irudd-clutter-"));
const stages = ["Start", "Draft", "Refine", "Test", "Export"] as const;
const fixtures = [
  { name: "feline", starter: "feline-worker" },
  { name: "adult", starter: "human-adult", seed: 4242 },
  { name: "creature", starter: "creature-plan", seed: 4242 },
] as const;

let missed = 0;
for (const { name, ...fixture } of fixtures) {
  let mainTotal = 0;
  for (const [build, exe] of [
    ["main", main],
    ["branch", branch],
  ] as const) {
    const directory = join(root, name, build);
    const problems: string[] = [];
    const run = await launchEditor(
      exe,
      ["--project", join(directory, "project"), "--create", "--force-device-scale-factor=1"],
      join(directory, "profile"),
      appEnvironment({ IRUDD_STATE_DIR: join(directory, "state"), IRUDD_QA_SESSION: "1" }),
      problems,
      undefined,
      true,
    );
    try {
      const { page } = run;
      await run.sizeWindow(1440, 900);
      await page.emulateMedia({ reducedMotion: "reduce" });
      const security = await run.observeReload();
      const result = await callEditor(page, "start", {
        ...fixture,
        documentId: `doc-clutter-${name}`,
        requestId: `clutter-${name}`,
      });
      assert.ok(isJson(result) && isJsonObject(result) && isJsonObject(result["result"]));
      assert.equal(result["result"]["kind"], "committed");
      await page.reload();
      await page.locator('body[data-ready="true"]').waitFor({ timeout: 90_000 });
      const renderer = await page
        .locator("#viewport canvas")
        .first()
        .evaluate((canvas) => {
          if (!(canvas instanceof HTMLCanvasElement)) return "";
          const gl = canvas.getContext("webgl2");
          const debug = gl?.getExtension("WEBGL_debug_renderer_info");
          return gl && debug ? String(gl.getParameter(debug.UNMASKED_RENDERER_WEBGL)) : "";
        });
      assert.ok(renderer);
      assert.doesNotMatch(renderer, /swiftshader|software|llvmpipe|warp/i);
      if (build === "main") {
        await page.locator("#outliner [data-part]").first().click();
        const count = await countControls(page);
        mainTotal = count.total;
        console.log(JSON.stringify({ name, build, renderer, ...count }));
      } else {
        await tab(page, "Refine");
        const row = page.locator("[role=treeitem][data-part-id]").first();
        if (!(await row.isVisible())) await page.locator("#viewport").press("o");
        const part = await row.getAttribute("data-part-id");
        assert.ok(part);
        await selectPart(page, part);
        await page.mouse.move(0, 0);
        const cap = Math.floor(mainTotal / 2);
        for (const stage of stages) {
          await tab(page, stage);
          const count = await countControls(page);
          if (count.total > cap) missed++;
          console.log(JSON.stringify({ name, build, stage, cap, renderer, ...count }));
        }
      }
      assert.deepEqual(await security(), { requests: [], violations: [] });
      assert.deepEqual(problems, []);
    } finally {
      await run.close();
    }
  }
}
assert.equal(missed, 0, `${missed} fixture stages exceeded their main-build cap.`);
