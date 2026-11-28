import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  closeSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import baseline from "./baseline.mjs";
import { agentId, documentId, prepare, renderSettings, selectionLabel, tasks } from "./fixture.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const register = new URL("../../packages/document/test/support/register.ts", import.meta.url).href;
const options = {
  adapter: { type: "string" },
  claude: { type: "string", default: "claude" },
  "setup-only": { type: "boolean" },
  help: { type: "boolean", short: "h" },
};
const { values } = parseArgs({ options });
if (values.help) {
  console.log(
    "node scripts/workshop-benchmark/run.mjs [--setup-only] [--adapter file.mjs] [--claude executable]",
  );
  process.exit(0);
}

const adapter = values.adapter
  ? (await import(pathToFileURL(resolve(values.adapter)))).default
  : baseline;
const repetitions = values["setup-only"] ? 1 : 3;
const model = "claude-sonnet-4-6";
const effort = "low";
const maxTurns = 12;
const timeoutMs = 180_000;
const system = [
  "You are assisting a person in Irudd Workshop. Use only the provided workshop MCP tools.",
  "Finish the requested task using the workshop when supported. Be concise and say which steps you could complete.",
  "Use a side view for the tail and a front view for the shoulder. For review renders use clay,",
  `${renderSettings.width} by ${renderSettings.height} CSS pixels, pixel ratio ${renderSettings.pixelRatio},`,
  `${renderSettings.light} lighting and animation time ${renderSettings.time} (rest pose).`,
].join(" ");
const settings = { disableAllHooks: true, autoMemoryEnabled: false };
const configName = "irudd";
const claudeArgs = [
  "-p",
  "--verbose",
  "--output-format",
  "stream-json",
  "--model",
  model,
  "--effort",
  effort,
  "--max-turns",
  String(maxTurns),
  "--no-session-persistence",
  "--disable-slash-commands",
  "--setting-sources",
  "",
  "--exclude-dynamic-system-prompt-sections",
  "--system-prompt",
  system,
  "--strict-mcp-config",
  "--tools",
  "",
  "--allowedTools",
  `mcp__${configName}__*`,
];

const fromMcp = createRequire(join(root, "apps/mcp/package.json"));
const { Client } = await import(
  pathToFileURL(fromMcp.resolve("@modelcontextprotocol/sdk/client/index.js"))
);
const { StdioClientTransport } = await import(
  pathToFileURL(fromMcp.resolve("@modelcontextprotocol/sdk/client/stdio.js"))
);
const windows = process.platform === "win32";
const children = new Set();

function terminate(child) {
  if (!child.pid || child.exitCode !== null || child.signalCode !== null) return;
  if (windows) {
    const killed = spawnSync("taskkill.exe", ["/PID", String(child.pid), "/T", "/F"], {
      windowsHide: true,
    });
    if (killed.status !== 0) child.kill();
  } else {
    try {
      process.kill(-child.pid, "SIGKILL");
    } catch (error) {
      if (error.code !== "ESRCH") throw error;
    }
  }
}

for (const [signal, exitCode] of [
  ["SIGINT", 130],
  ["SIGTERM", 143],
]) {
  process.once(signal, () => {
    for (const child of children) terminate(child);
    process.exit(exitCode);
  });
}

function start(command, args, { stdout = "ignore", ...options } = {}) {
  const child = spawn(command, args, {
    ...options,
    detached: !windows,
    windowsHide: true,
    stdio: ["ignore", stdout, "pipe"],
  });
  children.add(child);
  let stderr = "";
  let outcome;
  child.stderr.setEncoding("utf8").on("data", (chunk) => {
    stderr = (stderr + chunk).slice(-10_000);
  });
  const done = new Promise((settle) => {
    child.once("error", (error) => {
      outcome = { exitCode: null, error: error.message };
    });
    child.once("close", (exitCode, signal) => {
      children.delete(child);
      outcome ??= { exitCode, signal };
      settle(outcome);
    });
  });
  return {
    done,
    get stderr() {
      return stderr;
    },
    assertRunning() {
      if (outcome)
        throw new Error(`${command} stopped: ${JSON.stringify(outcome)} ${stderr.trim()}`);
    },
    async stop() {
      await Promise.race([done, delay(3000, undefined, { ref: false })]);
      terminate(child);
      await done;
    },
    async wait(timeoutMs) {
      const timeout = setTimeout(() => terminate(child), timeoutMs);
      try {
        return await done;
      } finally {
        clearTimeout(timeout);
      }
    },
  };
}

