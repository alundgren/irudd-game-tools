import assert from "node:assert/strict";
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs";
import path from "node:path";
import { createInterface } from "node:readline";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { isJson, isJsonObject } from "@irudd/document";
import { actions, exposedActions } from "@irudd/workshop/actions";
import { envelope } from "@irudd/workshop/client";
import { doc, sessionFixture } from "./session-fixture.js";

const prompts = [
  "Read the live workshop. Let's work on this character together.",
  "I have the workshop open. Read the live session, then wait there for my next instruction.",
  "First inspect a live viewport capture, then wait in the workshop for my next instruction. Keep listening there after the change.",
];
const wingMessage =
  "Use the live Wing span control to make the wings about 30% wider and keep them mirrored. Then resume listening in the workshop.";
const codexMessage = "The workspace is ready for the Codex check.";

function parse(line: string) {
  try {
    const value: unknown = JSON.parse(line);
    return isJson(value) && isJsonObject(value) ? value : undefined;
  } catch {
    return undefined;
  }
}

function stop(child: ChildProcess) {
  if (!child.pid || child.exitCode !== null || child.signalCode !== null) return;
  if (process.platform === "win32")
    spawnSync("taskkill.exe", ["/PID", String(child.pid), "/T", "/F"], {
      stdio: "ignore",
      windowsHide: true,
    });
  else process.kill(-child.pid, "SIGKILL");
}

