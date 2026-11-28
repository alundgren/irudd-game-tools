import { openExample, choose, createCreature } from "./core-controls.js";
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { decodeWith, isJson, isJsonObject, type Json } from "@irudd/document";
import { ActResult, sessionCaptureLongEdge, SessionState } from "@irudd/workshop/wire";
import { callEditor, launchEditor } from "./editor-session.js";
import { appEnvironment } from "./electron.js";

function isList(value: Json | undefined): value is Json[] {
  return Array.isArray(value);
}

function cameraDistance(camera: Json) {
  assert.ok(isJsonObject(camera));
  const position = camera["position"];
  const target = camera["target"];
  assert.ok(isList(position) && position.every((value) => typeof value === "number"));
  assert.ok(isList(target) && target.every((value) => typeof value === "number"));
  return Math.hypot(...position.map((value, index) => value - (target[index] ?? 0)));
}

function openMcp(credential: string, env: Record<string, string>) {
  const root = fileURLToPath(new URL("../../../", import.meta.url));
  const child = spawn(
    process.execPath,
    [
      "--import",
      pathToFileURL(join(root, "packages/document/test/support/register.ts")).href,
      join(root, "apps/mcp/src/main.ts"),
      "--credential",
      credential,
    ],
    { env, stdio: ["pipe", "pipe", "inherit"], windowsHide: true },
  );
  const closed = once(child, "close");
  const lines = createInterface({ input: child.stdout });
  const responses = lines[Symbol.asyncIterator]();
  let last = 0;

  async function request(method: string, params: object) {
    const id = ++last;
    child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
    for (let next = await responses.next(); !next.done; next = await responses.next()) {
      const response: unknown = JSON.parse(next.value);
      if (!isJson(response) || !isJsonObject(response) || response["id"] !== id) continue;
      assert.equal(response["error"], undefined, JSON.stringify(response));
      assert.ok(isJsonObject(response["result"]));
      return response["result"];
    }
    throw new Error("The MCP server closed its output.");
  }

  return {
    async start() {
      const result = await request("initialize", {
        protocolVersion: "2025-11-25",
        capabilities: {},
        clientInfo: { name: "workshop-viewport-qa", version: "1" },
      });
      child.stdin.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\n');
      return result;
    },
    tools: () => request("tools/list", {}),
    async call(name: string, args: object = {}) {
      const result = await request("tools/call", { name, arguments: args });
      assert.ok(!result["isError"], JSON.stringify(result));
      return result;
    },
    async close() {
      lines.close();
      child.stdin.end();
      const timer = setTimeout(() => child.kill(), 3_000);
      try {
        await closed;
      } finally {
        clearTimeout(timer);
      }
    },
  };
}

function inlineCapture(response: Record<string, Json>): Buffer {
  const content = response["content"];
  assert.ok(isList(content));
  const image = content.find((item) => isJsonObject(item) && item["type"] === "image");
  assert.ok(isJsonObject(image) && typeof image["data"] === "string");
  assert.equal(image["mimeType"], "image/png");
  const bytes = Buffer.from(image["data"], "base64");
  assert.ok(bytes.length <= 3_750_000);
  assert.ok(Math.max(bytes.readUInt32BE(16), bytes.readUInt32BE(20)) <= sessionCaptureLongEdge);
  return bytes;
}

const [executable, output] = process.argv.slice(2).filter((arg) => arg !== "--");
if (!executable || !output)
  throw new Error("Pass the packaged executable and screenshot directory.");
const root = mkdtempSync(join(tmpdir(), "irudd-viewport-qa-"));
const env = appEnvironment({ IRUDD_STATE_DIR: join(root, "state"), IRUDD_QA_SESSION: "1" });
const problems: string[] = [];
const shots = resolve(output);
mkdirSync(shots, { recursive: true });
const size = { x: 0, y: 0, width: 1440, height: 900 };
const started = performance.now();
let running: Awaited<ReturnType<typeof launchEditor>> | undefined;
let mcp: ReturnType<typeof openMcp> | undefined;