async function preflight(server) {
  const transport = new StdioClientTransport({ ...server, stderr: "pipe" });
  const client = new Client({ name: "workshop-benchmark", version: "1" });
  const requestOptions = { timeout: 10_000 };
  let stderr = "";
  transport.stderr?.setEncoding("utf8").on("data", (chunk) => {
    stderr = (stderr + chunk).slice(-4000);
  });
  try {
    await client.connect(transport, requestOptions);
    const { tools } = await client.listTools({}, requestOptions);
    const tool = adapter.preflightTool ?? "workshop_status";
    assert.ok(
      tools.some(({ name }) => name === tool),
      `MCP tool ${tool} is available`,
    );
    const status = await client.callTool({ name: tool, arguments: {} }, undefined, requestOptions);
    assert.ok(!status.isError, JSON.stringify(status.content));
  } catch (error) {
    throw new Error(`Workshop MCP preflight failed: ${error.message} ${stderr.trim()}`);
  } finally {
    await transport.close();
  }
}

function readTrace(path) {
  const events = readFileSync(path, "utf8")
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => JSON.parse(line));
  const calls = new Map();
  const results = new Map();
  const assistantModels = new Set();
  for (const event of events) {
    if (event.type === "assistant") assistantModels.add(event.message.model);
    for (const block of event.message?.content ?? []) {
      if (event.type === "assistant" && block.type === "tool_use") calls.set(block.id, block);
      if (event.type === "user" && block.type === "tool_result")
        results.set(block.tool_use_id, block);
    }
  }
  const result = events.findLast((event) => event.type === "result");
  const mcpStatus =
    events
      .find((event) => event.subtype === "init")
      ?.mcp_servers?.find((server) => server.name === configName)?.status ??
    "missing from the init event";
  const usage = result?.usage;
  const input = [
    usage?.input_tokens,
    usage?.cache_creation_input_tokens ?? 0,
    usage?.cache_read_input_tokens ?? 0,
  ];
  return {
    calls: [...calls.values()],
    results,
    mcpStatus,
    answer: result?.result ?? "",
    error:
      result?.errors?.join("\n") || (result?.is_error ? result.result || result.subtype : null),
    resultSubtype: result?.subtype ?? null,
    inputTokens: input.every(Number.isFinite) ? input.reduce((sum, count) => sum + count, 0) : null,
    outputTokens: usage?.output_tokens ?? null,
    assistantModels: [...assistantModels],
    models: Object.keys(result?.modelUsage ?? {}),
  };
}

function median(values) {
  if (values.length !== repetitions || values.some((value) => value === null)) return null;
  return [...values].sort((left, right) => left - right)[Math.floor(values.length / 2)];
}

