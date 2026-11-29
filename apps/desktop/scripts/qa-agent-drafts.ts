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
  commandFormat,
  commandVersion,
  decodeWith,
  figureSweep,
  isJson,
  isJsonArray,
  isJsonObject,
  quatFromAxisAngle,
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
const root = mkdtempSync(join(tmpdir(), "irudd-agent-drafts-"));
const env = appEnvironment({ IRUDD_STATE_DIR: join(root, "state"), IRUDD_QA_SESSION: "1" });
const clients = join(dirname(resolve(executable)), "resources/app/dist/clients");
const mcpPath = join(clients, "irudd-mcp.mjs");
const problems: string[] = [];
const ear = "p-left-ear";
const draftSelector = "[data-workshop-draft-bar]";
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

async function quiet(agent: Agent) {
  return until(
    () => read(agent),
    ({ state }) => state.control === "idle" && (state.quietUntil ?? 0) < Date.now(),
    "person control to release",
  );
}

async function act(
  agent: Agent,
  stamp: RevisionStamp | null,
  steps: Step[],
  intent = "point",
  newDraft = false,
) {
  const reply = await agent.call("session_act", { stamp, steps, intent, newDraft }, true);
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
    const credential = await pair("draft-qa", "Quill", "codex");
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
      const before = await quiet(agent);
      const draft = completed(
        await act(
          agent,
          before.state.stamp,
          [
            { ref: "Wing length", action: "setValue", args: [1.8] },
            { ref: "Apply wing details", action: "press" },
          ],
          "draft",
        ),
      );
      assert.ok(draft.draftId);
      await page.locator(draftSelector).waitFor();
      completed(
        await act(agent, before.state.stamp, [
          { ref: "Viewport", action: "showDraft", args: [draft.draftId] },
        ]),
      );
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
  const draftOption = async (label: string) => {
    await press(page, "Draft options");
    await press(page, label);
    if (await page.getByRole("button", { name: label, exact: true }).isVisible())
      await page.keyboard.press("Escape");
  };
  const show = async (agent: Agent, stamp: RevisionStamp | null, id: string | null) =>
    completed(await act(agent, stamp, [{ ref: "Viewport", action: "showDraft", args: [id] }]));
  async function draftOutcome(
    agent: Agent,
    after: string,
    proposalId: string,
    outcome: string,
    version: number,
  ) {
    const event = await until(
      async () => {
        const reply = payload(await agent.call("session_wait", { after, timeoutMs: 250 }));
        if (typeof reply["cursor"] === "string") after = reply["cursor"];
        return reply["event"];
      },
      (value) =>
        isJsonObject(value) &&
        value["kind"] === "draft" &&
        value["proposalId"] === proposalId &&
        value["outcome"] === outcome,
      outcome,
    );
    assert.deepEqual(event, { kind: "draft", proposalId, version, outcome });
    console.log("draft event", event);
  }
  const pending = page.locator(draftSelector);
  const values = page.getByRole("region", { name: "Draft changes" });
  const channel = page.locator("#steering");
  const chat = async () => {
    if (!(await channel.isVisible())) {
      if (await pending.isVisible()) await press(page, "Adjust draft");
      else await page.getByRole("button", { name: /^(Ask |Open agent chat)/ }).click();
    }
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
        const before = await quiet(agent);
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
        const messageId = await channel
          .locator("[data-message]")
          .first()
          .getAttribute("data-message");
        assert.ok(
          messageId &&
            JSON.stringify(wake).includes(messageId) &&
            JSON.stringify(wake).includes(text),
        );
        const live = await read(agent, true);
        const current = await inspect();
        assert.deepEqual(live.state.stamp, { documentId, revision: current["revision"] });
        assert.ok(isJsonObject(live.state.selection));
        assert.equal(live.state.selection["partId"], ear);
        assert.equal(live.state.tool, "select");
        assert.equal(live.state.stage, "refine");
        assert.equal(live.state.tab, "part");
        assert.deepEqual(live.state.camera, before.state.camera);
        assert.ok(live.state.camera && live.png);
        assert.deepEqual(live.value["steering"], { messageId, text });
        await agent.call("ack_steering", { messageId });
        await quiet(agent);
        const result = completed(await act(agent, live.state.stamp, nudge(13), "draft"));
        assert.ok(result.draftId && result.requests[0]);
        await pending.waitFor();
        await show(agent, live.state.stamp, result.draftId);
        await agent.call("report_applied", {
          messageId,
          documentId,
          requestId: result.requests[0].requestId,
        });
        await channel
          .locator("[data-author=agent]")
          .getByText(/drafted:/)
          .waitFor();
        await closeChat();
        await press(page, "Discard draft");
        await pending.waitFor({ state: "hidden" });
        console.log("point-ask", identity, {
          wakeMs: Math.round(woke - sent),
          capturedBytes: live.png.length,
          stamp: live.state.stamp,
          selection: ear,
          result: result.draftId,
        });
      } finally {
        await agent.close();
      }
    }
  }

  draftCheck: if (["all", "draft-in-view", "guardrails", "highlight"].includes(phase)) {
    const credential = await pair("draft-qa", phase === "highlight" ? "Quill" : "Draft QA");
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
      const before = await quiet(agent);
      const startedDraft = performance.now();
      const first = completed(await act(agent, before.state.stamp, nudge(moreDroop), "draft"));
      assert.ok(first.draftId);
      await pending.waitFor();
      await show(agent, before.state.stamp, first.draftId);
      const arrivalMs = Math.round(performance.now() - startedDraft);
      const agentView = await read(agent, "scene");
      assert.equal(agentView.state.preview?.owner.id, "draft-qa");
      assert.equal(agentView.state.preview?.proposalId, first.draftId);
      assert.equal(await page.getByRole("toolbar", { name: "Action deck" }).count(), 0);
      assert.match(await values.innerText(), /left ear.*Turn Z/i);
      assert.match(await values.innerText(), /→/);
      if (phase === "highlight") {
        await press(page, "Precise placement");
        await page.locator(".shell-inspector").evaluate((element) => {
          element.scrollTop = 0;
        });
        await shot("desktop-workshop");
      }
      await shot("agent-draft-in-view");
      await page.evaluate(axe.source);
      const draftAudit = await page.evaluate(async () => {
        const audit = await window.axe.run({ runOnly: ["color-contrast"] });
        return {
          violations: audit.violations.flatMap(({ nodes }) => nodes.map(({ target }) => target)),
          incomplete: audit.incomplete.flatMap(({ nodes }) => nodes.map(({ target }) => target)),
          animations: document.getAnimations().length,
        };
      });
      console.log("Draft contrast audit", JSON.stringify(draftAudit));
      assert.deepEqual(draftAudit.violations, []);
      assert.equal(draftAudit.animations, 0);
      if (phase === "highlight") {
        assert.deepEqual(await security(), { requests: [], violations: [] });
        assert.deepEqual(problems, []);
        break draftCheck;
      }
      await shot("plain-language-inspector");
      await draftOutcome(agent, before.state.cursor, first.draftId, "shown", 1);
      await draftOption("Preview draft");
      const person = await read(agent, "scene");
      await pending.getByText(/Your preview/).waitFor();
      await shot("your-preview");
      assert.equal(person.state.preview?.owner.kind, "human");
      assert.equal(person.state.preview?.proposalId, first.draftId);
      assert.ok(agentView.png && person.png);
      const difference = (before: Buffer, after: Buffer) =>
        page.evaluate(
          async ([a, b]) => {
            const decode = async (data: string) => {
              const png = await createImageBitmap(
                new Blob([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], {
                  type: "image/png",
                }),
              );
              const canvas = new OffscreenCanvas(png.width, png.height);
              const ctx = canvas.getContext("2d");
              if (!ctx) throw new Error("No canvas for comparison.");
              ctx.drawImage(png, 0, 0);
              return ctx.getImageData(0, 0, png.width, png.height).data;
            };
            const [left, right] = await Promise.all([decode(a), decode(b)]);
            if (left.length !== right.length) return 1;
            return (
              left.reduce(
                (sum, value, i) => sum + Number(Math.abs(value - (right[i] ?? 0)) > 4),
                0,
              ) / left.length
            );
          },
          [before.toString("base64"), after.toString("base64")] as const,
        );
      const compare = await difference(agentView.png, person.png);
      assert.ok(compare <= 0.01, `Draft source changed ${compare * 100}% of channels.`);
      console.log("person preview matches agent", compare);
      await quiet(agent);
      const replacement = completed(await act(agent, before.state.stamp, nudge(21), "draft", true));
      assert.equal(replacement.replaced, true);
      assert.equal(replacement.draftId, first.draftId);
      const queuedResult = await show(agent, before.state.stamp, first.draftId);
      assert.equal(queuedResult.preview, "waiting");
      assert.match(JSON.stringify(queuedResult.result), /Draft waiting for the person/);
      await draftOutcome(agent, person.state.cursor, first.draftId, "replaced", 2);
      await draftOutcome(agent, person.state.cursor, first.draftId, "waiting", 2);
      const waiting = await read(agent, "scene");
      assert.equal(waiting.state.preview?.version, 1);
      assert.equal(waiting.state.preview?.waiting?.version, 2);
      assert.equal(waiting.state.preview?.owner.kind, "human");
      assert.ok(waiting.png);
      const retained = await difference(waiting.png, person.png);
      assert.ok(retained <= 0.01, `Person preview changed ${retained * 100}% of channels.`);
      await pending.getByText(/draft is waiting/).waitFor();
      assert.ok(await pending.getByRole("button", { name: "Accept draft" }).isDisabled());
      assert.ok(await pending.getByRole("button", { name: "Discard draft" }).isDisabled());
      const waitingControls = await countControls(page);
      console.log("controls waiting", waitingControls.total);
      await shot("agent-draft-waiting");
      await pending.getByRole("button", { name: /Show .* draft/ }).click();
      await pending.getByText(/revised its draft/).waitFor();
      await shot("agent-draft-replacement");
      const replaced = await read(agent, "scene");
      assert.equal(replaced.state.preview?.version, 2);
      assert.equal(replaced.state.preview?.waiting, undefined);
      assert.ok(
        replaced.png && !replaced.png.equals(waiting.png),
        "Replacement changes the rendered ghost",
      );
      assert.equal(await pending.count(), 1);
      const ahead = await quiet(agent);
      completed(
        await act(agent, ahead.state.stamp, [
          { ref: "Draft options", action: "setOpen", args: [true] },
          { ref: "Compare side by side", action: "press" },
        ]),
      );
      const comparison = page.getByRole("dialog", { name: "Compare draft" });
      await comparison.waitFor();
      const investigating = await read(agent, "scene");
      assert.equal(investigating.state.preview?.owner.id, "draft-qa");
      assert.match(JSON.stringify(investigating.value["image"]), /side by side/i);
      assert.equal((await show(agent, ahead.state.stamp, first.draftId)).preview, "shown");
      await comparison.waitFor({ state: "hidden" });
      await page.getByRole("button", { name: "Adjust draft" }).focus();
      await page.keyboard.down("b");
      await pending.getByText("Showing current").waitFor();
      const held = await read(agent, "scene");
      assert.ok(held.png && !held.png.equals(replaced.png), "Hold B shows the committed character");
      await page.keyboard.up("b");
      await pending.getByText("Showing current").waitFor({ state: "hidden" });
      for (const [width, height] of [
        [1440, 900],
        [1024, 700],
      ] as const) {
        await running.sizeWindow(width, height);
        const controls = await countControls(page);
        console.log("controls pending", width, controls.total);
      }
      await running.sizeWindow(1440, 900);
      const linked: unknown = JSON.parse(
        execFileSync(
          process.execPath,
          [
            join(clients, "irudd.mjs"),
            "session",
            "read",
            "--capture",
            "--capture-file",
            join(root, "agent-draft-cli.png"),
            "--credential",
            credential,
          ],
          { env, encoding: "utf8", timeout: 15_000, windowsHide: true },
        ),
      );
      assert.ok(isJson(linked) && isJsonObject(linked) && isJsonObject(linked["state"]));
      const linkedState = decodeWith(SessionState, linked["state"]);
      assert.ok(linkedState.ok);
      assert.equal(linkedState.value.preview?.version, 2);
      const beforeAccept = (await read(agent)).state.cursor;
      await press(page, "Accept draft");
      await draftOutcome(agent, beforeAccept, first.draftId, "accepted", 2);
      await pending.waitFor({ state: "hidden" });
      const afterAccept = await inspect();
      assert.ok(before.state.stamp);
      assert.equal(afterAccept["revision"], before.state.stamp.revision + 1);
      const history = afterAccept["history"];
      assert.ok(isJsonArray(history) && isJsonObject(history.at(-1)));
      const accepted = history.at(-1);
      assert.ok(
        isJsonObject(accepted) &&
          isJsonObject(accepted["actor"]) &&
          isJsonObject(accepted["author"]),
      );
      assert.equal(accepted["actor"]["kind"], "human");
      assert.equal(accepted["author"]["id"], "draft-qa");
      assert.deepEqual(accepted["proposal"], { id: first.draftId, version: 2 });
      const after = await quiet(agent);
      const discarded = completed(await act(agent, after.state.stamp, nudge(8), "draft"));
      assert.ok(discarded.draftId);
      await pending.waitFor();
      const beforeDiscard = (await read(agent)).state.cursor;
      await press(page, "Discard draft");
      await draftOutcome(agent, beforeDiscard, discarded.draftId, "discarded", 1);
      await pending.waitFor({ state: "hidden" });
      assert.equal((await inspect())["revision"], afterAccept["revision"]);

      assert.ok(after.state.stamp);
      const personId = "prop-person-ear-preview";
      const personDraft = await callEditor(page, "apply", {
        request: {
          format: commandFormat,
          version: commandVersion,
          requestId: "person-ear-preview-qa",
          documentId,
          expectedRevision: after.state.stamp.revision,
          command: {
            type: "proposal.create",
            proposal: personId,
            summary: "Tilt the ear inward",
            content: {
              kind: "ops",
              ops: [
                {
                  op: "part.transform",
                  part: ear,
                  rotate: quatFromAxisAngle([0, 0, 1], -Math.PI / 12),
                },
              ],
            },
          },
        },
      });
      assert.ok(
        isJson(personDraft) && isJsonObject(personDraft) && personDraft["kind"] === "committed",
      );
      await pending.waitFor();
      await draftOption("Preview draft");
      await quiet(agent);
      const queued = completed(await act(agent, after.state.stamp, nudge(8), "draft"));
      assert.ok(queued.draftId);
      await show(agent, after.state.stamp, queued.draftId);
      const protectedPreview = (await read(agent)).state.preview;
      assert.equal(protectedPreview?.owner.kind, "human");
      assert.equal(protectedPreview?.proposalId, personId);
      assert.equal(protectedPreview?.waiting?.proposalId, queued.draftId);
      await pending.getByText(/draft is waiting/).waitFor();
      await shot("person-preview-waiting");
      await draftOption("Close preview");
      assert.equal((await read(agent)).state.preview?.proposalId, queued.draftId);
      await press(page, "Discard draft");
      await page.locator(`[data-proposal-id=${JSON.stringify(personId)}]`).waitFor();
      await press(page, "Discard draft");
      await pending.waitFor({ state: "hidden" });
      assert.equal((await inspect())["revision"], afterAccept["revision"]);
      console.log("draft-in-view", {
        arrivalMs,
        baselineDroopDegrees: droop,
        addedDegrees: moreDroop,
        fractionChanged: compare,
        previewRetained: retained,
        acceptedRevision: afterAccept["revision"],
        replaced: true,
      });

      if (phase === "all" || phase === "guardrails") {
        await quiet(agent);
        const original = await inspect();
        assert.ok(
          isJsonObject(original["policy"]) && original["policy"]["agentDirectEdit"] === false,
        );
        const open = completed(await act(agent, after.state.stamp, nudge(5), "draft"));
        assert.ok(open.draftId);
        await pending.waitFor();
        const checked = new Set<string>();
        let refusals = 0;
        async function reservedInView() {
          const labels = await page.evaluate(() => {
            const selector =
              "button,input,select,textarea,[role=button],[role=combobox],[role=switch],[role=slider],[role=menuitem]";
            return [
              ...new Set(
                [...document.querySelectorAll<HTMLElement>(selector)]
                  .filter(
                    (node) =>
                      node.closest("[data-agent-hidden], [aria-description='Only you']") &&
                      node.checkVisibility({ checkVisibilityCSS: true }) &&
                      node.getBoundingClientRect().width > 0,
                  )
                  .map(
                    (node) =>
                      node.getAttribute("aria-label") ??
                      node
                        .getAttribute("aria-labelledby")
                        ?.split(" ")
                        .map((id) => document.getElementById(id)?.textContent)
                        .join(" ") ??
                      (node instanceof HTMLInputElement
                        ? node.labels?.[0]?.textContent
                        : node.textContent) ??
                      "",
                  )
                  .map((label) => label.replace(/\s+/g, " ").trim())
                  .filter(Boolean),
              ),
            ];
          });
          const snapshot = await quiet(agent);
          const entries = snapshot.value["snapshot"];
          assert.ok(isJsonArray(entries));
          const named = (entry: Json, label: string) =>
            isJsonObject(entry) &&
            (entry["label"] === label ||
              (isJsonArray(entry["buttons"]) && entry["buttons"].includes(label)));
          for (const label of labels) {
            assert.ok(
              !entries.some((entry) => named(entry, label)),
              `Reserved snapshot control ${label}`,
            );
            if (checked.has(label)) continue;
            const query = payload(await agent.call("session_query", { query: { text: label } }));
            const matches = query["result"];
            assert.ok(isJsonArray(matches));
            assert.ok(
              !matches.some((entry) => named(entry, label)),
              `Reserved query control ${label}`,
            );
            checked.add(label);
            const attempt = await act(
              agent,
              snapshot.state.stamp,
              [{ ref: label, action: "expect", args: [null] }],
              "look",
            );
            assert.deepEqual(attempt.requests, []);
            const result = attempt.result;
            assert.ok(
              isJsonObject(result) && result["ok"] === false && isJsonObject(result["error"]),
              label,
            );
            const reason = result["error"]["message"];
            assert.ok(typeof reason === "string", label);
            if (reason === `"${label}" isn't available to agents here. Ask the person.`) {
              console.log("Protected ref refusal", label, reason);
              refusals++;
            } else if (!reason.startsWith(`No component "${label}" on the page.`)) {
              const [_, otherLabel, otherRef] =
                /^(.*?) \((c\d+)\) is .*?, not null\.$/.exec(reason) ?? [];
              assert.ok(
                otherLabel &&
                  otherLabel !== label &&
                  entries.some(
                    (entry) =>
                      isJsonObject(entry) &&
                      entry["ref"] === otherRef &&
                      entry["label"] === otherLabel,
                  ),
                reason,
              );
            }
          }
        }
        await reservedInView();
        const snapshot = await quiet(agent);
        const entries = snapshot.value["snapshot"];
        assert.ok(isJsonArray(entries));
        const refs = new Set(
          entries.flatMap((entry) =>
            isJsonObject(entry) && typeof entry["ref"] === "string" ? [entry["ref"]] : [],
          ),
        );
        let protectedRef: string | undefined;
        const highest = Math.max(
          ...[...refs].filter((ref) => /^c\d+$/.test(ref)).map((ref) => Number(ref.slice(1))),
        );
        for (let candidate = 1; candidate < highest && !protectedRef; candidate++) {
          const ref = `c${candidate}`;
          if (refs.has(ref)) continue;
          const response = await agent.call(
            "session_act",
            {
              stamp: snapshot.state.stamp,
              steps: [{ ref, action: "expect", args: [null] }],
              intent: "look",
            },
            true,
          );
          if (!isJsonObject(response["structuredContent"])) {
            assert.equal(response["isError"], true);
            assert.match(
              JSON.stringify(response),
              /That control is outside the visible workshop view/,
            );
            continue;
          }
          const attempt = payload(response);
          const result = attempt["result"];
          assert.equal(response["isError"], true, JSON.stringify(response));
          assert.ok(
            isJsonObject(result) && result["ok"] === false && isJsonObject(result["error"]),
          );
          assert.deepEqual(attempt["requests"], []);
          const reason = result["error"]["message"];
          assert.ok(typeof reason === "string");
          if (reason === "That control is reserved for the person.") {
            protectedRef = ref;
            console.log("Protected numeric ref refusal", ref, reason);
          } else {
            assert.ok(reason.startsWith(`No component "${ref}" on the page.`), reason);
          }
        }
        assert.ok(protectedRef, "A registered protected ref is refused for person-only access.");
        for (const menu of [/Workshop presence and access/, /^Workshop menu$/]) {
          await page.getByRole("button", { name: menu }).click();
          await reservedInView();
          await page.keyboard.press("Escape");
        }
        assert.ok(refusals > 0, "A direct protected ref is refused with a person-only reason.");
        await quiet(agent);
        const duplicate = completed(
          await act(
            agent,
            after.state.stamp,
            [
              { ref: "Selected part actions", action: "setOpen", args: [true] },
              { ref: "Duplicate branch", action: "press" },
            ],
            "draft",
            true,
          ),
        );
        assert.equal(duplicate.requests.length, 1);
        assert.equal(duplicate.draftId, open.draftId);
        await page.keyboard.press("Escape");
        await press(page, "Selected part actions");
        await page.getByRole("menuitem", { name: "Choose a graft source" }).click();
        const graftView = await quiet(agent);
        const graft = completed(
          await act(
            agent,
            graftView.state.stamp,
            [
              { ref: "Source character", action: "setValue", args: ["shelf-reed-head"] },
              { ref: "Graft branch", action: "press" },
            ],
            "draft",
            true,
          ),
        );
        assert.equal(graft.requests.length, 1);
        assert.equal(graft.draftId, open.draftId);
        await page.locator("#viewport").focus();
        await page.keyboard.press("Control+z");
        const unchanged = await inspect();
        for (const field of ["revision", "history", "policy", "documentDigest"])
          assert.deepEqual(unchanged[field], original[field], field);
        await press(page, "Discard draft");
        await pending.waitFor({ state: "hidden" });
        await tab(page, "Export");
        await reservedInView();

        await createHuman(page, 4242);
        const adultId = await currentCharacter(page);
        await tab(page, "Test");
        await tab(page, "Pose");
        await section(page, "Posture");
        await page.getByRole("slider", { name: "Weight on right or left leg" }).waitFor();
        const adult = await inspect(adultId);
        const adultView = await quiet(agent);
        const adultDocument = adult["document"];
        const index = adultView.state.parts;
        assert.ok(isJsonObject(adultDocument) && isJsonArray(adultDocument["parts"]));
        assert.ok(index && index.length >= 52);
        assert.deepEqual(
          index.map(({ id }) => id),
          adultDocument["parts"].map((part) => (isJsonObject(part) ? part["id"] : null)),
        );
        const slider = completed(
          await act(
            agent,
            adultView.state.stamp,
            [{ ref: "Weight on right or left leg", action: "setValue", args: [0.2] }],
            "draft",
          ),
        );
        assert.equal(slider.requests.length, 1);
        assert.ok(slider.draftId);
        const adultAfter = await inspect(adultId);
        for (const field of ["revision", "history", "policy", "documentDigest"])
          assert.deepEqual(adultAfter[field], adult[field], field);
        console.log("guardrails", {
          hiddenLabels: checked.size,
          refusals,
          protectedRef,
          duplicateRequests: duplicate.requests.length,
          graftRequests: graft.requests.length,
          sliderRequests: slider.requests.length,
          partsIndexed: index.length,
          head: unchanged["revision"],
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
        "Claude waiting again after linking a draft to the steering message",
        90_000,
      );
      await pending.waitFor();
      const proposalId = await page.locator("#pending-draft").getAttribute("data-proposal-id");
      assert.ok(proposalId);
      await expect(
        message.locator(".steer-track").getByText("Awaiting review", { exact: true }),
      ).toBeVisible();
      await expect(message.locator("details p")).toHaveText(
        `${messageId} · ${documentId} · ${proposalId}`,
      );
      await message
        .locator("[data-author=agent]")
        .getByText(/drafted:/)
        .waitFor();
      await closeChat();
      await expect(pending.getByRole("button", { name: "Accept draft" })).toBeEnabled();
      await press(page, "Discard draft");
      await pending.waitFor({ state: "hidden" });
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
  console.log("agent drafts elapsed", Math.round(performance.now() - started), "ms");
}
