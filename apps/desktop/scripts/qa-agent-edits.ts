import {
  currentCharacter,
  camera,
  createHuman,
  createCreature,
  openExample,
  press,
  section,
  selectPart,
  tab,
} from "./core-controls.js";
import assert from "node:assert/strict";
import { expect } from "@playwright/test";
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { setTimeout as delay } from "node:timers/promises";
import axe, { type AxeResults } from "axe-core";

declare global {
  interface Window {
    axe: { run(options: { runOnly: string[] }): Promise<AxeResults> };
  }
}
import {
  CharacterDocument,
  decodeWith,
  figureSweep,
  isJson,
  isJsonArray,
  isJsonObject,
  type Json,
} from "@irudd/document";
import { ActResult, SessionState, type RevisionStamp } from "@irudd/workshop/wire";
import { callEditor, launchEditor } from "./editor-session.js";
import { hardwareRenderer } from "./display-check.js";
import { appEnvironment } from "./electron.js";
import { inlineCapture, openMcp } from "./session-mcp.js";
import { countControls } from "./window-controls.js";

const [executable, output, phase = "all"] = process.argv.slice(2).filter((arg) => arg !== "--");
if (!executable || !output)
  throw new Error("Pass the packaged executable and screenshot directory.");
const shots = resolve(output);
mkdirSync(shots, { recursive: true });
const root = mkdtempSync(join(tmpdir(), "irudd-agent-edits-"));
const env = appEnvironment({ IRUDD_STATE_DIR: join(root, "state"), IRUDD_QA_SESSION: "1" });
const clients = join(dirname(resolve(executable)), "resources/app/dist/clients");
const mcpPath = join(clients, "irudd-mcp.mjs");
const problems: string[] = [];
const ear = "p-left-ear";
const started = performance.now();
type Agent = ReturnType<typeof openMcp>;
type Step = { ref: string; action: string; args?: Json[] };
let app: Awaited<ReturnType<typeof launchEditor>> | undefined;

function payload(response: Record<string, Json>) {
  const content = response["structuredContent"];
  assert.ok(isJsonObject(content), JSON.stringify(response).slice(0, 500));
  return content;
}

async function read(agent: Agent, capture?: boolean | "scene") {
  const response = await agent.call("session_read", capture ? { capture } : {});
  const value = payload(response);
  const decoded = decodeWith(SessionState, value["state"]);
  if (!decoded.ok) throw new Error(JSON.stringify(decoded.diagnostics));
  return { value, state: decoded.value, png: capture ? inlineCapture(response) : undefined };
}

async function until<T>(
  get: () => Promise<T>,
  condition: (value: T) => boolean,
  label: string,
  timeout = 12_000,
) {
  const deadline = performance.now() + timeout;
  while (performance.now() < deadline) {
    const value = await get();
    if (condition(value)) return value;
    await delay(100);
  }
  throw new Error(`Timed out waiting for ${label}.`);
}

async function ready(agent: Agent) {
  const view = await read(agent);
  assert.equal(view.state.handsOff, false, "Hands off stays off while the agent works.");
  return view;
}

async function act(agent: Agent, stamp: RevisionStamp | null, steps: Step[], intent = "point") {
  const reply = await agent.call("session_act", { stamp, steps, intent }, true);
  const response = payload(reply);
  const { next: _next, ...result } = response;
  const decoded = decodeWith(ActResult, result);
  if (!decoded.ok) throw new Error(JSON.stringify(decoded.diagnostics));
  if (
    decoded.value.status === "completed" &&
    isJsonObject(decoded.value.result) &&
    decoded.value.result["ok"] === false
  )
    assert.equal(reply["isError"], true, JSON.stringify(reply));
  return decoded.value;
}

function completed(result: Awaited<ReturnType<typeof act>>) {
  assert.equal(result.status, "completed", JSON.stringify(result));
  assert.ok(isJsonObject(result.result) && result.result["ok"] === true, JSON.stringify(result));
  return result;
}

function committed(result: Awaited<ReturnType<typeof act>>) {
  completed(result);
  assert.ok(result.applied.length > 0, JSON.stringify(result));
  for (const applied of result.applied)
    assert.equal(applied.kind, "committed", JSON.stringify(applied));
  return result;
}