try {
  const app = (running = await launchEditor(
    resolve(executable),
    ["--project", join(root, "project"), "--create", "--force-device-scale-factor=1"],
    join(root, "profile"),
    env,
    problems,
    undefined,
    true,
  ));
  const { page } = app;
  page.setDefaultTimeout(8_000);
  await app.sizeWindow(size.width, size.height);
  await page.emulateMedia({ reducedMotion: "reduce" });
  assert.match(await page.locator("#status-right").innerText(), /this window hosts/);
  const observe = await app.observeReload();
  await openExample(page, "marsh-draw-3");
  await page.locator('[data-stage="draft"]').waitFor();
  await page.getByRole("tab", { name: "Refine", exact: true }).first().click();
  const tail = page.getByRole("treeitem", { name: /^Tail\b/i, includeHidden: true }).first();
  const tailId = await tail.getAttribute("data-part-id");
  assert.ok(tailId, await page.locator("#outliner").innerText());
  const pair = await callEditor(page, "pair.agent", { agent: "viewport-qa", name: "Viewport QA" });
  assert.ok(isJson(pair) && isJsonObject(pair) && typeof pair["credentialFile"] === "string");
  const agent = (mcp = openMcp(pair["credentialFile"], env));
  const initialization = await agent.start();
  const read = async () => {
    const value = (await agent.call("session_read"))["structuredContent"];
    assert.ok(isJsonObject(value));
    const decoded = decodeWith(SessionState, value["state"]);
    if (!decoded.ok) throw new Error(JSON.stringify(decoded.diagnostics));
    return { state: decoded.value, snapshot: value["snapshot"] };
  };
  const quiet = async () => {
    for (let attempt = 0; attempt < 50; attempt++) {
      const { state } = await read();
      if (state.control === "idle" && (state.quietUntil ?? 0) < Date.now()) return;
      await delay(100);
    }
    throw new Error("Person control did not release.");
  };
  const act = async (actions: readonly (readonly [string, ...Json[]])[]) => {
    const { state } = await read();
    const steps = actions.map(([action, ...args]) => ({ ref: "Viewport", action, args }));
    const response = await agent.call("session_act", {
      stamp: state.stamp,
      steps,
      intent: "point",
    });
    const content = response["structuredContent"];
    assert.ok(isJsonObject(content));
    const { next: _next, ...result } = content;
    const decoded = decodeWith(ActResult, result);
    if (!decoded.ok) throw new Error(JSON.stringify(decoded.diagnostics));
    return decoded.value;
  };
  const completed = async (actions: Parameters<typeof act>[0]) => {
    const result = await act(actions);
    assert.equal(result.status, "completed", JSON.stringify(result));
    assert.equal(result.completedSteps, actions.length, JSON.stringify(result));
    assert.deepEqual(result.requests, []);
    return result;
  };
  const camera = async (label: string) => {
    await page.getByRole("button", { name: "Camera angles", exact: true }).click();
    await page.getByRole("button", { name: label + " camera", exact: true }).click();
  };
  const outline = async (sceneOnly = false) => {
    const image = inlineCapture(
      await agent.call("session_read", { capture: sceneOnly ? "scene" : true }),
    );
    return page.evaluate(
      async ({ data, sceneOnly }) => {
        const image = new Image();
        image.src = "data:image/png;base64," + data;
        await image.decode();
        const context = new OffscreenCanvas(image.width, image.height).getContext("2d");
        if (!context) throw new Error("Cannot sample the viewport capture.");
        context.drawImage(image, 0, 0);
        const { data: pixels } = context.getImageData(0, 0, image.width, image.height);
        const viewport = document.querySelector("#viewport")?.getBoundingClientRect();
        if (!viewport) throw new Error("The viewport bounds are missing.");
        const overlayBounds = sceneOnly
          ? []
          : Array.from(
              document.querySelectorAll(
                ".shell-hud, .shell-deck, .shell-outliner, .shell-handoff, .viewport-anchors > *",
              ),
              (element) => element.getBoundingClientRect(),
            ).filter((box) => box.width > 0 && box.height > 0);
        let cyan = 0;
        let amber = 0;
        let magenta = 0;
        const cyanBounds = [image.width, image.height, 0, 0];
        const magentaBounds = [image.width, image.height, 0, 0];
        const expand = (bounds: number[], offset: number) => {
          const x = (offset / 4) % image.width;
          const y = Math.floor(offset / 4 / image.width);
          bounds[0] = Math.min(bounds[0] ?? x, x);
          bounds[1] = Math.min(bounds[1] ?? y, y);
          bounds[2] = Math.max(bounds[2] ?? x, x);
          bounds[3] = Math.max(bounds[3] ?? y, y);
        };
        for (let i = 0; i < pixels.length; i += 4) {
          const r = pixels[i] ?? 0;
          const g = pixels[i + 1] ?? 0;
          const b = pixels[i + 2] ?? 0;
          const cyanEdge = r < 75 && g > 199 && b > 220;
          const magentaEdge = r > 220 && g < 145 && b > 177;
          const hatch = r > 225 && g > 135 && g < 219 && b < 155;
          if (!cyanEdge && !magentaEdge && !hatch) continue;
          const x = viewport.left + ((i / 4) % image.width) * (viewport.width / image.width);
          const y =
            viewport.top + Math.floor(i / 4 / image.width) * (viewport.height / image.height);
          if (
            overlayBounds.some(
              (box) =>
                x >= box.left - 4 && x < box.right + 4 && y >= box.top - 4 && y < box.bottom + 4,
            )
          )
            continue;
          if (cyanEdge) {
            cyan++;
            expand(cyanBounds, i);
          }
          if (hatch) amber++;
          if (magentaEdge) {
            magenta++;
            expand(magentaBounds, i);
          }
        }
        return { cyan, amber, magenta, cyanBounds, magentaBounds };
      },
      { data: image.toString("base64"), sceneOnly },
    );
  };
  const selected = async () => {
    const chip = page.locator("[data-part-chip]");
    await chip.waitFor();
    const { state } = await read();
    return {
      camera: state.camera,
      selection: isJsonObject(state.selection) ? state.selection["partId"] : null,
      outliner: await page.getByRole("treeitem", { selected: true }).getAttribute("data-part-id"),
      inspector: {
        tab: state.tab,
        partName: await page
          .getByRole("textbox", { name: "Selected part name", exact: true })
          .inputValue(),
      },
      chip: await chip.locator("[data-part-name]").innerText(),
    };
  };
  const snap = async (name: string) => writeFileSync(join(shots, name), await app.capture(size));

  await camera("Front");
  await page.locator(".hudbar").getByText("Front").waitFor();
  await page.getByRole("button", { name: "Shading", exact: true }).click();
  await page.getByRole("button", { name: "Clay", exact: true }).click();
  await page.locator(".hudbar #display").getByText("Clay").waitFor();
  await page.getByRole("button", { name: "Camera angles", exact: true }).click();
  assert.equal(
    await page
      .getByRole("button", { name: "Front camera", exact: true })
      .getAttribute("aria-pressed"),
    "true",
  );
  assert.match(
    await page.getByRole("button", { name: "Front camera", exact: true }).innerText(),
    /Front\s+1/,
  );
  await snap("viewport-hud.png");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Shading", exact: true }).click();
  await page.getByRole("button", { name: "Colour", exact: true }).click();
  await quiet();
  const initial = await read();
  await page.evaluate(async () => {
    const api: unknown = Reflect.get(window, "workshop");
    const capture: unknown = Reflect.get(Object(api), "captureViewport");
    const callable = (
      fn: unknown,
    ): fn is (request: string, cap: number, bounds: object) => Promise<unknown> =>
      typeof fn === "function";
    if (!callable(capture)) throw new Error("The capture bridge is missing.");
    try {
      await capture(crypto.randomUUID(), 1568, {
        left: 0,
        top: 0,
        right: 100,
        bottom: 100,
        innerWidth,
        innerHeight,
      });
    } catch (error) {
      if (String(error).includes("No session capture job is active")) return;
      throw error;
    }
    throw new Error("Capture succeeded outside a session job.");
  });
  assert.equal(initial.state.selection, null);
  assert.ok(isList(initial.snapshot));
  const component = initial.snapshot.find(
    (item) => isJsonObject(item) && item["label"] === "Viewport",
  );
  assert.ok(isJsonObject(component));
  assert.equal(component["component"], "viewport");
  assert.deepEqual(component["actions"], [
    "selectPart",
    "setCameraPreset",
    "setCameraPose",
    "focus",
    "setTool",
    "setDisplayMode",
    "highlight",
    "pin",
    "showDraft",
    "capture",
  ]);
  await completed([
    ["setCameraPreset", "side"],
    ["selectPart", tailId],
  ]);
  const agentView = await selected();
  await page
    .locator("[data-part-chip][data-author=agent]")
    .getByText("Viewport QA selected")
    .waitFor();
  const { magenta, magentaBounds } = await outline(true);
  await snap("agent-selection-chip.png");
  const credited = (await read()).state.activity.filter(
    ({ actor, label }) => actor.id === "viewport-qa" && label !== "Looked at your view",
  );
  assert.deepEqual(
    credited.map(({ label }) => label),
    [`Turned camera to Side · Selected ${agentView.inspector.partName}`],
  );
  await page
    .locator(".shell-lane")
    .getByRole("button", {
      name: `Viewport QA turned camera to Side · Selected ${agentView.inspector.partName}`,
      exact: true,
    })
    .waitFor();
  await page.locator("#viewport").focus();
  await page.keyboard.press("Escape");
  await camera("Front");
  const beforePerson = (await read()).state;
  assert.equal(beforePerson.selection, null);
  assert.deepEqual(beforePerson.camera, initial.state.camera);
  await camera("Side");
  await tail.click();
  const personView = await selected();
  assert.deepEqual(personView, agentView);
  assert.equal(agentView.selection, tailId);
  await page.locator("[data-part-chip][data-author=person]").waitFor();
  const { cyan, cyanBounds } = await outline(true);
  assert.ok(cyan > 5 && magenta > 5, JSON.stringify({ cyan, magenta }));
  assert.ok(
    cyanBounds.every((value, index) => Math.abs(value - (magentaBounds[index] ?? 0)) <= 6),
    JSON.stringify({ cyanBounds, magentaBounds }),
  );
  console.log(
    "same-handlers",
    JSON.stringify({
      stable: agentView,
      cyan,
      magenta,
      cyanBounds,
      magentaBounds,
      credited: credited.map(({ label }) => label),
    }),
  );

  await page.locator("#viewport").focus();
  await page.keyboard.down("Shift");
  await page.keyboard.down("v");
  const shade = async () => {
    const { state } = await read();
    return isJsonObject(state.camera) ? state.camera["shading"] : null;
  };
  assert.equal(await shade(), "silhouette");
  await page.locator("#viewport").evaluate((element) => {
    element.dispatchEvent(new KeyboardEvent("keyup", { key: "V", bubbles: true }));
    element.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
  });
  assert.equal(await shade(), "silhouette");
  assert.ok((await outline()).cyan > 5);
  await page.keyboard.up("v");
  await page.keyboard.up("Shift");
  assert.equal(await shade(), "studio");
  await page.keyboard.press("f");
  const zoomed = cameraDistance((await read()).state.camera);
  await page.keyboard.press("1");
  const presetOnPart = cameraDistance((await read()).state.camera);
  await page.locator(".hudbar").getByText("Front").waitFor();
  await page.keyboard.press("Escape");
  const framed = cameraDistance((await read()).state.camera);
  assert.ok(
    framed > zoomed && framed > presetOnPart,
    JSON.stringify({ zoomed, presetOnPart, framed }),
  );
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const box = await page.locator("#viewport canvas").boundingBox();
  assert.ok(box);
  const x = box.x + box.width * 0.52;
  const y = box.y + box.height * 0.49;
  await page.mouse.move(x, y);
  await quiet();
  const gate = await app.pauseAfterActStep(2);
  let moving: ReturnType<typeof act> | undefined;
  try {
    moving = act([
      ["setCameraPreset", "front"],
      ["setCameraPreset", "side"],
      ["setCameraPreset", "back"],
      ["setCameraPreset", "threequarter"],
      ["setCameraPreset", "portrait"],
    ]);
    void moving.catch(() => undefined);
    await page.locator('#viewport[data-camera-moving="side"]').waitFor();
    await page
      .getByRole("status")
      .filter({ hasText: "Viewport QA turned the camera to Side." })
      .waitFor();
    await page.locator("[data-agent-pointer]").waitFor();
    await snap("agent-camera-mid-move.png");
    await gate.wait();
    await gate.resume();
    const inFlight = page.locator('#viewport[data-camera-moving="back"]');
    await inFlight.waitFor();
    await delay(90);
    assert.equal(await inFlight.count(), 1, "Take over while the third move is still easing");
    await page.mouse.down();
    await page.mouse.move(x + 94, y + 33, { steps: 8 });
    await page.keyboard.press("Shift");
    await page.mouse.up();
    const refused = await moving;
    assert.equal(refused.status, "canceled", JSON.stringify(refused));
    assert.equal(refused.completedSteps, 2);
    assert.match(refused.reason?.message ?? "", /person is driving/i);
    assert.equal(refused.reason?._tag, "PersonTookControl");
    await page.locator("#viewport[data-camera-moving]").waitFor({ state: "detached" });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await delay(150);
    const drag = (await read()).state;
    assert.equal(drag.control, "person");
    assert.notDeepEqual(drag.camera, agentView.camera);
    await delay(200);
    const after = (await read()).state;
    assert.equal(after.control, "person");
    assert.deepEqual(after.camera, drag.camera);
    const labels = after.activity
      .filter(({ actor }) => actor.id === "viewport-qa")
      .map(({ label }) => label);
    assert.ok(labels.some((label) => /person is driving/i.test(label)));
    assert.deepEqual(
      labels.filter((label) => /^Turned camera to (Back|Three-quarter|Portrait)$/.test(label)),
      [],
    );
    console.log(
      "person-wins",
      JSON.stringify({
        completedSteps: refused.completedSteps,
        reason: refused.reason,
        control: after.control,
        camera: after.camera,
      }),
    );
  } finally {
    await gate.resume();
    await moving?.catch(() => undefined);
  }

  await quiet();
  await completed([["highlight", tailId]]);
  assert.deepEqual((await read()).state.highlight?.partId, tailId);
  const asleep = await app.pauseAfterActStep(1);
  let minimizing: ReturnType<typeof act> | undefined;
  try {
    minimizing = act([["selectPart", tailId], ["capture"]]);
    void minimizing.catch(() => undefined);
    await asleep.wait();
    const native = await app.minimize(true);
    assert.equal(await page.evaluate(() => document.hidden), true);
    await asleep.resume();
    const hidden = await minimizing;
    assert.equal(hidden.completedSteps, 2, JSON.stringify(hidden));
    assert.equal(hidden.image?.mediaType, "image/png");
    assert.equal(hidden.image.overlays, "scene-only");
    assert.equal(hidden.image.reason, "window minimized");
    assert.ok(Math.max(hidden.image.width, hidden.image.height) <= 1568);
    assert.equal((await read()).state.highlight, null);
    await completed([["selectPart", tailId], ["capture"]]);
    console.log(
      "minimized viewport",
      JSON.stringify({
        visibility: await page.evaluate(() => document.visibilityState),
        minimized: true,
        ...native,
        image: hidden.image,
      }),
    );
  } finally {
    await asleep.resume();
    await minimizing?.catch(() => undefined);
    await app.minimize(false);
  }

  await page.getByRole("tab", { name: "Start", exact: true }).first().click();
  await choose(page, "Creature family", "glider");
  await choose(page, "Colour range", "Natural");
  await createCreature(page, 8);
  await page.locator('[data-stage="draft"]').waitFor();
  await page.locator(".creature-handle").first().waitFor();
  const creatureTail = await tail.getAttribute("data-part");
  assert.ok(creatureTail);
  await quiet();
  await completed([["setCameraPreset", "front"]]);
  await page.getByText("Turn the view to see the body from its side", { exact: true }).waitFor();
  const crossing = completed([["setCameraPreset", "side"]]);
  await page.locator('[data-workshop-motion="camera-crossfade"]').waitFor();
  await crossing;
  await page.locator(".creature-handle.girth").first().waitFor();
  const pose = (await read()).state.camera;
  assert.ok(isJsonObject(pose));
  const position = pose["position"];
  const target = pose["target"];
  assert.ok(isList(position) && position.every((value) => typeof value === "number"));
  assert.ok(isList(target) && target.every((value) => typeof value === "number"));
  await completed([
    [
      "setCameraPose",
      {
        position: position.map((value, index) => {
          const center = target[index] ?? 0;
          return center + (value - center) * 1.2;
        }),
        target,
      },
    ],
    ["selectPart", creatureTail],
  ]);
  await page.locator("[data-part-chip]").waitFor();
  await page.locator(".creature-handle.girth").first().hover();
  await snap("part-chip-handles.png");
  await quiet();
  await completed([
    ["pin", creatureTail, [0, 0, 0], "Compare the tail profile here."],
    ["capture"],
  ]);
  await page.locator("[data-viewport-pin]:visible").waitFor();
  const baseline = (await outline()).amber;
  const stamp = (await read()).state.stamp;
  assert.ok(stamp);
  const draft = await agent.call("propose_change", {
    documentId: stamp.documentId,
    baseRevision: stamp.revision,
    proposalId: "prop-viewport-ghost",
    summary: "Show a wider tail",
    requestId: "viewport-qa-draft",
    ops: [{ op: "part.transform", part: creatureTail, scale: [2.4, 2.2, 2.25] }],
  });
  assert.ok(draft["content"]);
  await page.locator("[data-workshop-draft-bar]").waitFor();
  await completed([["showDraft", "prop-viewport-ghost"]]);
  const amber = (await outline()).amber;
  assert.ok(amber > baseline + 40, JSON.stringify({ baseline, amber }));
  assert.ok(amber < baseline + 10_000, "unchanged character is outside the hatch mask");
  await page.waitForFunction(() =>
    Array.from(document.querySelectorAll(".hudbar .viewport-hud-button")).every(
      (button) => button.scrollWidth <= button.clientWidth,
    ),
  );
  await snap("changed-part-draft-ghost.png");
  await completed([["showDraft", null]]);
  assert.equal((await outline()).amber, baseline);
  await app.sizeWindow(1024, 700);
  await page.locator("#viewport").focus();
  await page.keyboard.press("f");
  await page.waitForFunction(() => {
    const chip = document.querySelector("[data-part-chip]");
    const pin = document.querySelector("[data-viewport-pin]");
    const inspector = document.querySelector(".shell-inspector");
    const deck = document.querySelector(".shell-deck");
    return (
      !!chip &&
      !!pin &&
      !!inspector &&
      !!deck &&
      [chip, pin].every((element) => {
        const box = element.getBoundingClientRect();
        return (
          box.width > 0 &&
          box.right <= inspector.getBoundingClientRect().left &&
          box.bottom <= deck.getBoundingClientRect().top
        );
      })
    );
  });
  console.log(
    "overlays",
    JSON.stringify({ hatchPixelsBefore: baseline, hatchPixelsAfter: amber, screenshots: shots }),
  );

  const liveStarted = performance.now();
  await app.sizeWindow(size.width, size.height);
  await page.getByRole("tab", { name: "Start", exact: true }).first().click();
  await openExample(page, "feline-worker");
  await page.locator('[data-stage="draft"]').waitFor();
  const muzzleId = "p-muzzle";
  await page.locator(`#outliner [data-part="${muzzleId}"]`).waitFor({ state: "attached" });
  await quiet();
  await completed([
    ["setCameraPreset", "portrait"],
    ["selectPart", muzzleId],
  ]);
  const feline = (await read()).state.stamp;
  assert.ok(feline);
  const proposalId = "prop-live-muzzle";
  await agent.call("propose_change", {
    documentId: feline.documentId,
    baseRevision: feline.revision,
    proposalId,
    summary: "Show a wider muzzle",
    requestId: "viewport-qa-live-muzzle",
    ops: [{ op: "part.transform", part: muzzleId, scale: [1.9, 1.5, 1.4] }],
  });
  await page.locator("[data-workshop-draft-bar]").waitFor();
  await completed([
    ["showDraft", proposalId],
    ["pin", muzzleId, [0, 0, 0], "Compare the muzzle against the draft."],
  ]);
  const viewport = page.locator("#viewport");
  for (const selector of ["[data-viewport-pin]", "[data-part-chip]", "[data-agent-pointer]"])
    await page.locator(selector).filter({ visible: true }).waitFor();
  const [captured, reference] = await Promise.all([
    agent.call("session_read", { capture: true }),
    viewport.screenshot({ scale: "css", timeout: 5_000 }),
  ]);
  const capture = inlineCapture(captured);
  const value = captured["structuredContent"];
  assert.ok(isJsonObject(value) && isJsonObject(value["image"]));
  const details = value["image"];
  assert.equal(details["overlays"], "included");
  const caption = details["caption"];
  assert.ok(typeof caption === "string");
  assert.match(
    caption,
    /Selected: Muzzle.*Draft prop-live-muzzle.*yellow hatching on Muzzle.*Pin 1 on Muzzle.*Agent pointer.*Portrait/,
  );
  const blocks = captured["content"];
  assert.ok(isList(blocks));
  assert.deepEqual(blocks.at(-2), { type: "text", text: details["caption"] });
  await page.locator("[data-agent-pointer]").waitFor({ state: "visible", timeout: 500 });
  writeFileSync(join(shots, "live-mcp.png"), capture);
  writeFileSync(join(shots, "live-playwright.png"), reference);
  const comparison = await page.evaluate(
    async (pictures) => {
      const pixels = await Promise.all(
        pictures.map(async (picture) => {
          const image = new Image();
          image.src = "data:image/png;base64," + picture;
          await image.decode();
          const context = new OffscreenCanvas(image.width, image.height).getContext("2d");
          if (!context) throw new Error("Cannot compare viewport captures.");
          context.drawImage(image, 0, 0);
          return context.getImageData(0, 0, image.width, image.height);
        }),
      );
      const [actual, expected] = pixels;
      if (
        !actual ||
        !expected ||
        actual.width !== expected.width ||
        actual.height !== expected.height
      )
        throw new Error("Viewport capture and screenshot dimensions differ.");
      let changed = 0;
      for (let i = 0; i < actual.data.length; i += 4) {
        if (
          [0, 1, 2].some(
            (c) => Math.abs((actual.data[i + c] ?? 0) - (expected.data[i + c] ?? 0)) > 16,
          )
        )
          changed++;
      }
      return {
        width: actual.width,
        height: actual.height,
        changed: changed / (actual.width * actual.height),
      };
    },
    [capture.toString("base64"), reference.toString("base64")],
  );
  assert.ok(comparison.changed < 0.01, JSON.stringify(comparison));
  const packageDirectory = dirname(resolve(executable));
  const resources = process.platform === "win32" ? "resources" : "../Resources";
  const client = join(packageDirectory, resources, "app/dist/clients/irudd.mjs");
  const credentialFile = pair["credentialFile"];
  const runCli = (flag: string, target: string) =>
    execFileSync(
      process.execPath,
      [client, "session", "read", flag, "--capture-file", target, "--credential", credentialFile],
      { env, encoding: "utf8", timeout: 15_000, windowsHide: true },
    );
  const cliImage = join(shots, "live-cli.png");
  const cli = runCli("--capture", cliImage);
  const png = readFileSync(cliImage);
  assert.deepEqual(png.subarray(0, 24), capture.subarray(0, 24));
  assert.match(cli, /live-cli\.png/);
  assert.match(cli, /"overlays":"included"/);
  assert.match(cli, /"caption":"Overlays included/);
  const recent = Date.now();
  const scene = await agent.call("session_read", { capture: "scene" });
  const sceneValue = scene["structuredContent"];
  assert.ok(isJsonObject(sceneValue) && isJsonObject(sceneValue["image"]));
  assert.equal(sceneValue["image"]["overlays"], "scene-only");
  assert.equal(sceneValue["image"]["reason"], "scene requested");
  const scenePng = inlineCapture(scene);
  writeFileSync(join(shots, "live-scene.png"), scenePng);
  const cliScene = join(shots, "live-cli-scene.png");
  assert.match(runCli("--capture-scene", cliScene), /"reason":"scene requested"/);
  assert.deepEqual(readFileSync(cliScene), scenePng);
  await page.getByRole("button", { name: "Command palette", exact: true }).click();
  await page.getByRole("dialog", { name: "Command palette" }).waitFor();
  const covered = (await agent.call("session_read", { capture: true }))["structuredContent"];
  assert.ok(isJsonObject(covered) && isJsonObject(covered["image"]));
  assert.equal(covered["image"]["overlays"], "scene-only");
  assert.equal(covered["image"]["reason"], "dialog open");
  await page.keyboard.press("Escape");
  const looks = (await read()).state.activity.filter(
    ({ label, at }) => label === "Looked at your view" && at >= recent,
  );
  assert.equal(looks.length, 1);
  const tools = await agent.tools();
  assert.doesNotMatch(
    JSON.stringify([initialization["instructions"], tools]),
    /never capture|captures a screen/i,
  );
  console.log(
    "live-view",
    JSON.stringify({
      ...comparison,
      mcpBytes: capture.length,
      cliBytes: png.length,
      milliseconds: Math.round(performance.now() - liveStarted),
    }),
  );

  const gpu = await page.locator("#viewport canvas").evaluate((canvas) => {
    if (!(canvas instanceof HTMLCanvasElement)) return null;
    const gl = canvas.getContext("webgl2");
    const info = gl?.getExtension("WEBGL_debug_renderer_info");
    return info && gl ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : null;
  });
  assert.equal(await page.locator("#viewport canvas").count(), 1);
  assert.ok(gpu && !/swiftshader|software|llvmpipe/i.test(gpu), JSON.stringify(gpu));
  assert.deepEqual(await observe(), { requests: [], violations: [] });
  assert.deepEqual(problems, []);
  console.log(
    "viewport QA passed",
    JSON.stringify({ gpu, milliseconds: Math.round(performance.now() - started) }),
  );
} finally {
  try {
    await mcp?.close();
  } finally {
    try {
      await running?.close();
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }
}
