import assert from "node:assert/strict";
import { execFile, spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { actions } from "@irudd/workshop/actions";
import { connect } from "@irudd/workshop/client";
import type { SessionView, SessionWindowResult } from "@irudd/workshop/wire";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const root = fileURLToPath(new URL("../../..", import.meta.url));
const register = pathToFileURL(path.join(root, "packages/document/test/support/register.ts")).href;
const hostMain = path.join(root, "packages/workshop/src/host/main.ts");
const mcpMain = path.join(root, "apps/mcp/src/main.ts");
const doc = "doc-session-gate";
const png =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jA6sAAAAASUVORK5CYII=";
const view: SessionView = {
  stamp: { documentId: doc, revision: 1 },
  stage: "refine",
  selection: { partId: "p-trunk", hint: "Wake fixture" },
  camera: { azimuth: 45 },
  tool: "orbit",
  tab: "shape",
  control: "idle",
  pendingConfirm: null,
  preview: null,
  pins: [],
};

async function call(client: Client, name: string, args: Record<string, unknown> = {}) {
  const result = await client.callTool({ name, arguments: args });
  const content: unknown[] = Array.isArray(result.content) ? result.content : [];
  const [first, ...extra] = content;
  assert.ok(
    first && typeof first === "object" && "text" in first && typeof first.text === "string",
  );
  const isError = result.isError === true;
  const value: unknown = isError ? null : JSON.parse(first.text);
  if (!isError) assert.deepEqual(result.structuredContent, value);
  return { summary: first.text, value, isError, extra };
}

function field(value: unknown, ...keys: string[]): unknown {
  return keys.reduce<unknown>(
    (item, key) => (item && typeof item === "object" ? Reflect.get(item, key) : undefined),
    value,
  );
}

async function stop(child: ChildProcess) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  const exited = once(child, "exit");
  child.kill();
  await exited;
}

