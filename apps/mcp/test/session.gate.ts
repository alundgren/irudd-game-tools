import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { actions } from "@irudd/workshop/actions";
import { connect, WorkshopError, type WorkshopClient } from "@irudd/workshop/client";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { HostConnection } from "../src/connection.js";
import { sessionTools } from "../src/session.js";
import { doc, fixturePng, root, sessionFixture, stamp, view } from "./session-fixture.js";

function field(value: unknown, ...keys: string[]): unknown {
  return keys.reduce<unknown>(
    (item, key) => (item && typeof item === "object" ? Reflect.get(item, key) : undefined),
    value,
  );
}

async function call(client: Client, name: string, args: Record<string, unknown> = {}) {
  const result = await client.callTool({ name, arguments: args });
  const content: unknown[] = Array.isArray(result.content) ? result.content : [];
  const [first, ...extra] = content;
  const summary = field(first, "text");
  assert.equal(typeof summary, "string");
  const isError = result.isError === true;
  const value: unknown = isError ? null : JSON.parse(String(summary));
  if (!isError) {
    assert.deepEqual(result.structuredContent, value);
    assert.equal(summary, JSON.stringify(value));
  }
  return { summary: String(summary), value, isError, extra };
}

const readName = actions.sessionRead.name;
const waitName = actions.sessionWait.name;
const actName = actions.sessionAct.name;
const waitArgs = (after: string, timeoutMs: number) => ({ after, timeoutMs });

function cursor(value: unknown, ...keys: string[]): string {
  const found = field(value, ...keys, "cursor");
  assert.match(String(found), /^[0-9a-f]{32}:\d+$/);
  return String(found);
}

function assertMessage(value: unknown, messageId: string, text: string, createdBy: unknown) {
  assert.deepEqual(field(value, "event"), {
    kind: "steer",
    messageId,
    delivered: true,
    text,
    documentId: doc,
    revision: 1,
    createdBy,
  });
}

function cli(env: Record<string, string>, ...args: string[]) {
  return new Promise<{ code: number; value: unknown; stderr: string }>((resolve, reject) => {
    const windows = process.platform === "win32";
    const launcher = path.join(root, windows ? "apps/cli/bin/irudd.cmd" : "apps/cli/bin/irudd");
    const command = windows ? "cmd.exe" : launcher;
    const argv = windows
      ? ["/d", "/s", "/c", `""${launcher}" ${args.map((arg) => `"${arg}"`).join(" ")}"`]
      : args;
    execFile(
      command,
      argv,
      { env, windowsHide: true, windowsVerbatimArguments: windows, timeout: 65_000 },
      (error, stdout, stderr) => {
        if (error && typeof error.code !== "number") {
          reject(error);
          return;
        }
        const value: unknown = stdout.trim().startsWith("{") ? JSON.parse(stdout) : stdout;
        resolve({ code: typeof error?.code === "number" ? error.code : 0, value, stderr });
      },
    );
  });
}

