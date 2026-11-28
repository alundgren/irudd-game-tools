import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { decodeWith, isJson, isJsonObject, type Json } from "@irudd/document";
import { ActResult, SessionState } from "@irudd/workshop/wire";
import { callEditor, launchEditor } from "./editor-session.js";
import { appEnvironment } from "./electron.js";

function isList(value: Json | undefined): value is Json[] {
  return Array.isArray(value);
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
      await request("initialize", {
        protocolVersion: "2025-11-25",
        capabilities: {},
        clientInfo: { name: "workshop-viewport-qa", version: "1" },
      });
      child.stdin.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\n');
    },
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

const [executable, output] = process.argv.slice(2);
if (!executable || !output)
  throw new Error("Pass the packaged executable and screenshot directory.");
const root = mkdtempSync(join(tmpdir(), "irudd-viewport-qa-"));
const env = appEnvironment({ IRUDD_STATE_DIR: join(root, "state") });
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
    ["--project", join(root, "project"), "--create"],
    join(root, "profile"),
    env,
    problems,
  ));
  const { page } = app;
  page.setDefaultTimeout(8_000);
  await app.sizeWindow(size.width, size.height);
  await page.emulateMedia({ reducedMotion: "reduce" });
  assert.match(await page.locator("#status-right").innerText(), /this window hosts/);
  const observe = await app.observeReload();
  await page.selectOption("#start", "marsh-draw-3");
  await page.locator('[data-stage="draft"]').waitFor();
  await page.getByRole("tab", { name: "Refine", exact: true }).first().click();
  const tail = page
    .locator("#outliner [data-part]")
    .filter({ hasText: /^Tail\b/i })
    .first();
  const tailId = await tail.getAttribute("data-part");
  assert.ok(tailId, await page.locator("#outliner").innerText());
  const pair = await callEditor(page, "pair.agent", { agent: "viewport-qa", name: "Viewport QA" });
  assert.ok(isJson(pair) && isJsonObject(pair) && typeof pair["credentialFile"] === "string");
  const agent = (mcp = openMcp(pair["credentialFile"], env));
  await agent.start();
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
  };
  const camera = async (label: string) => {
    await page.getByRole("button", { name: "Camera angles", exact: true }).click();
    await page.getByRole("button", { name: label + " camera", exact: true }).click();
  };
  const outline = async () => {
    const readImage = await agent.call("session_read", { capture: true });
    const content = readImage["content"];
    assert.ok(isList(content));
    const image = content.find((item) => isJsonObject(item) && item["type"] === "image");
    assert.ok(isJsonObject(image) && typeof image["data"] === "string");
    return page.evaluate(async (data) => {
      const image = new Image();
      image.src = "data:image/png;base64," + data;
      await image.decode();
      const context = new OffscreenCanvas(image.width, image.height).getContext("2d");
      if (!context) throw new Error("Cannot sample the viewport capture.");
      context.drawImage(image, 0, 0);
      const { data: pixels } = context.getImageData(0, 0, image.width, image.height);
      let cyan = 0;
      let amber = 0;
      for (let i = 0; i < pixels.length; i += 4) {
        const [r = 0, g = 0, b = 0] = pixels.subarray(i, i + 3);
        if (r < 75 && g > 199 && b > 220) cyan++;
        if (r > 225 && g > 135 && g < 219 && b < 155) amber++;
      }
      return { cyan, amber };
    }, image["data"]);
  };
  const selected = async () => {
    const chip = page.locator("[data-part-chip]");
    await chip.waitFor();
    const { state } = await read();
    return {
      camera: state.camera,
      selection: state.selection,
      outliner: await page.locator("#outliner .selected").getAttribute("data-part"),
      inspector: {
        tab: state.tab,
        partName: await page
          .getByRole("textbox", { name: "Selected part name", exact: true })
          .inputValue(),
      },
      chip: await chip.innerText(),
      outline: (await outline()).cyan,
    };
  };
  const snap = async (name: string) => writeFileSync(join(shots, name), await app.capture(size));

  await camera("Front");
  await quiet();
  const initial = await read();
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
  const credited = (await read()).state.activity.filter(({ actor }) => actor.id === "viewport-qa");
  assert.deepEqual(
    credited.map(({ label }) => label),
    ["Turned camera to Side", `Selected ${agentView.inspector.partName}`],
  );
  await page.locator('.shell-lane span[title="Viewport QA · Turned camera to Side"]').waitFor();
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
  assert.deepEqual(agentView.selection, { partId: tailId });
  assert.ok(agentView.outline > 5, JSON.stringify(agentView));
  console.log(
    "same-handlers",
    JSON.stringify({ stable: agentView, credited: credited.map(({ label }) => label) }),
  );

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
    await gate.wait();
    const box = await page.locator("#viewport canvas").boundingBox();
    assert.ok(box);
    const x = box.x + box.width * 0.52;
    const y = box.y + box.height * 0.49;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 94, y + 33, { steps: 8 });
    await page.keyboard.press("Shift");
    await page.mouse.up();
    const refused = await moving;
    assert.equal(refused.status, "canceled", JSON.stringify(refused));
    assert.equal(refused.completedSteps, 2);
    assert.match(refused.reason?.message ?? "", /person is driving/i);
    assert.equal(refused.reason?._tag, "PersonTookControl");
    const drag = (await read()).state;
    assert.equal(drag.control, "person");
    assert.notDeepEqual(drag.camera, agentView.camera);
    await gate.resume();
    await delay(200);
    const after = (await read()).state;
    assert.equal(after.control, "person");
    assert.deepEqual(after.camera, drag.camera);
    const labels = after.activity
      .filter(({ actor }) => actor.id === "viewport-qa")
      .map(({ label }) => label);
    assert.ok(labels.includes("Turned camera to Front"));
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

  await page.getByRole("tab", { name: "Start", exact: true }).first().click();
  await page.selectOption("#start", "creature-plan/seed");
  await page.selectOption("#creature-family", "glider");
  await page.selectOption("#creature-colours", "Natural");
  await page.fill("#creature-seed", "8");
  await page.getByRole("button", { name: "Create creature", exact: true }).click();
  await page.locator('[data-stage="draft"]').waitFor();
  await page.locator(".creature-handle").first().waitFor();
  const creatureTail = await tail.getAttribute("data-part");
  assert.ok(creatureTail);
  await quiet();
  await completed([["setCameraPreset", "side"]]);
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
    ops: [{ op: "part.transform", part: creatureTail, scale: [1.5, 1.5, 1.25] }],
  });
  assert.ok(draft["content"]);
  await page.locator("[data-workshop-draft-bar]").waitFor();
  await completed([["showDraft", "prop-viewport-ghost"]]);
  const amber = (await outline()).amber;
  assert.ok(amber > baseline + 100, JSON.stringify({ baseline, amber }));
  await snap("pin-draft-ghost.png");
  console.log(
    "overlays",
    JSON.stringify({ hatchPixelsBefore: baseline, hatchPixelsAfter: amber, screenshots: shots }),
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