test(
  "session wakes Claude Code and Codex without a channel, across a host restart",
  { timeout: 85_000 },
  async (t) => {
    const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "irudd-session-gate-"));
    const project = path.join(scratch, "project");
    const stateDir = path.join(scratch, "state");
    const env = { ...process.env, IRUDD_STATE_DIR: stateDir };
    const stringEnv = Object.fromEntries(
      Object.entries(env).filter(
        (entry): entry is [string, string] => typeof entry[1] === "string",
      ),
    );
    const latencies: Record<string, number> = {};
    let host: ChildProcess | undefined;
    const clients: Client[] = [];
    const people: Awaited<ReturnType<typeof connect>>[] = [];
    const windowErrors: unknown[] = [];
    try {
      const launchHost = async (create: boolean) => {
        const child = spawn(
          process.execPath,
          [
            "--import",
            register,
            hostMain,
            project,
            ...(create ? ["--create"] : []),
            "--json",
            "--durability",
            "normal",
          ],
          { env, stdio: ["ignore", "pipe", "pipe"], windowsHide: true },
        );
        host = child;
        let stderr = "";
        child.stderr.on("data", (chunk: Buffer) => {
          stderr += chunk.toString();
        });
        await Promise.race([
          once(child.stdout, "data"),
          once(child, "exit").then(([code]) =>
            assert.fail(`Fixture host exited ${code}: ${stderr}`),
          ),
        ]);
        const person = await connect({ credential: { role: "human", project }, stateDir });
        people.push(person);
        if (create) {
          const { result } = await person.call("start", {
            requestId: "session-gate-create",
            documentId: doc,
            starter: "frame-creature",
            preset: "default",
          });
          assert.equal(result.kind, "committed", JSON.stringify(result));
        }
        person.onEvent((event) => {
          if (event.event !== "session-request" || event.job.kind === "cancel") return;
          const job = event.job;
          let value: SessionWindowResult;
          switch (job.kind) {
            case "read":
              value = {
                kind: "read",
                view,
                snapshot: { controls: ["Viewport"] },
                ...(job.capture ? { imagePng: png } : {}),
              };
              break;
            case "query":
              value = { kind: "query", result: job.query.query };
              break;
            case "act":
              value = {
                kind: "act",
                status: "completed",
                result: job.act.steps,
                requests: [],
                imagePng: png,
              };
              break;
          }
          void person
            .call("session.respond", {
              requestId: job.requestId,
              windowId: job.windowId,
              outcome: { ok: true, value },
            })
            .catch((error: unknown) => {
              windowErrors.push(error);
            });
        });
        const registered = await person.call("session.serve", {});
        await person.call("session.publish", { windowId: registered.windowId, view });
        return person;
      };
      let person = await launchHost(true);
      const startClient = async (name: string) => {
        const client = new Client({ name, version: "session-gate" });
        clients.push(client);
        await client.connect(
          new StdioClientTransport({
            command: process.execPath,
            args: ["--import", register, mcpMain, "--project", project],
            env: stringEnv,
            stderr: "pipe",
          }),
        );
        assert.equal(client.getServerCapabilities()?.experimental?.["claude/channel"], undefined);
        return client;
      };
      const claude = await startClient("claude-code");
      const codex = await startClient("codex");
      const read = async (client: Client, capture = false) => {
        const result = await call(client, actions.sessionRead.name, { capture });
        assert.ok(!result.isError, result.summary);
        assert.deepEqual(field(result.value, "state", "stamp"), view.stamp);
        assert.deepEqual(field(result.value, "state", "selection"), view.selection);
        assert.deepEqual(field(result.value, "state", "camera"), view.camera);
        assert.deepEqual(field(result.value, "snapshot", "controls"), ["Viewport"]);
        const cursor = field(result.value, "state", "cursor");
        assert.equal(typeof cursor, "string");
        if (capture)
          assert.deepEqual(result.extra, [{ type: "image", mimeType: "image/png", data: png }]);
        return String(cursor);
      };
      const send = (agent: string, text: string, requestId: string) =>
        person.call("steer.send", { agent, requestId, text, documentId: doc });
      const assertMessage = (value: unknown, id: string, message: string) => {
        assert.equal(field(value, "event", "change", "steer", "messageId"), id);
        assert.equal(field(value, "message", "text"), message);
        assert.equal(field(value, "message", "documentId"), doc);
        assert.equal(field(value, "message", "cursor", "head"), 1);
      };
      const waitArgs = (after: string, timeoutMs: number) => ({ after, for: ["steer"], timeoutMs });
      const wake = async (client: Client, agent: string, run: string) => {
        const cursor = await read(client, run === "claude");
        let returned = false;
        let wakeAt = 0;
        const pending = call(client, actions.sessionWait.name, waitArgs(cursor, 10_000)).then(
          (result) => {
            returned = true;
            wakeAt = performance.now();
            return result;
          },
        );
        await delay(150);
        assert.ok(!returned, "wait must remain pending without an event");
        const text = `Wake fixture message for ${run}`;
        const sentAt = performance.now();
        const sent = await send(agent, text, `session-gate-${run}`);
        const result = await pending;
        latencies[run] = wakeAt - sentAt;
        assert.ok(!result.isError, result.summary);
        assertMessage(result.value, sent.messageId, text);
        return read(client);
      };
      const claudeCursor = await wake(claude, "claude", "claude");
      const codexCursor = await wake(codex, "codex", "codex");
      assert.deepEqual(
        (await call(codex, actions.sessionQuery.name, { query: { text: "Viewport" } })).value,
        {
          result: { text: "Viewport" },
        },
      );
      const act = await call(codex, actions.sessionAct.name, {
        stamp: view.stamp,
        steps: [],
        intent: "look",
      });
      assert.ok(!act.isError, act.summary);
      assert.deepEqual(act.extra, [{ type: "image", mimeType: "image/png", data: png }]);
      const chunk = await call(codex, actions.sessionImage.name, {
        id: field(act.value, "image", "id"),
        offset: 0,
      });
      assert.equal(field(chunk.value, "base64"), png);
      for (const [client, after, name] of [
        [claude, claudeCursor, "claude"],
        [codex, codexCursor, "codex"],
      ] as const) {
        const started = performance.now();
        const timeout = await call(client, actions.sessionWait.name, waitArgs(after, 300));
        latencies[`${name} timeout`] = performance.now() - started;
        assert.ok(!timeout.isError, timeout.summary);
        assert.equal(field(timeout.value, "event"), null);
        assert.match(String(field(timeout.value, "cursor")), /^[0-9a-f]{32}:\d+$/);
      }
      const tooLong = await call(codex, actions.sessionWait.name, waitArgs(codexCursor, 50_001));
      assert.ok(tooLong.isError);

      const abort = new AbortController();
      const canceled = codex.callTool(
        { name: actions.sessionWait.name, arguments: waitArgs(codexCursor, 10_000) },
        undefined,
        { signal: abort.signal },
      );
      const cancellation = assert.rejects(canceled);
      await delay(150);
      abort.abort();
      await cancellation;
      const nextWait = await call(codex, actions.sessionWait.name, waitArgs(codexCursor, 40));
      assert.ok(!nextWait.isError, nextWait.summary);
      assert.equal(field(nextWait.value, "event"), null);

      const paired = await person.call("pair.agent", { agent: "claude", auto: true });
      await claude.close();
      const cli = (...args: string[]) =>
        new Promise<string>((resolve, reject) => {
          const launcher = path.join(
            root,
            process.platform === "win32" ? "apps/cli/bin/irudd.cmd" : "apps/cli/bin/irudd",
          );
          const windows = process.platform === "win32";
          const command = windows ? "cmd.exe" : launcher;
          const argv = windows
            ? ["/d", "/s", "/c", `""${launcher}" ${args.map((arg) => `"${arg}"`).join(" ")}"`]
            : args;
          execFile(
            command,
            argv,
            { env, windowsHide: true, windowsVerbatimArguments: windows, timeout: 15_000 },
            (error, stdout, stderr) => {
              if (error) reject(new Error(stderr || error.message));
              else resolve(stdout);
            },
          );
        });
      const captureFile = path.join(scratch, "capture.json");
      const cliRead = await cli(
        "session",
        "read",
        "--capture",
        "--credential",
        paired.credentialFile,
      );
      fs.writeFileSync(captureFile, cliRead);
      const capture: unknown = JSON.parse(cliRead);
      const captureId = String(field(capture, "image", "id"));
      const saved: unknown = JSON.parse(
        await cli(
          "session",
          "image",
          captureId,
          "--from",
          captureFile,
          "--credential",
          paired.credentialFile,
        ),
      );
      assert.equal(field(saved, "base64"), png);
      const after = String(field(capture, "state", "cursor"));
      let cliWakeAt = 0;
      const background = cli(
        "session",
        "wait",
        after,
        "--for",
        "steer",
        "--timeout-ms",
        "10000",
        "--credential",
        paired.credentialFile,
      ).then((output) => {
        cliWakeAt = performance.now();
        return output;
      });
      void background.catch(() => undefined);
      const deadline = Date.now() + 5_000;
      while (
        (await person.call("recipient.check", { agent: "claude" })).availability.state !==
        "inbox-only"
      ) {
        assert.ok(Date.now() < deadline, "CLI child did not connect");
        await delay(20);
      }
      await delay(100);
      assert.equal(cliWakeAt, 0);
      const cliText = "Wake a Claude Code background command";
      const sentAt = performance.now();
      const sent = await send("claude", cliText, "session-gate-cli");
      assertMessage(JSON.parse(await background), sent.messageId, cliText);
      latencies["claude background CLI"] = cliWakeAt - sentAt;

      assert.ok(host);
      await stop(host);
      person = await launchHost(false);
      const stale = await call(codex, actions.sessionWait.name, waitArgs(codexCursor, 0));
      assert.ok(stale.isError);
      assert.match(stale.summary ?? "", /^SessionCursorExpired:/);
      await wake(codex, "codex", "codex-after-restart");
      assert.deepEqual(windowErrors, []);
      t.diagnostic(`wake timings (ms), send to result: ${JSON.stringify(latencies)}`);
    } finally {
      await Promise.allSettled(clients.map((client) => client.close()));
      for (const person of people) person.close();
      if (host) await stop(host);
      fs.rmSync(scratch, { recursive: true, force: true });
    }
  },
);