test(
  "session transports, cancellation and window events through a real host without a channel",
  { timeout: 85_000 },
  async (t) => {
    const fixture = await sessionFixture();
    const clients: Client[] = [];
    const latencies: Record<string, number> = {};
    const start = async (name: string) => {
      const client = new Client({ name, version: "session-gate" });
      clients.push(client);
      await client.connect(
        new StdioClientTransport({
          command: process.execPath,
          args: fixture.mcpArgs,
          env: fixture.env,
          stderr: "pipe",
        }),
      );
      assert.equal(client.getServerCapabilities()?.experimental?.["claude/channel"], undefined);
      return client;
    };
    const read = async (client: Client, capture = false) => {
      const result = await call(client, readName, { capture });
      assert.ok(!result.isError, result.summary);
      assert.deepEqual(field(result.value, "state", "stamp"), stamp);
      assert.deepEqual(field(result.value, "state", "selection"), view.selection);
      assert.deepEqual(field(result.value, "state", "camera"), view.camera);
      assert.deepEqual(field(result.value, "snapshot", "controls"), ["Viewport"]);
      if (capture) {
        assert.deepEqual(result.extra, [
          { type: "image", mimeType: "image/png", data: fixturePng.toString("base64") },
        ]);
        assert.equal(field(result.value, "image", "width"), 64);
        assert.equal(field(result.value, "image", "height"), 64);
      }
      return cursor(result.value, "state");
    };
    const wake = async (client: Client, agent: string, run: string) => {
      const after = await read(client, run === "claude");
      let wakeAt = 0;
      const pending = call(client, waitName, waitArgs(after, 10_000)).then((result) => {
        wakeAt = performance.now();
        return result;
      });
      await delay(150);
      assert.equal(wakeAt, 0);
      const message = `Wake fixture message for ${run}`;
      const sentAt = performance.now();
      const sent = await fixture.send(agent, message, `session-gate-${run}`);
      const result = await pending;
      latencies[run] = wakeAt - sentAt;
      assert.ok(!result.isError, result.summary);
      assertMessage(result.value, sent.messageId, message, sent.createdBy);
      return read(client);
    };
    try {
      const claude = await start("claude-code");
      const codex = await start("codex");
      const claudeCursor = await wake(claude, "claude", "claude");
      const codexCursor = await wake(codex, "codex", "codex");
      assert.deepEqual(
        field(
          (await call(codex, actions.sessionQuery.name, { query: { text: "Wing" } })).value,
          "result",
          "query",
        ),
        { text: "Wing" },
      );
      const missingStamp = await call(codex, actName, { stamp: null, steps: [] });
      assert.ok(missingStamp.isError);
      assert.match(missingStamp.summary, /A document is open.*pass state\.stamp/i);
      const look = await call(codex, actName, {
        stamp: { ...stamp, revision: 0 },
        steps: [],
        intent: "look",
      });
      assert.equal(field(look.value, "status"), "completed");

      for (const [client, after, agent] of [
        [claude, claudeCursor, "claude"],
        [codex, codexCursor, "codex"],
      ] as const) {
        const began = performance.now();
        const timeout = await call(client, waitName, waitArgs(after, 300));
        latencies[`${agent} timeout`] = performance.now() - began;
        assert.ok(!timeout.isError, timeout.summary);
        assert.equal(
          field(timeout.value, "event"),
          null,
          "default wait must ignore this connection's own act",
        );
        cursor(timeout.value);
      }
      assert.ok((await call(codex, waitName, waitArgs(codexCursor, 50_001))).isError);

      fixture.settings.confirm = true;
      const act = await call(codex, actName, { stamp, steps: [], intent: "edit" });
      assert.equal(field(act.value, "status"), "waiting-for-person");
      const confirmId = String(field(act.value, "confirmId"));
      const captureId = String(field(act.value, "image", "id"));
      const after = cursor(act.value);
      const abort = new AbortController();
      const canceled = assert.rejects(
        codex.callTool({ name: waitName, arguments: waitArgs(after, 10_000) }, undefined, {
          signal: abort.signal,
        }),
      );
      await delay(150);
      abort.abort();
      await canceled;
      const personState = (await fixture.person.call("session.read", {})).state;
      assert.equal(personState.pendingConfirm?.id, confirmId);
      assert.equal(
        personState.participants.find(({ actor }) => actor.id === "codex")?.status,
        "waiting",
      );
      assert.equal(fixture.outcomes.canceledConfirmations, 0);
      const codexPair = await fixture.person.call("pair.agent", { agent: "codex", auto: true });
      const claudePair = await fixture.person.call("pair.agent", { agent: "claude", auto: true });
      const foreignImage = await cli(
        fixture.env,
        "session",
        "image",
        captureId,
        "--credential",
        claudePair.credentialFile,
      );
      assert.equal(foreignImage.code, 5);
      assert.match(foreignImage.stderr, /expired or is unavailable/);
      const capturePath = path.join(fixture.scratch, "from-mcp.png");
      const saved = await cli(
        fixture.env,
        "session",
        "image",
        captureId,
        "--capture-file",
        capturePath,
        "--credential",
        codexPair.credentialFile,
      );
      assert.equal(saved.code, 0, saved.stderr);
      assert.equal(field(saved.value, "path"), capturePath);
      assert.deepEqual(fs.readFileSync(capturePath), fixturePng);

      const first = call(codex, waitName, waitArgs(after, 10_000));
      await delay(100);
      const second = call(codex, waitName, waitArgs(after, 10_000));
      assert.equal(field((await first).value, "event"), null);
      const resolved = await fixture.person.call("session.respond", {
        kind: "act-settled",
        windowId: fixture.windowId,
        actId: confirmId,
        decision: "declined",
      });
      assert.equal(resolved.accepted, true);
      assert.equal(field((await second).value, "event", "status"), "declined");
      fixture.settings.confirm = false;

      const absentFromMcp = (await codex.listTools()).tools.every(
        ({ name }) => name !== actions.sessionImage.name,
      );
      assert.ok(absentFromMcp);
      const cliPng = await cli(
        fixture.env,
        "session",
        "read",
        "--capture",
        "--credential",
        claudePair.credentialFile,
      );
      assert.equal(cliPng.code, 0, cliPng.stderr);
      const tempPng = String(field(cliPng.value, "image", "path"));
      try {
        assert.equal(field(cliPng.value, "image", "byteLength"), fixturePng.byteLength);
        assert.equal(field(cliPng.value, "image", "width"), 64);
        assert.equal(field(cliPng.value, "image", "height"), 64);
        assert.equal(field(cliPng.value, "image", "base64"), undefined);
        assert.deepEqual(fs.readFileSync(tempPng), fixturePng);
      } finally {
        if (path.basename(tempPng).startsWith("irudd-session-"))
          fs.rmSync(tempPng, { force: true });
      }

      fixture.settings.capture = Buffer.concat([
        fixturePng,
        Buffer.alloc(3_750_001 - fixturePng.length),
      ]);
      const large = await call(codex, actName, { stamp, steps: [], intent: "look" });
      assert.equal(field(large.value, "status"), "completed");
      assert.match(String(field(large.value, "actId")), /^[\da-f-]+$/);
      assert.deepEqual(large.extra, []);
      assert.match(String(field(large.value, "imageError")), /irudd session image/);
      const largeFile = path.join(fixture.scratch, "large.png");
      const largeId = String(field(large.value, "image", "id"));
      const downloaded = await cli(
        fixture.env,
        "session",
        "image",
        largeId,
        "--capture-file",
        largeFile,
        "--credential",
        codexPair.credentialFile,
      );
      assert.equal(downloaded.code, 0, downloaded.stderr);
      assert.deepEqual(fs.readFileSync(largeFile), fixture.settings.capture);
      fixture.settings.capture = fixturePng;

      const tooWide = Buffer.from(fixturePng);
      tooWide.writeUInt32BE(1569, 16);
      fixture.settings.capture = tooWide;
      const badCapture = await call(codex, readName, { capture: true });
      assert.ok(badCapture.isError);
      assert.match(badCapture.summary, /1568 pixels/);
      fixture.settings.capture = fixturePng;

      const hostConnection = new HostConnection(
        { kind: "credential", file: codexPair.credentialFile },
        fixture.stateDir,
      );
      const host = await connect({
        credential: { role: "agent", file: codexPair.credentialFile },
        stateDir: fixture.stateDir,
      });
      const failedImage: WorkshopClient = {
        ...host,
        call(method, params) {
          if (method === "session.image")
            return Promise.reject(
              new WorkshopError({
                _tag: "SessionImageMissing",
                message: "Capture expired during download.",
              }),
            );
          return host.call(method, params);
        },
      };
      t.mock.method(hostConnection, "open", async () => failedImage);
      try {
        const binder = sessionTools(hostConnection).find((tool) => tool.tool.name === actName);
        assert.ok(binder);
        const result = await binder.call(
          { stamp, steps: [], intent: "look" },
          new AbortController().signal,
        );
        assert.equal(field(result.structuredContent, "status"), "completed");
        assert.match(String(field(result.structuredContent, "actId")), /^[\da-f-]+$/);
        assert.equal(
          field(result.structuredContent, "imageError"),
          "Capture expired during download.",
        );
        assert.equal(result.content.length, 1);
      } finally {
        host.close();
      }

      const closing = call(codex, waitName, waitArgs(await read(codex), 5_000));
      await delay(100);
      await fixture.person.call("session.unserve", { windowId: fixture.windowId });
      assert.equal(field((await closing).value, "event", "state", "windowId"), null);
      const closed = await call(codex, readName, { capture: true });
      assert.equal(field(closed.value, "window"), "closed");
      assert.match(String(field(closed.value, "hint")), /Ask the person to open the workshop/);
      const reopen = call(codex, waitName, waitArgs(cursor(closed.value, "state"), 5_000));
      await delay(100);
      const windowId = await fixture.serve();
      assert.equal(field((await reopen).value, "event", "state", "windowId"), windowId);

      const turnedOn = call(codex, waitName, waitArgs(await read(codex), 5_000));
      await fixture.person.call("session.publish", { windowId, view: { ...view, handsOff: true } });
      const handsOff = await turnedOn;
      assert.equal(field(handsOff.value, "event", "state", "handsOff"), true);
      const refused = await call(codex, actName, { stamp, steps: [], intent: "look" });
      assert.ok(refused.isError);
      assert.match(refused.summary, /^HandsOff: The person turned on Hands off\./);
      const released = call(codex, waitName, waitArgs(cursor(handsOff.value), 5_000));
      await fixture.person.call("session.publish", { windowId, view });
      assert.equal(field((await released).value, "event", "state", "handsOff"), false);

      const waitHelp = await cli(fixture.env, "session", "wait", "--help");
      assert.match(String(waitHelp.value), /--timeout <seconds>/);
      assert.doesNotMatch(String(waitHelp.value), /--capture|--document|--from|--offset/);
      const timed = await cli(
        fixture.env,
        "session",
        "wait",
        await read(claude),
        "--timeout",
        "0",
        "--credential",
        claudePair.credentialFile,
      );
      assert.equal(timed.code, 2);
      assert.equal(field(timed.value, "event"), null);
      cursor(timed.value);
      const cliCursor = await read(claude);
      await claude.close();
      let cliWakeAt = 0;
      const background = cli(
        fixture.env,
        "session",
        "wait",
        cliCursor,
        "--credential",
        claudePair.credentialFile,
      ).then((result) => {
        cliWakeAt = performance.now();
        return result;
      });
      void background.catch(() => undefined);
      const onlineDeadline = Date.now() + 30_000;
      while (
        (await fixture.person.call("recipient.check", { agent: "claude" })).availability.state !==
        "inbox-only"
      ) {
        assert.ok(Date.now() < onlineDeadline, "CLI child did not connect");
        await delay(20);
      }
      await delay(process.env["IRUDD_SESSION_GATE_LONG_WAIT"] === "1" ? 51_000 : 100);
      assert.equal(cliWakeAt, 0);
      const cliText = "Wake a Claude Code background command";
      const sentAt = performance.now();
      const sent = await fixture.send("claude", cliText, "session-gate-cli");
      const cliWake = await background;
      assert.equal(cliWake.code, 0, cliWake.stderr);
      assertMessage(cliWake.value, sent.messageId, cliText, sent.createdBy);
      latencies["claude background CLI"] = cliWakeAt - sentAt;

      await fixture.restart();
      const stale = await call(codex, waitName, waitArgs(codexCursor, 0));
      assert.ok(stale.isError);
      assert.match(stale.summary, /^SessionCursorExpired:.*host restart.*session_read/);
      await wake(codex, "codex", "codex-after-restart");
      assert.deepEqual(fixture.errors, []);
      t.diagnostic(`wake timings in ms from send to result ${JSON.stringify(latencies)}`);
    } finally {
      await Promise.allSettled(clients.map((client) => client.close()));
      await fixture.close();
    }
  },
);