function nudge(degrees: number): Step[] {
  return [
    { ref: "Nudge operation", action: "setValue", args: ["Turn (degrees)"] },
    { ref: "Nudge axis", action: "setValue", args: ["Z"] },
    { ref: "Nudge amount", action: "setValue", args: [degrees] },
    { ref: "Apply nudge", action: "press" },
  ];
}

run: try {
  const running = (app = await launchEditor(
    resolve(executable),
    ["--project", join(root, "project"), "--create", "--force-device-scale-factor=1"],
    join(root, "profile"),
    env,
    problems,
    undefined,
    true,
  ));
  const { page } = running;
  page.setDefaultTimeout(10_000);
  await running.sizeWindow(1440, 900);
  const security = await running.observeReload();
  await page.emulateMedia({ reducedMotion: "reduce" });
  const pair = async (agent: string, name: string, host?: "claude-code" | "codex") => {
    const result = await callEditor(page, "pair.agent", { agent, name, auto: true });
    assert.ok(
      isJson(result) && isJsonObject(result) && typeof result["credentialFile"] === "string",
    );
    if (host)
      await callEditor(page, "recipient.bind", {
        agent,
        route: { transport: "inbox", host, environment: "local" },
      });
    return result["credentialFile"];
  };
  if (phase === "wing-highlight") {
    await createCreature(page, 4242, "glider");
    console.log("Highlight GPU", await hardwareRenderer(page));
    await page.locator('[data-stage="draft"]').waitFor();
    await camera(page, "Three-quarter");
    await section(page, "Wings");
    const credential = await pair("edit-qa", "Quill", "codex");
    const agent = openMcp(credential, env, "codex", mcpPath);
    try {
      await agent.start();
      await read(agent);
      if (!(await page.locator("#steering").isVisible()))
        await page.locator("#viewport").press("/");
      const line = "Give the wings a longer span.";
      await page.getByRole("textbox", { name: "Steering message" }).fill(line);
      await press(page, "Send to Quill");
      await page.getByText(line, { exact: true }).waitFor();
      await press(page, "Close chat");
      const before = await ready(agent);
      assert.ok(before.state.stamp);
      committed(
        await act(
          agent,
          before.state.stamp,
          [
            { ref: "Wing length", action: "setValue", args: [1.8] },
            { ref: "Apply wing details", action: "press" },
          ],
          "edit",
        ),
      );
      const after = await read(agent);
      assert.equal(after.state.stamp?.revision, before.state.stamp.revision + 1);
      if (!(await page.locator("#steering").isVisible()))
        await page.locator("#viewport").press("/");
      await page.getByText(line, { exact: true }).waitFor();
      await delay(450);
      writeFileSync(
        join(shots, "desktop-workshop.png"),
        await running.capture({ x: 0, y: 0, width: 1440, height: 900 }),
      );
    } finally {
      await agent.close();
    }
    assert.deepEqual(await security(), { requests: [], violations: [] });
    assert.deepEqual(problems, []);
    break run;
  }
  await openExample(page, "feline-worker");
  await page.locator('[data-stage="draft"]').waitFor();
  await tab(page, "Refine");
  if (phase === "highlight") await camera(page, "Three-quarter");
  await selectPart(page, ear);
  if (phase !== "highlight") await camera(page, "Portrait");
  await press(page, "Open nudge controls");
  const documentId = await currentCharacter(page);
  const inspect = async (id = documentId) => {
    const item = await callEditor(page, "inspect", { documentId: id });
    assert.ok(isJson(item) && isJsonObject(item));
    return item;
  };
  const revisionOf = async (id = documentId) => Number((await inspect(id))["revision"]);
  const latest = async (id = documentId) => {
    const history = (await inspect(id))["history"];
    assert.ok(isJsonArray(history));
    const item = history.at(-1);
    assert.ok(isJsonObject(item) && isJsonObject(item["actor"]), JSON.stringify(item));
    return { actor: item["actor"], undoes: item["undoes"] };
  };
  const earNow = async () => {
    const decoded = decodeWith(CharacterDocument, (await inspect())["document"]);
    assert.ok(decoded.ok);
    return decoded.value.parts.find(({ id }) => id === ear);
  };
  const character = decodeWith(CharacterDocument, (await inspect())["document"]);
  assert.ok(character.ok);
  const leftEar = character.value.parts.find(({ id }) => id === ear);
  assert.ok(leftEar);
  const sweep = figureSweep.read(leftEar.features);
  const rootKnot = sweep?.knots[0];
  const tipKnot = sweep?.knots.at(-1);
  assert.ok(rootKnot && tipKnot);
  const droop = (Math.atan2(rootKnot[0] - tipKnot[0], tipKnot[1] - rootKnot[1]) * 180) / Math.PI;
  const moreDroop = Math.round(droop * 3) / 10;
  const shot = async (label: string) =>
    writeFileSync(
      join(shots, `${label}.png`),
      await running.capture({ x: 0, y: 0, width: 1440, height: 900 }),
    );
  const undo = async (at: number, id = documentId) => {
    await page.locator("#viewport").focus();
    await page.keyboard.press("Control+z");
    await until(
      () => revisionOf(id),
      (value) => value === at + 1,
      `undo after revision ${at}`,
    );
    const item = await latest(id);
    assert.equal(item.undoes, at, JSON.stringify(item));
  };
  const channel = page.locator("#steering");
  const chat = async () => {
    if (!(await channel.isVisible())) await page.locator("#chat").click();
  };
  const send = async (text: string, name: string) => {
    await chat();
    const sendButton = page.getByRole("button", { name: `Send to ${name}`, exact: true });
    if (!(await sendButton.isVisible())) {
      await page.getByRole("combobox", { name: "Agent to steer" }).click();
      await page.getByRole("option", { name, exact: false }).click();
    }
    await channel.getByRole("textbox", { name: "Steering message" }).fill(text);
    const sent = performance.now();
    await sendButton.click();
    return sent;
  };
  const closeChat = async () => {
    const close = page.getByRole("button", { name: "Close chat" });
    if (await close.isVisible()) await close.click();
  };
  const handsOff = (on: boolean) =>
    page.getByRole("switch", { name: "Hands off", exact: true, checked: on });
  const gpu = await page.evaluate(() => {
    const gl = document.querySelector<HTMLCanvasElement>("#viewport canvas")?.getContext("webgl2");
    const extension = gl?.getExtension("WEBGL_debug_renderer_info");
    return extension && String(gl?.getParameter(extension.UNMASKED_RENDERER_WEBGL));
  });
  assert.ok(gpu && !/swiftshader|software|llvmpipe/i.test(gpu), String(gpu));
  console.log("GPU", gpu);

  if (phase === "all" || phase === "point-ask") {
    for (const [id, name, identity] of [
      ["claude-qa", "Claude QA", "claude-code"],
      ["codex-qa", "Codex QA", "codex"],
    ] as const) {
      const credential = await pair(id, name, identity);
      const agent = openMcp(credential, env, identity, mcpPath);
      try {
        await agent.start();
        const before = await ready(agent);
        const text = "make this floppier";
        let woke = 0;
        const wait = agent
          .call("session_wait", {
            after: before.state.cursor,
            for: ["steer"],
            timeoutMs: 15_000,
          })
          .then((reply) => {
            woke = performance.now();
            return payload(reply);
          });
        void wait.catch(() => {});
        await delay(150);
        assert.equal(woke, 0);
        const sent = await send(text, name);
        const wake = await wait;
        const message = channel.locator("[data-message]").first();
        const messageId = await message.getAttribute("data-message");
        assert.ok(
          messageId &&
            JSON.stringify(wake).includes(messageId) &&
            JSON.stringify(wake).includes(text),
        );
        const live = await read(agent, true);
        const at = await revisionOf();
        assert.deepEqual(live.state.stamp, { documentId, revision: at });
        assert.ok(isJsonObject(live.state.selection));
        assert.equal(live.state.selection["partId"], ear);
        assert.equal(live.state.tool, "select");
        assert.equal(live.state.stage, "refine");
        assert.equal(live.state.tab, "part");
        assert.deepEqual(live.state.camera, before.state.camera);
        assert.ok(live.state.camera && live.png);
        assert.deepEqual(live.value["steering"], { messageId, text });
        await agent.call("ack_steering", { messageId });
        await ready(agent);
        const result = committed(await act(agent, live.state.stamp, nudge(13), "edit"));
        const firstApplied = result.applied[0];
        assert.ok(firstApplied && firstApplied.kind === "committed");
        assert.equal(await revisionOf(), at + 1, "the agent's edit commits directly");
        assert.equal((await latest()).actor["id"], id, "the edit commits as the agent");
        await agent.call("report_applied", {
          messageId,
          documentId,
          requestId: firstApplied.receipt.requestId,
        });
        await message.getByText(`Applied in revision ${at + 1}`, { exact: true }).waitFor();
        await closeChat();
        await undo(at + 1);
        assert.deepEqual(await earNow(), leftEar, "Undo reverts the agent's edit");
        console.log("point-ask", identity, {
          wakeMs: Math.round(woke - sent),
          capturedBytes: live.png.length,
          stamp: live.state.stamp,
          selection: ear,
          applied: at + 1,
        });
      } finally {
        await agent.close();
      }
    }
  }

  editCheck: if (["all", "edit-in-view", "guardrails", "highlight"].includes(phase)) {
    const credential = await pair("edit-qa", phase === "highlight" ? "Quill" : "Edit QA");
    const agent = openMcp(credential, env, "codex", mcpPath);
    try {
      const info = await agent.start();
      const tools = await agent.tools();
      const instructions = info["instructions"];
      assert.ok(typeof instructions === "string");
      console.log("discovery", {
        toolBytes: Buffer.byteLength(JSON.stringify(tools)),
        instructionBytes: Buffer.byteLength(instructions),
      });
      const before = await ready(agent);
      assert.ok(before.state.stamp);
      const startedEdit = performance.now();
      committed(await act(agent, before.state.stamp, nudge(moreDroop), "edit"));
      const arrivalMs = Math.round(performance.now() - startedEdit);
      const edited = before.state.stamp.revision + 1;
      const agentView = await read(agent, "scene");
      assert.deepEqual(agentView.state.stamp, { documentId, revision: edited });
      assert.ok(agentView.png);
      const author = await latest();
      assert.equal(author.actor["id"], "edit-qa", "the edit commits as the agent");
      assert.notDeepEqual(await earNow(), leftEar, "the ear changed in the live character");
      assert.equal(await page.getByRole("toolbar", { name: "Action deck" }).count(), 0);
      if (phase === "highlight") {
        await press(page, "Precise placement");
        await page.locator(".shell-inspector").evaluate((element) => {
          element.scrollTop = 0;
        });
        await shot("desktop-workshop");
      }
      await shot("agent-edit-in-view");
      await page.evaluate(axe.source);
      const editAudit = await page.evaluate(async () => {
        const audit = await window.axe.run({ runOnly: ["color-contrast"] });
        return {
          violations: audit.violations.flatMap(({ nodes }) => nodes.map(({ target }) => target)),
          incomplete: audit.incomplete.flatMap(({ nodes }) => nodes.map(({ target }) => target)),
          animations: document.getAnimations().length,
        };
      });
      console.log("Edit contrast audit", JSON.stringify(editAudit));
      assert.deepEqual(editAudit.violations, []);
      assert.equal(editAudit.animations, 0);
      if (phase === "highlight") {
        assert.deepEqual(await security(), { requests: [], violations: [] });
        assert.deepEqual(problems, []);
        break editCheck;
      }
      const linked: unknown = JSON.parse(
        execFileSync(
          process.execPath,
          [
            join(clients, "irudd.mjs"),
            "session",
            "read",
            "--capture",
            "--capture-file",
            join(root, "agent-edit-cli.png"),
            "--credential",
            credential,
          ],
          { env, encoding: "utf8", timeout: 15_000, windowsHide: true },
        ),
      );
      assert.ok(isJson(linked) && isJsonObject(linked) && isJsonObject(linked["state"]));
      const linkedState = decodeWith(SessionState, linked["state"]);
      assert.ok(linkedState.ok);
      assert.deepEqual(linkedState.value.stamp, agentView.state.stamp);
      for (const [width, height] of [
        [1440, 900],
        [1024, 700],
      ] as const) {
        await running.sizeWindow(width, height);
        const controls = await countControls(page);
        console.log("controls after an agent edit", width, controls.total);
      }
      await running.sizeWindow(1440, 900);
      await undo(edited);
      assert.deepEqual(await earNow(), leftEar, "Undo reverts the agent's edit");
      const undone = await read(agent, "scene");
      assert.ok(undone.png && !undone.png.equals(agentView.png), "Undo redraws the ear");
      await shot("agent-edit-undone");

      await handsOff(false).click();
      await handsOff(true).waitFor();
      const off = await read(agent);
      assert.equal(off.state.handsOff, true);
      const head = await revisionOf();
      const refused = await agent.call(
        "session_act",
        { stamp: off.state.stamp, steps: nudge(8), intent: "edit" },
        true,
      );
      assert.equal(refused["isError"], true, JSON.stringify(refused));
      assert.match(JSON.stringify(refused), /Hands off/);
      assert.equal(await revisionOf(), head, "Hands off commits nothing");
      await shot("hands-off");
      await handsOff(true).click();
      await handsOff(false).waitFor();
      await ready(agent);
      console.log("edit-in-view", {
        arrivalMs,
        baselineDroopDegrees: droop,
        addedDegrees: moreDroop,
        editedRevision: edited,
        handsOffRevision: head,
      });

      if (phase === "all" || phase === "guardrails") {
        const original = await inspect();
        const checked = new Set<string>();
        async function everyControlInView() {
          const controls = await page.evaluate(() => {
            const selector =
              "button,input,select,textarea,[role=button],[role=combobox],[role=switch],[role=slider],[role=menuitem]";
            const clean = (label: string | null | undefined) =>
              (label ?? "").replace(/\s+/g, " ").trim();
            return [...document.querySelectorAll<HTMLElement>(selector)]
              .filter(
                (node) =>
                  !node.closest("[data-agent-hidden]") &&
                  node.checkVisibility({ checkVisibilityCSS: true }) &&
                  node.getBoundingClientRect().width > 0,
              )
              .map((node) => {
                const next = node.nextElementSibling;
                const popup =
                  node.matches("[data-workshop-menu-trigger]") &&
                  next?.matches("[data-slot=popover-content], [data-slot=menu-content]")
                    ? next
                    : undefined;
                return [
                  clean(node.getAttribute("aria-label")),
                  clean(popup?.getAttribute("aria-label")),
                ].filter(Boolean);
              })
              .filter((names) => names.length > 0);
          });
          const named = (entry: Json, label: string) =>
            isJsonObject(entry) &&
            (entry["label"] === label ||
              (isJsonArray(entry["buttons"]) && entry["buttons"].includes(label)));
          const view = (await ready(agent)).value["snapshot"];
          assert.ok(isJsonArray(view));
          for (const names of controls) {
            const [label = ""] = names;
            if (checked.has(label)) continue;
            checked.add(label);
            let reached = names.some((name) => view.some((entry) => named(entry, name)));
            for (const name of reached ? [] : names) {
              const query = payload(await agent.call("session_query", { query: { text: name } }));
              const matches = query["result"];
              assert.ok(isJsonArray(matches));
              reached ||= matches.some((entry) => named(entry, name));
            }
            assert.ok(reached, `The agent can't reach ${names.join(" / ")}`);
          }
        }
        await everyControlInView();
        for (const menu of [/^Agent access$/, /^Workshop menu$/]) {
          await page.getByRole("button", { name: menu }).click();
          await everyControlInView();
          await page.keyboard.press("Escape");
        }
        assert.ok(checked.size > 0, "The window has labelled controls to reach.");
        const branchView = await ready(agent);
        const duplicate = committed(
          await act(
            agent,
            branchView.state.stamp,
            [
              { ref: "Selected part actions", action: "setOpen", args: [true] },
              { ref: "Duplicate branch", action: "press" },
            ],
            "edit",
          ),
        );
        assert.equal(duplicate.applied.length, 1);
        await page.keyboard.press("Escape");
        const duplicated = await revisionOf();
        assert.equal(duplicated, Number(original["revision"]) + 1);
        await press(page, "Selected part actions");
        await page.getByRole("menuitem", { name: "Choose a graft source" }).click();
        const graftView = await ready(agent);
        const graft = committed(
          await act(
            agent,
            graftView.state.stamp,
            [
              { ref: "Source character", action: "setValue", args: ["shelf-reed-head"] },
              { ref: "Graft branch", action: "press" },
            ],
            "edit",
          ),
        );
        assert.equal(graft.applied.length, 1);
        assert.equal(await revisionOf(), duplicated + 1);
        assert.equal((await latest()).actor["id"], "edit-qa");
        await page.keyboard.press("Escape");
        await undo(duplicated + 1);
        await undo(duplicated + 2);
        assert.deepEqual(
          (await inspect())["document"],
          original["document"],
          "Undo reverts the graft and the duplicate",
        );
        await tab(page, "Export");
        await everyControlInView();

        await createHuman(page, 4242);
        const adultId = await currentCharacter(page);
        await tab(page, "Test");
        await tab(page, "Pose");
        await section(page, "Posture");
        await page.getByRole("slider", { name: "Weight on right or left leg" }).waitFor();
        const adult = await inspect(adultId);
        const adultView = await ready(agent);
        const adultDocument = adult["document"];
        const index = adultView.state.parts;
        assert.ok(isJsonObject(adultDocument) && isJsonArray(adultDocument["parts"]));
        assert.ok(index && index.length >= 52);
        assert.deepEqual(
          index.map(({ id }) => id),
          adultDocument["parts"].map((part) => (isJsonObject(part) ? part["id"] : null)),
        );
        const slider = committed(
          await act(
            agent,
            adultView.state.stamp,
            [{ ref: "Weight on right or left leg", action: "setValue", args: [0.2] }],
            "edit",
          ),
        );
        assert.equal(slider.applied.length, 1);
        assert.equal(await revisionOf(adultId), Number(adult["revision"]) + 1);
        assert.equal((await latest(adultId)).actor["id"], "edit-qa");
        console.log("guardrails", {
          reachableLabels: checked.size,
          duplicateRequests: duplicate.applied.length,
          graftRequests: graft.applied.length,
          sliderRequests: slider.applied.length,
          partsIndexed: index.length,
          head: duplicated + 3,
        });
      }
    } finally {
      await agent.close();
    }
  }
  if (phase === "real-client") {
    const credential = await pair("claude-real", "Claude Haiku", "claude-code");
    await press(page, "Selected part actions");
    await page.getByRole("menuitem", { name: "Pin selection", exact: true }).click();
    await page.locator("[data-viewport-pin]").waitFor();
    await page.locator("[data-viewport-pin] button").click();
    const pinNote = page.locator(".viewport-pin-note");
    await expect(pinNote).toHaveCSS("flex-direction", "column");
    await expect(pinNote).toHaveCSS("flex-wrap", "nowrap");
    await expect(pinNote).toHaveCSS("border-top-width", "2px");
    await page.screenshot({ path: join(shots, "pin-note.png") });
    await page.keyboard.press("Escape");
    const config = join(root, "claude-mcp.json");
    writeFileSync(
      config,
      JSON.stringify({
        mcpServers: {
          irudd: {
            command: process.execPath,
            args: [mcpPath, "--credential", credential],
            env: { IRUDD_STATE_DIR: env["IRUDD_STATE_DIR"] },
          },
        },
      }),
    );
    const before = await revisionOf();
    const client = spawn(
      "claude",
      [
        "-p",
        "--model",
        "haiku",
        "--strict-mcp-config",
        "--mcp-config",
        config,
        "--output-format",
        "stream-json",
        "--verbose",
        "--no-session-persistence",
        "--setting-sources",
        "",
        "--tools",
        "",
        "--allowedTools",
        "mcp__irudd__*",
        "--",
        "Work in the connected Irudd Workshop. Follow its MCP instructions.",
      ],
      { env, stdio: ["ignore", "pipe", "pipe"], windowsHide: true },
    );
    const exit = new Promise<number | null>((resolve, reject) => {
      client.once("close", resolve);
      client.once("error", reject);
    });
    void exit.catch(() => {});
    const calls: { id: string; name: string; input: unknown; resultsSeen: number }[] = [];
    const output: string[] = [];
    const toolResults: Json[] = [];
    const errors: string[] = [];
    client.stderr.setEncoding("utf8").on("data", (chunk: string) => errors.push(chunk));
    const lines = createInterface({ input: client.stdout });
    lines.on("line", (line) => {
      try {
        const event: unknown = JSON.parse(line);
        if (!isJson(event) || !isJsonObject(event)) return;
        const message = event["message"];
        if (
          event["type"] === "assistant" &&
          isJsonObject(message) &&
          isJsonArray(message["content"])
        ) {
          for (const block of message["content"]) {
            if (!isJsonObject(block)) continue;
            if (
              block["type"] === "tool_use" &&
              typeof block["id"] === "string" &&
              typeof block["name"] === "string"
            )
              calls.push({
                id: block["id"],
                name: block["name"],
                input: block["input"],
                resultsSeen: toolResults.length,
              });
            if (block["type"] === "text" && typeof block["text"] === "string")
              output.push(block["text"]);
          }
        }
        if (event["type"] === "user" && isJsonObject(message) && isJsonArray(message["content"]))
          toolResults.push(
            ...message["content"].filter(
              (block) => isJsonObject(block) && block["type"] === "tool_result",
            ),
          );
        if (event["type"] === "result")
          output.push(
            typeof event["result"] === "string"
              ? event["result"]
              : JSON.stringify(event["errors"] ?? []),
          );
      } catch (error) {
        errors.push(String(error));
      }
    });
    const waiting = ({ name, input }: (typeof calls)[number]) =>
      name.endsWith("__session_wait") &&
      isJson(input) &&
      isJsonObject(input) &&
      typeof input["after"] === "string" &&
      /^[a-f0-9]+:[0-9]+$/.test(input["after"]);
    try {
      await until(
        async () => calls,
        (items) => items.some(waiting),
        "Claude's first wait",
        60_000,
      );
      const direction = "Please make the pinned left ear floppier.";
      await send(direction, "Claude Haiku");
      const message = channel.locator("[data-message]").filter({ hasText: direction });
      const messageId = await message.getAttribute("data-message");
      assert.ok(messageId);
      await until(
        async () => calls,
        (items) =>
          items.some(({ id, name, input }, index) => {
            if (
              !name.endsWith("__report_applied") ||
              !isJson(input) ||
              !isJsonObject(input) ||
              input["messageId"] !== messageId ||
              input["documentId"] !== documentId ||
              typeof input["requestId"] !== "string" ||
              !input["requestId"]
            )
              return false;
            const report = toolResults.findIndex(
              (result) =>
                isJsonObject(result) && result["tool_use_id"] === id && !result["is_error"],
            );
            return (
              report >= 0 &&
              items.slice(index + 1).some((call) => call.resultsSeen > report && waiting(call))
            );
          }),
        "Claude waiting again after linking its edit to the steering message",
        90_000,
      );
      const after = await revisionOf();
      assert.ok(after > before, "Claude's edit commits directly");
      const history = (await inspect())["history"];
      assert.ok(isJsonArray(history));
      assert.ok(
        history.some(
          (item) =>
            isJsonObject(item) &&
            isJsonObject(item["actor"]) &&
            item["actor"]["id"] === "claude-real",
        ),
        "the edit commits as Claude",
      );
      await expect(
        message.locator(".steer-track").getByText(/^Applied in revision \d+$/),
      ).toBeVisible();
      await expect(message.locator("details p")).toHaveText(`${messageId} · ${documentId}`);
      await closeChat();
      console.log(
        "Claude client",
        calls.map(({ name }) => name),
      );
    } finally {
      if (client.exitCode === null) client.kill();
      await exit;
      writeFileSync(
        join(shots, "claude-transcript.json"),
        JSON.stringify({ calls, toolResults, output, errors }, null, 2),
      );
    }
  }
  assert.deepEqual(await security(), { requests: [], violations: [] });
  console.log("Zero CSP violations or external renderer requests.");
  assert.deepEqual(problems, []);
} finally {
  try {
    await app?.close();
  } finally {
    rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
  console.log("agent edits elapsed", Math.round(performance.now() - started), "ms");
}
