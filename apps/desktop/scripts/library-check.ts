import { openExample } from "./core-controls.js";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { connect, type WorkshopClient } from "@irudd/workshop/client";
import { isJsonObject } from "@irudd/document";
import { callEditor, launchEditor, type Running } from "./editor-session.js";
import { appEnvironment } from "./electron.js";

export async function checkLibrary(executable: string, output?: string): Promise<void> {
  const root = mkdtempSync(join(tmpdir(), "irudd-player-library-"));
  const problems: string[] = [];
  let app: Running | undefined;
  let agent: WorkshopClient | undefined;
  const stateDir = join(root, "state");
  try {
    app = await launchEditor(
      executable,
      ["--project", join(root, "project"), "--create", "--force-device-scale-factor=1"],
      join(root, "profile"),
      appEnvironment({ IRUDD_STATE_DIR: stateDir }),
      problems,
      undefined,
      true,
    );
    await app.sizeWindow(1440, 900);
    const { page } = app;
    const security = await app.observeReload();
    await openExample(page, "marsh-draw-3");
    await page.locator('[data-stage="draft"]').waitFor();
    await page.keyboard.press("Alt+5");
    await page.getByRole("button", { name: "Export GLB", exact: true }).click();
    await page.getByText("Workshop export:", { exact: false }).waitFor({ timeout: 30_000 });
    const shellBounds = await page.locator(".shell-library-view").boundingBox();
    const libraryBounds = await page.locator("#library").boundingBox();
    assert.ok(shellBounds && libraryBounds);
    assert.equal(libraryBounds.x, shellBounds.x, "the Library starts at the window's content edge");
    assert.equal(libraryBounds.width, shellBounds.width, "the Library uses the available width");
    assert.match(await page.locator("#status").innerText(), /^Exported .+\.glb\.$/);
    const player = page.locator("#player-controls");
    const paired = await callEditor(page, "pair.agent", {
      agent: "library-qa",
      name: "Library QA",
    });
    assert.ok(
      !!paired &&
        typeof paired === "object" &&
        "credentialFile" in paired &&
        typeof paired.credentialFile === "string",
    );
    agent = await connect({
      credential: { role: "agent", file: paired["credentialFile"] },
      stateDir,
    });
    let read = await agent.call("session.read", {});
    const deadline = Date.now() + 6_000;
    while (read.state.control !== "idle" && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 80));
      read = await agent.call("session.read", {});
    }
    const names = Array.isArray(read.snapshot)
      ? read.snapshot.filter(isJsonObject).map((entry) => entry["label"])
      : [];
    for (const name of ["Open GLB…", "Save inspection sheet"])
      assert.ok(!names.includes(name), name);
    for (const name of ["Camera", "Surface", "Inspection sheet"])
      assert.ok(names.includes(name), name);
    const result = await agent.call("session.act", {
      stamp: read.state.stamp,
      intent: "look",
      steps: [
        { ref: "Camera", action: "setValue", args: ["front"] },
        { ref: "Surface", action: "setValue", args: ["clay"] },
        { ref: "Inspection sheet", action: "press" },
      ],
    });
    assert.equal(result.status, "completed", JSON.stringify(result));
    assert.equal(result.completedSteps, 3);
    const camera = player.getByRole("combobox", { name: "Camera", exact: true });
    assert.equal((await camera.textContent())?.trim(), "Front");
    await player.locator(".pl-shots img").first().waitFor({ timeout: 30_000 });
    const shots = player.locator(".pl-shots");
    assert.ok((await shots.locator("img").count()) > 1);
    const renderer = await shots.locator("p").innerText();
    assert.doesNotMatch(renderer, /software fallback|swiftshader|llvmpipe/i);
    assert.equal(await page.locator("#save-sheet").getAttribute("data-agent-hidden"), "");
    if (output) {
      const directory = resolve(output);
      mkdirSync(directory, { recursive: true });
      await page.screenshot({ path: join(directory, "collaboration-library.png") });
    }
    await page.getByRole("button", { name: "Return to Export", exact: true }).click();
    await page.locator("#viewport canvas").waitFor();
    const editorCanvas = await page.locator("#viewport canvas").elementHandle();
    const playerCanvas = await page.locator("#player canvas").elementHandle();
    assert.ok(editorCanvas && playerCanvas);
    for (let visit = 0; visit < 20; visit++) {
      await page.keyboard.press("Control+l");
      await page.getByRole("button", { name: "Return to Export" }).waitFor();
      assert.ok(
        await playerCanvas.evaluate(
          (canvas) => canvas === document.querySelector("#player canvas"),
        ),
      );
      await page.getByRole("button", { name: "Return to Export" }).click();
      await page.locator("#viewport canvas").waitFor();
      assert.ok(
        await editorCanvas.evaluate(
          (canvas) =>
            canvas instanceof HTMLCanvasElement &&
            canvas === document.querySelector("#viewport canvas") &&
            canvas.getContext("webgl2")?.isContextLost() === false,
        ),
      );
    }
    const viewport = await agent.call("session.read", { capture: true });
    assert.ok(viewport.image && viewport.image.byteLength > 1_000);
    assert.deepEqual(await security(), { requests: [], violations: [] });
    assert.deepEqual(problems, []);
    console.log(
      `Packaged Library, GLB provenance, Camera, Surface, inspection sheet and 20 visits with both WebGL contexts alive passed. ${renderer}`,
    );
  } finally {
    agent?.close();
    await app?.close();
    rmSync(root, { recursive: true, force: true });
  }
}
