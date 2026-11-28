import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { connect, type WorkshopClient } from "@irudd/workshop/client";
import { isJsonObject } from "@irudd/document";
import { openWorkshop } from "../src/main/workshop.js";
import { callEditor, launchEditor, type Running } from "./editor-session.js";
import { appEnvironment } from "./electron.js";

const executable = process.argv[2];
if (!executable) throw new Error("Pass the packaged workshop executable.");
const root = mkdtempSync(join(tmpdir(), "irudd-window-shell-"));
const stateDir = join(root, "state");
const directory = join(root, "project");
const userData = join(root, "profile");
process.env["IRUDD_STATE_DIR"] = stateDir;
const env = appEnvironment();

async function quiet(agent: WorkshopClient) {
  for (let attempt = 0; attempt < 50; attempt++) {
    const { state } = await agent.call("session.read", {});
    if (state.control === "idle" && (state.quietUntil ?? 0) < Date.now()) return;
    await new Promise((resolveDelay) => setTimeout(resolveDelay, 100));
  }
  throw new Error("The workshop did not release person control.");
}

async function verify(running: Running, mode: "host" | "attached", problems: string[]) {
  const { page } = running;
  page.setDefaultTimeout(8_000);
  const observed = await running.observeReload();
  assert.match(
    (await page.locator("#status-right").textContent()) ?? "",
    mode === "host" ? /this window hosts/ : /attached to/,
  );
  const pairing = await callEditor(page, "pair.agent", {
    agent: `shell-qa-${mode}`,
    name: "Shell QA",
  });
  assert.ok(
    pairing &&
      typeof pairing === "object" &&
      "credentialFile" in pairing &&
      typeof pairing.credentialFile === "string",
  );
  const agent = await connect({
    credential: { role: "agent", file: pairing.credentialFile },
    client: { name: "window-shell", version: "1" },
    stateDir,
  });
  try {
    const initial = await agent.call("session.read", {});
    assert.ok(initial.state.windowId);
    assert.equal(initial.state.stage, mode === "host" ? "start" : "test");
    if (mode === "host") {
      await page.selectOption("#start", "marsh-draw-3");
      await page.locator('[data-stage="draft"]').waitFor();
    }
    for (const stage of ["Start", "Draft", "Refine", "Test", "Export"]) {
      const tab = page.getByRole("tab", { name: stage, exact: true }).first();
      await tab.click();
      assert.equal(await tab.getAttribute("aria-selected"), "true");
      assert.equal(
        await page.locator(".workshop-shell").getAttribute("data-stage"),
        stage.toLowerCase(),
      );
      assert.equal((await agent.call("session.read", {})).state.stage, stage.toLowerCase());
    }
    await page.keyboard.press("Alt+3");
    await page.locator('[data-stage="refine"]').waitFor();
    await page.getByRole("button", { name: /commands/i }).click();
    await page
      .getByRole("combobox", { name: "Search workshop commands" })
      .fill(">garment coverage");
    await page.getByText("Compare a proposal's game export", { exact: false }).waitFor();
    await page.keyboard.press("Escape");
    await page.getByRole("dialog", { name: "Command palette" }).waitFor({ state: "hidden" });
    await quiet(agent);

    const session = await agent.call("session.read", { capture: true });
    assert.equal(session.state.stage, "refine");
    assert.ok(session.state.stamp && session.image);
    assert.equal(session.image.mediaType, "image/png");
    assert.ok(session.image.byteLength > 100);
    assert.ok(Array.isArray(session.snapshot));
    const snapshot = session.snapshot.filter(isJsonObject);
    assert.ok(snapshot.some((item) => item["label"] === "Character name"));
    const { result } = await agent.call("session.query", { query: { text: "Character name" } });
    assert.ok(
      Array.isArray(result) &&
        result.filter(isJsonObject).some((item) => item["label"] === "Character name"),
    );
    assert.ok(
      !snapshot.some(
        (item) =>
          typeof item["label"] === "string" &&
          /^(Undo|Redo|Save character|Workshop presence)/.test(item["label"]),
      ),
    );
    const rail = snapshot.find((item) => item["label"] === "Workshop stages");
    assert.ok(rail && typeof rail["ref"] === "string");
    const refused = await agent.call("session.act", {
      stamp: session.state.stamp,
      steps: [{ ref: rail["ref"], action: "setValue", args: ["Test"] }],
    });
    assert.equal(refused.completedSteps, 0);
    assert.equal((await agent.call("session.read", {})).state.stage, "refine");
    const camera = await agent.call("session.act", {
      stamp: session.state.stamp,
      steps: [{ ref: "Side camera", action: "press" }],
    });
    assert.equal(camera.completedSteps, 1, JSON.stringify(camera));
    assert.deepEqual(camera.requests, []);

    if (mode === "host") {
      const title = "Shell draft name";
      const act = await agent.call("session.act", {
        stamp: session.state.stamp,
        intent: "draft",
        steps: [{ ref: "Character name", action: "setValue", args: [title] }],
      });
      assert.equal(act.status, "completed", JSON.stringify(act));
      assert.equal(act.completedSteps, 1, JSON.stringify(act));
      assert.equal(act.requests.length, 1, JSON.stringify(act));
      assert.ok(act.draftId, JSON.stringify(act));
      const current = await agent.call("current", { documentId: session.state.stamp.documentId });
      assert.notEqual(current.document?.label, title, "the name is only in the draft");
      await page.locator("[data-workshop-draft-bar]").waitFor();
    }

    const fonts = await page.evaluate(async () => {
      await document.fonts.ready;
      const pick = (selector: string) => {
        const element = document.querySelector(selector);
        if (!element) throw new Error(`Missing ${selector}`);
        return getComputedStyle(element);
      };
      const canvas = document.querySelector<HTMLCanvasElement>("#viewport canvas");
      const context = canvas?.getContext("webgl2");
      const debug = context?.getExtension("WEBGL_debug_renderer_info");
      return {
        body: pick("body").fontFamily,
        rail: pick(".shell-stage-rail [aria-selected=true]").fontFamily,
        inspector: pick(".shell-inspector [aria-selected=true]").fontFamily,
        console: pick("#status").fontFamily,
        selected: pick(".shell-stage-rail [aria-selected=true]").borderBottomColor,
        loaded: [...document.fonts]
          .filter((face) => face.status === "loaded")
          .map((face) => face.family),
        canvasCount: document.querySelectorAll("#viewport canvas").length,
        renderer: debug ? String(context?.getParameter(debug.UNMASKED_RENDERER_WEBGL)) : null,
      };
    });
    assert.match(fonts.body, /^Barlow\b/);
    assert.match(fonts.rail, /^Bungee\b/);
    assert.match(fonts.inspector, /Barlow Condensed/);
    assert.match(fonts.console, /JetBrains Mono/);
    assert.equal(fonts.selected, "rgb(77, 255, 154)");
    for (const family of ["Barlow", "Bungee", "Barlow Condensed", "JetBrains Mono"])
      assert.ok(fonts.loaded.includes(family), JSON.stringify(fonts));
    assert.equal(fonts.canvasCount, 1);
    assert.ok(
      fonts.renderer && !/swiftshader|software|llvmpipe/i.test(fonts.renderer),
      JSON.stringify(fonts),
    );
    const gpu = await running.browser.newBrowserCDPSession();
    const info: unknown = await gpu.send("SystemInfo.getInfo");
    assert.ok(JSON.stringify(info).includes('"gpu_compositing":"enabled"'), "hardware compositing");
    assert.deepEqual(await observed(), { requests: [], violations: [] });
    assert.deepEqual(problems, []);
    await page.getByRole("tab", { name: "Test", exact: true }).first().click();
    console.log(
      `${mode}: five stages, ready gate, local fonts and ui-sdk styles, live session, zero CSP violations or network requests. ${fonts.renderer}`,
    );
  } finally {
    agent.close();
    await agent.closed;
  }
}

try {
  let running: Running | undefined;
  const problems: string[] = [];
  try {
    running = await launchEditor(
      resolve(executable),
      ["--project", directory, "--create"],
      userData,
      env,
      problems,
    );
    await verify(running, "host", problems);
  } finally {
    await running?.close();
  }
  const host = await openWorkshop({ directory });
  assert.equal(host.mode, "host");
  running = undefined;
  try {
    running = await launchEditor(
      resolve(executable),
      ["--project", directory],
      userData,
      env,
      problems,
    );
    await verify(running, "attached", problems);
  } finally {
    try {
      await running?.close();
    } finally {
      await host.close();
    }
  }
} finally {
  rmSync(root, { recursive: true, force: true });
}