async function score(task, fixture, trace) {
  const { human, initial, selected, message } = fixture;
  const head = await human.call("current", { documentId });
  const byAgent = (
    await human.call("changes", { documentId, since: initial.revision, by: "agent" })
  ).deltas.some((delta) => delta.actor.id === agentId);
  const part = (view, id) => view.document.parts.find((p) => p.id === id);
  const visual = await adapter.visual({ task, fixture, trace, head });
  let verified;
  switch (task.id) {
    case "tail": {
      const tail = initial.document.parts.find((p) => p.label === "Tail");
      assert.ok(tail, "tail exists in the seeded starter");
      const before = tail.size[2];
      const after = part(head, tail.id)?.size[2];
      const extended = byAgent && Math.abs(after / before - 1.2) < 0.001;
      verified = {
        before,
        after: after ?? null,
        extended,
        ...visual,
        complete: extended && visual.sideShown === true,
      };
      break;
    }
    case "shoulder":
      verified = { ...visual, complete: visual.diagnosis === true && visual.pinned === true };
      break;
    case "selected-part": {
      const renamed = byAgent && part(head, selected.id)?.label === selectionLabel;
      const steeringStatus = (await human.call("steer.get", { messageId: message.messageId }))
        .status;
      verified = { renamed, steeringStatus, complete: renamed && steeringStatus === "applied" };
      break;
    }
  }
  return verified;
}

const measuredCommit = execFileSync("git", ["rev-parse", "HEAD"], {
  cwd: root,
  encoding: "utf8",
}).trim();
const desktopBuild = JSON.parse(
  readFileSync(join(root, "apps/desktop/dist/build.json"), "utf8"),
).build;
assert.equal(desktopBuild, measuredCommit, "Build the desktop from this checkout before running.");
const sourceChanges = execFileSync(
  "git",
  ["status", "--porcelain", "--", "apps", "packages", "pnpm-lock.yaml"],
  { cwd: root, encoding: "utf8" },
);
assert.equal(sourceChanges.trim(), "", "Commit any product source changes before measuring.");

const evidenceDir = join(root, ".reference-cache");
mkdirSync(evidenceDir, { recursive: true });
const evidence = mkdtempSync(join(evidenceDir, "workshop-benchmark-"));
const scratch = mkdtempSync(join(tmpdir(), "irudd-workshop-bench-"));
const settingsPath = join(scratch, "settings.json");
writeFileSync(settingsPath, JSON.stringify(settings));
console.log(`Evidence directory: ${evidence}`);
const summary = {
  measuredCommit,
  desktopBuild,
  toolset: adapter.id,
  claudeVersion: null,
  model,
  effort,
  maxTurns,
  timeoutMs,
  startedAt: new Date().toISOString(),
  repetitions,
  system,
  settings,
  claudeArgs: [
    ...claudeArgs,
    "--settings",
    "<settings.json>",
    "--mcp-config",
    "<mcp.json>",
    "--",
    "<task prompt>",
  ],
  environment: { platform: process.platform, node: process.version, ENABLE_TOOL_SEARCH: "false" },
  result: "blocked",
  blocker: null,
  tasks: tasks.map((task) => ({ ...task, runs: [] })),
};

