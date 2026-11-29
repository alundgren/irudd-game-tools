import { openExample } from "./core-controls.js";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { connect, type WorkshopClient } from "@irudd/workshop/client";
import { isJsonObject } from "@irudd/document";
import { callEditor, launchEditor, type Running } from "./editor-session.js";
import { appEnvironment } from "./electron.js";

async function waitForIdle(agent: WorkshopClient) {
  const deadline = Date.now() + 10_000;
  for (;;) {
    const read = await agent.call("session.read", {});
    if (read.state.control === "idle" && (read.state.quietUntil ?? 0) <= Date.now()) return read;
    assert.ok(Date.now() < deadline, "The player did not release person control.");
    await new Promise((resolve) => setTimeout(resolve, 80));
  }
}

export async function checkExportPlayer(executable: string, output?: string): Promise<void> {
  const root = mkdtempSync(join(tmpdir(), "irudd-export-player-"));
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
    const resultCard = page.getByRole("region", { name: "Export result" });
    await resultCard.waitFor({ timeout: 30_000 });
    assert.match(await resultCard.innerText(), /Exported .+\.glb[\s\S]+KiB/);
    assert.equal(await page.getByRole("region", { name: "Check file", exact: true }).count(), 0);
    assert.equal(
      await page
        .getByRole("tablist", { name: "Workshop stages" })
        .getByRole("tab", { name: "Export", exact: true })
        .getAttribute("aria-selected"),
      "true",
    );
    await resultCard.getByRole("button", { name: "Check file" }).click();
    await page.getByText("Workshop export:", { exact: false }).waitFor({ timeout: 30_000 });
    assert.match(await page.locator("#status").innerText(), /^Exported .+\.glb\.$/);
    assert.match(await page.getByRole("heading", { name: /^Player ·/ }).innerText(), /\.glb$/);
    const player = page.locator("#player-controls");
    const paired = await callEditor(page, "pair.agent", {
      agent: "export-player-qa",
      name: "Export Player QA",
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
    const read = await waitForIdle(agent);
    assert.equal(read.state.tab, "check-file");
    assert.equal(read.state.stage, "export");
    assert.ok(await page.getByRole("toolbar", { name: "Action deck" }).isVisible());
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
      await page.screenshot({ path: join(directory, "export-check-1440x900.png") });
    }
    const close = page.getByRole("button", { name: "Close Check file" });
    await close.click();
    const editorCanvas = await page.locator("#viewport canvas").elementHandle();
    assert.ok(editorCanvas);
    for (let visit = 0; visit < 20; visit++) {
      await page.keyboard.press("Control+l");
      await page.getByRole("heading", { name: /^Player ·/ }).waitFor();
      const playerCanvas = page.locator("#player canvas");
      await playerCanvas.waitFor();
      assert.ok(
        await playerCanvas.evaluate(
          (canvas) =>
            canvas instanceof HTMLCanvasElement &&
            canvas.getContext("webgl2")?.isContextLost() === false,
        ),
      );
      await close.click();
      await page.locator("#player canvas").waitFor({ state: "detached" });
      assert.ok(
        await editorCanvas.evaluate(
          (canvas) =>
            canvas instanceof HTMLCanvasElement &&
            canvas === document.querySelector("#viewport canvas") &&
            canvas.getContext("webgl2")?.isContextLost() === false,
        ),
      );
    }
    await waitForIdle(agent);
    const viewport = await agent.call("session.read", { capture: true });
    assert.ok(viewport.image && viewport.image.byteLength > 1_000);
    assert.deepEqual(await security(), { requests: [], violations: [] });
    assert.deepEqual(problems, []);
    console.log(
      `Packaged Export player, GLB provenance, camera, surface, inspection sheet and 20 visits with the editor context alive passed. ${renderer}`,
    );
  } finally {
    agent?.close();
    await app?.close();
    rmSync(root, { recursive: true, force: true });
  }
}