async function rehearse(kind: "claude" | "codex", prompt: string, edit = false, direct = false) {
  const started = performance.now();
  const fixture = await sessionFixture();
  if (direct) {
    const policy = await fixture.person.call("apply", {
      request: envelope(doc, 1, { type: "policy.set", agentDirectEdit: true }, "native-direct"),
    });
    assert.equal(policy.kind, "committed");
    prompt +=
      " Before waiting, use read_document and edit_document to rename p-wing-left to Sail with a part.rename operation.";
  }
  const config = path.join(fixture.scratch, "mcp.json");
  const q = JSON.stringify;
  fs.writeFileSync(
    config,
    q({
      mcpServers: {
        irudd_wake: {
          command: process.execPath,
          args: fixture.mcpArgs,
          env: { IRUDD_STATE_DIR: fixture.stateDir },
        },
      },
    }),
  );
  const args =
    kind === "claude"
      ? [
          "-p",
          "--model",
          "haiku",
          "--strict-mcp-config",
          "--mcp-config",
          config,
          "--setting-sources",
          "",
          "--no-session-persistence",
          "--output-format",
          "stream-json",
          "--verbose",
          "--max-turns",
          "16",
          "--tools",
          "",
          "--allowedTools",
          exposedActions("mcp")
            .map(({ name }) => `mcp__irudd_wake__${name}`)
            .join(","),
        ]
      : [
          "exec",
          "--json",
          "--ephemeral",
          "--ignore-user-config",
          "--skip-git-repo-check",
          "-c",
          `mcp_servers.irudd_wake.command=${q(process.execPath)}`,
          "-c",
          `mcp_servers.irudd_wake.args=${q(fixture.mcpArgs)}`,
          "-c",
          `mcp_servers.irudd_wake.env.IRUDD_STATE_DIR=${q(fixture.stateDir)}`,
          "-",
        ];
  const env = { ...fixture.env };
  delete env["CLAUDECODE"];
  const child = spawn(kind, args, {
    cwd: fixture.scratch,
    env,
    stdio: ["pipe", "pipe", "pipe"],
    detached: process.platform !== "win32",
    windowsHide: true,
  });
  const closed = once(child, "close");
  void closed.catch(() => undefined);
  const stderr: string[] = [];
  child.stderr.setEncoding("utf8").on("data", (chunk: string) => stderr.push(chunk));
  child.stdin.on("error", () => undefined);
  child.stdin.end(prompt);
  const lines = createInterface({ input: child.stdout });
  const tools: string[] = [];
  let waits = 0;
  let actedAfterDelivery = false;
  let sentAt = 0;
  let wokeAt = 0;
  let imageReceived = false;
  let delivered: Promise<unknown> | undefined;
  const transcript: string[] = [];
  const text = kind === "codex" ? codexMessage : wingMessage;
  const safe = setTimeout(() => stop(child), 85_000);
  try {
    for await (const line of lines) {
      const entry = parse(line);
      if (!entry) continue;
      const item = entry["item"];
      const message = entry["message"];
      const content = isJsonObject(message) ? message["content"] : undefined;
      if (kind === "claude" && entry["type"] === "assistant" && Array.isArray(content)) {
        const blocks: unknown[] = content;
        for (const block of blocks) {
          if (!isJson(block) || !isJsonObject(block)) continue;
          if (block["type"] === "tool_use" && typeof block["name"] === "string")
            tools.push(block["name"].split("__").at(-1) ?? "");
          if (block["type"] === "text" && typeof block["text"] === "string")
            transcript.push(block["text"]);
        }
      }
      if (entry["type"] === "result" && typeof entry["result"] === "string")
        transcript.push(entry["result"]);
      if (
        kind === "codex" &&
        entry["type"] === "item.started" &&
        isJsonObject(item) &&
        item["type"] === "mcp_tool_call" &&
        typeof item["tool"] === "string"
      )
        tools.push(item["tool"]);
      if (
        entry["type"] === "item.completed" &&
        isJsonObject(item) &&
        item["type"] === "agent_message" &&
        typeof item["text"] === "string"
      )
        transcript.push(item["text"]);
      if (
        kind === "claude" &&
        entry["type"] === "user" &&
        line.includes(fixture.settings.capture.toString("base64"))
      )
        imageReceived = true;
      if (
        sentAt &&
        !wokeAt &&
        line.includes(text) &&
        (entry["type"] === "user" || entry["type"] === "item.completed")
      )
        wokeAt = performance.now();
      const count = tools.filter((name) => name === "session_wait").length;
      if (count === waits) {
        if (kind === "codex" && wokeAt) break;
        continue;
      }
      waits = count;
      if (waits === 1) {
        await delay(350);
        if (kind === "claude" && !edit) {
          assert.equal(child.exitCode, null, "the probe should still be waiting in the tool");
          break;
        }
        sentAt = performance.now();
        delivered = fixture.send(kind, text, `native-wake-${kind}`);
        await delivered;
      } else if (edit && fixture.outcomes.drafted && wokeAt) {
        actedAfterDelivery = true;
        assert.equal(child.exitCode, null, "the probe should still be waiting after acting");
        break;
      }
    }
    await delivered;
    const failure = JSON.stringify({
      tools,
      waits,
      actions: fixture.outcomes.actions,
      transcript,
      stderr: stderr.join("").slice(-1000),
      exit: child.exitCode,
    });
    assert.ok(tools.includes("session_read") && waits > 0, failure);
    assert.doesNotMatch(
      transcript.join("\n"),
      /what would you like|what should I|tell me what/i,
      failure,
    );
    if (kind === "codex") assert.ok(wokeAt, failure);
    if (direct) {
      assert.ok(tools.includes(actions.edit.name), failure);
      const head = await fixture.person.call("current", { documentId: doc });
      assert.equal(
        head.document?.parts.find(({ id }) => id === "p-wing-left")?.label,
        "Sail",
        failure,
      );
    }
    if (edit) {
      assert.ok(wokeAt && actedAfterDelivery && waits >= 2, failure);
      assert.ok(
        fixture.outcomes.captures > 0 && imageReceived,
        "Haiku should receive a 64×64 viewport PNG",
      );
      const { proposals } = await fixture.person.call("inspect", { documentId: doc });
      assert.ok(
        proposals.some(
          (proposal) => proposal.status === "draft" && proposal.author.id === "claude",
        ),
      );
    }
    assert.deepEqual(fixture.errors, []);
    return {
      tools,
      waits,
      imageReceived,
      wakeMs: wokeAt ? +(wokeAt - sentAt).toFixed(1) : null,
      ms: +(performance.now() - started).toFixed(1),
    };
  } finally {
    clearTimeout(safe);
    lines.close();
    stop(child);
    await closed.catch(() => undefined);
    await fixture.close();
  }
}

for (const [index, prompt] of prompts.entries())
  test(`cold-start Haiku probe ${index + 1}`, { timeout: 95_000, concurrency: true }, async (t) => {
    const result = await rehearse("claude", prompt, index === 2, index === 0);
    t.diagnostic(JSON.stringify(result));
  });

test("native Codex waits and receives a steering message", { timeout: 95_000 }, async (t) => {
  const result = await rehearse(
    "codex",
    "Read the live Irudd workshop and listen for the next instruction there.",
    false,
    true,
  );
  t.diagnostic(JSON.stringify(result));
});
