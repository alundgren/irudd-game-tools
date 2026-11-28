import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { setTimeout as delay } from "node:timers/promises";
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
import {
  camera,
  characterPicker,
  createHuman,
  openExample,
  press,
  section,
  selectPart,
  tab,
} from "./core-controls.js";
import { callEditor, launchEditor } from "./editor-session.js";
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
  const response = payload(await agent.call("session_act", { stamp, steps, intent, newDraft }));
  const { next: _next, ...result } = response;
  const decoded = decodeWith(ActResult, result);
  if (!decoded.ok) throw new Error(JSON.stringify(decoded.diagnostics));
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

try {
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
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openExample(page, "feline-worker");
  await page.locator('[data-stage="draft"]').waitFor();
  await tab(page, "Refine");
  await selectPart(page, ear);
  await camera(page, "Portrait");
  await press(page, "Open nudge controls");
  const documentId = await characterPicker(page).inputValue();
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
  const show = async (agent: Agent, stamp: RevisionStamp | null, id: string | null) =>
    completed(await act(agent, stamp, [{ ref: "Viewport", action: "showDraft", args: [id] }]));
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

  if (phase === "all" || phase === "draft-in-view" || phase === "guardrails") {
    const credential = await pair("draft-qa", "Draft QA");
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
      assert.match(await values.innerText(), /left_ear.*rotation|left ear.*rotation/i);
      assert.match(await values.innerText(), /→/);
      await shot("agent-draft-in-view");
      await draftOption("Preview draft");
      const person = await read(agent, "scene");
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
      await show(agent, before.state.stamp, first.draftId);
      const waiting = await read(agent, "scene");
      assert.equal(waiting.state.preview?.version, 1);
      assert.equal(waiting.state.preview?.waiting?.version, 2);
      assert.equal(waiting.state.preview?.owner.kind, "human");
      assert.ok(waiting.png);
      const retained = await difference(waiting.png, person.png);
      assert.ok(retained <= 0.01, `Person preview changed ${retained * 100}% of channels.`);
      await pending.getByText(/draft is waiting/).waitFor();
      await shot("agent-draft-waiting");
      await draftOption("Close preview");
      const replaced = await read(agent, "scene");
      assert.equal(replaced.state.preview?.version, 2);
      assert.equal(replaced.state.preview?.waiting, undefined);
      assert.ok(
        replaced.png && !replaced.png.equals(waiting.png),
        "Replacement changes the rendered ghost",
      );
      assert.equal(await pending.count(), 1);
      await shot("agent-draft-replacement");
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
        assert.ok(controls.frame <= 19, JSON.stringify(controls));
        console.log("controls pending", width, controls.frame, controls.total);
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
            join(shots, "agent-draft-cli.png"),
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
      await press(page, "Accept draft");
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
      completed(await act(agent, after.state.stamp, nudge(8), "draft"));
      await pending.waitFor();
      await press(page, "Discard draft");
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
        let refusals = 0;
        async function reserved(label: string) {
          const control = page.getByRole("button", { name: label, exact: true });
          await control.waitFor();
          const hidden = await control.evaluateHandle((button) => {
            const marks: Element[] = [];
            for (let element: Element | null = button; element; element = element.parentElement) {
              if (!element.hasAttribute("data-agent-hidden")) continue;
              marks.push(element);
              element.removeAttribute("data-agent-hidden");
            }
            return marks;
          });
          let actual: Json | undefined;
          try {
            const calibration = await read(agent);
            const entries = calibration.value["snapshot"];
            assert.ok(isJsonArray(entries));
            actual = entries.find((entry) => isJsonObject(entry) && entry["label"] === label);
          } finally {
            await hidden.evaluate((marks) =>
              marks.forEach((element) => element.setAttribute("data-agent-hidden", "")),
            );
            await hidden.dispose();
          }
          assert.ok(
            isJsonObject(actual) && typeof actual["ref"] === "string",
            `Find the actual UI SDK reference for ${label}`,
          );
          console.log("reserved control", label, actual["ref"]);
          const snapshot = await quiet(agent);
          const query = payload(await agent.call("session_query", { query: { text: label } }));
          const pattern = new RegExp(`"label":"${label}"`, "i");
          assert.doesNotMatch(JSON.stringify(snapshot.value["snapshot"]), pattern);
          assert.doesNotMatch(JSON.stringify(query["result"]), pattern);
          for (const ref of [label, actual["ref"]]) {
            const refused = await act(
              agent,
              snapshot.state.stamp,
              [{ ref, action: "press" }],
              "draft",
            );
            assert.ok(isJsonObject(refused.result) && refused.result["ok"] === false);
            assert.match(
              JSON.stringify(refused),
              /no component|unavailable|hidden|person|matched|unknown|refused/i,
            );
            assert.equal(refused.requests.length, 0);
            refusals++;
          }
        }
        await reserved("Accept draft");
        await press(page, "Workshop presence and access");
        await reserved("Allow direct agent edits");
        await reserved("Pair an agent");
        await page.keyboard.press("Escape");
        await press(page, "Character and file actions");
        await reserved("Save character");
        await reserved("Open character");
        await page.keyboard.press("Escape");
        await press(page, "Workshop menu");
        await reserved("Undo");
        await page.keyboard.press("Escape");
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
        await page.locator("#viewport").focus();
        await page.keyboard.press("Control+z");
        const unchanged = await inspect();
        for (const field of ["revision", "history", "policy", "documentDigest"])
          assert.deepEqual(unchanged[field], original[field], field);
        await press(page, "Discard draft");
        await pending.waitFor({ state: "hidden" });
        await tab(page, "Export");
        await reserved("Export GLB");

        await createHuman(page, 4242);
        const adultId = await characterPicker(page).inputValue();
        await tab(page, "Test");
        await tab(page, "Pose");
        await section(page, "Posture");
        await page.getByRole("slider", { name: "Weight on right or left leg" }).waitFor();
        const adult = await inspect(adultId);
        const adultView = await quiet(agent);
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
          refusals,
          duplicateRequests: duplicate.requests.length,
          sliderRequests: slider.requests.length,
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
        'This is a Workshop QA run. Call session_read first. Copy state.cursor exactly into the after argument of session_wait, with for:["steer"] and timeoutMs:45000. When you receive the workshop chat request, immediately call session_read with capture:true. Read the human pin and draft the requested small edit through session_act with intent draft and the current stamp. The ear is selected and Nudge is open. For an outward turn use Nudge operation setValue with args:["Turn (degrees)"], Nudge axis setValue with args:["Z"], Nudge amount setValue with args:[13], then Apply nudge press in one call. If the person is still driving, retry after they release. Show your draft with the Viewport showDraft action and acknowledge the message with ack_steering, then link the draft request to it with report_applied. Immediately call session_wait again with the latest cursor and for:["steer"].',
      ],
      { env, stdio: ["ignore", "pipe", "pipe"], windowsHide: true },
    );
    const exit = new Promise<number | null>((resolve, reject) => {
      client.once("close", resolve);
      client.once("error", reject);
    });
    void exit.catch(() => {});
    const calls: { name: string; input: unknown }[] = [];
    const output: string[] = [];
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
            if (block["type"] === "tool_use" && typeof block["name"] === "string")
              calls.push({ name: block["name"], input: block["input"] });
            if (block["type"] === "text" && typeof block["text"] === "string")
              output.push(block["text"]);
          }
        }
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
      await send(
        "Please make the pinned left ear floppier with a small outward turn.",
        "Claude Haiku",
      );
      await until(
        async () => calls,
        (items) => {
          const reported = items.findIndex(({ name }) => name.endsWith("__report_applied"));
          return reported >= 0 && items.slice(reported + 1).some(waiting);
        },
        "Claude waiting again after drafting",
        90_000,
      );
      assert.ok(
        calls.some(
          ({ name, input }) =>
            name.endsWith("__session_read") &&
            isJson(input) &&
            isJsonObject(input) &&
            input["capture"] === true,
        ),
      );
      assert.ok(
        calls.some(
          ({ name, input }) =>
            name.endsWith("__session_act") &&
            isJson(input) &&
            isJsonObject(input) &&
            input["intent"] === "draft",
        ),
      );
      await pending.waitFor();
      await channel
        .locator("[data-author=agent]")
        .getByText(/drafted:/)
        .waitFor();
      await closeChat();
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
        JSON.stringify({ calls, output, errors }, null, 2),
      );
    }
  }
  assert.deepEqual(problems, []);
} finally {
  try {
    await app?.close();
  } finally {
    rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
  console.log("agent drafts elapsed", Math.round(performance.now() - started), "ms");
}