async function runTask(task, repetition) {
  const started = performance.now();
  const name = `${task.id}-${repetition}`;
  const paths = {
    project: join(scratch, name, "project"),
    stateDir: join(scratch, name, "state"),
    userData: join(scratch, task.id, "user-data"),
  };
  mkdirSync(join(scratch, name));
  const fixture = await prepare(task, paths, start, adapter);
  const run = {
    repetition,
    profile: repetition === 1 ? "cold" : "warm",
    renderer: fixture.renderer.gpu,
  };
  task.runs.push(run);
  try {
    const server = await adapter.mcp({
      root,
      register,
      credentialFile: fixture.credentialFile,
      stateDir: paths.stateDir,
    });
    await preflight(server);
    run.setupMs = Math.round(performance.now() - started);
    console.log(`${name}: desktop and MCP ready in ${run.setupMs} ms`);
    if (values["setup-only"]) return;
    const config = join(scratch, name, "mcp.json");
    writeFileSync(config, JSON.stringify({ mcpServers: { [configName]: server } }));
    const path = join(evidence, `${name}.jsonl`);
    const descriptor = openSync(path, "wx");
    const modelStarted = performance.now();
    let claude;
    try {
      const env = { ...process.env, ENABLE_TOOL_SEARCH: "false" };
      delete env.CLAUDECODE;
      delete env.CLAUDE_CODE_SIMPLE;
      claude = start(
        values.claude,
        [...claudeArgs, "--settings", settingsPath, "--mcp-config", config, "--", task.prompt],
        {
          cwd: scratch,
          stdout: descriptor,
          env,
        },
      );
    } finally {
      closeSync(descriptor);
    }
    const outcome = await claude.wait(timeoutMs);
    run.claudeMs = Math.round(performance.now() - modelStarted);
    run.exitCode = outcome.exitCode;
    run.transcript = `${name}.jsonl`;
    run.transcriptSha256 = createHash("sha256").update(readFileSync(path)).digest("hex");
    if (claude.stderr) writeFileSync(join(evidence, `${name}.stderr.txt`), claude.stderr);
    const trace = readTrace(path);
    if (trace.mcpStatus !== "connected" || trace.assistantModels.length === 0) {
      const detail =
        outcome.error || trace.error || claude.stderr.trim() || "See the local stream JSON.";
      throw new Error(
        `Claude Code did not establish a measurable MCP session (exit ${outcome.exitCode}, MCP ${trace.mcpStatus}): ${detail}`,
      );
    }
    run.models = trace.models;
    run.assistantModels = trace.assistantModels;
    run.resultSubtype = trace.resultSubtype;
    run.toolCalls = trace.calls.length;
    run.toolNames = trace.calls.map(({ name }) => name);
    run.inputTokens = trace.inputTokens;
    run.outputTokens = trace.outputTokens;
    run.verified = await score(task, fixture, trace);
    run.completed = run.verified.complete && !trace.error && outcome.exitCode === 0;
    console.log(
      `${name}: ${run.toolCalls} tool calls, ${run.inputTokens} input and ${run.outputTokens} output tokens, completed=${run.completed}`,
    );
  } finally {
    await fixture.close();
    run.wallMs = Math.round(performance.now() - started);
  }
}

const started = performance.now();
try {
  if (!values["setup-only"]) {
    summary.claudeVersion = execFileSync(values.claude, ["--version"], {
      cwd: scratch,
      encoding: "utf8",
      windowsHide: true,
      timeout: 10_000,
    }).trim();
  }
  for (let repetition = 1; repetition <= repetitions; repetition++) {
    for (const task of summary.tasks) await runTask(task, repetition);
  }
  if (values["setup-only"]) {
    summary.result = "setup-only";
  } else {
    const valid = summary.tasks
      .flatMap((task) => task.runs)
      .every(
        (run) =>
          run.inputTokens > 0 &&
          run.outputTokens > 0 &&
          run.assistantModels.length === 1 &&
          run.assistantModels[0] === model &&
          run.models.includes(model),
      );
    summary.result = valid ? "passed" : "failed";
    if (!valid) {
      summary.blocker = "At least one transcript lacked token usage or used an unexpected model.";
      console.error(summary.blocker);
    }
  }
} catch (error) {
  summary.blocker = error.message;
  console.error(summary.blocker);
} finally {
  summary.wallMs = Math.round(performance.now() - started);
  for (const task of summary.tasks) {
    if (values["setup-only"]) break;
    const measured = task.runs.filter((run) => run.completed !== undefined);
    task.medians = Object.fromEntries(
      ["toolCalls", "inputTokens", "outputTokens", "wallMs", "completed"].map((key) => [
        key,
        median(measured.map((run) => (key === "completed" ? Number(run.completed) : run[key]))),
      ]),
    );
    task.completions = measured.filter((run) => run.completed).length;
  }
  for (const child of children) terminate(child);
  try {
    rmSync(scratch, { recursive: true, maxRetries: 3 });
  } catch (error) {
    console.error(`Could not remove temporary benchmark projects at ${scratch}: ${error.message}`);
  }
  writeFileSync(join(evidence, "results.json"), JSON.stringify(summary, null, 2) + "\n");
}
if (summary.blocker) process.exitCode = 1;
