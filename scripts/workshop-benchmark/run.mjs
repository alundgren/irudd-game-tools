import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import {
  closeSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import baseline, { recoverHost } from "./baseline.mjs";
import { measure, readTrace, sha256, summarize } from "./evidence.mjs";
import {
  agentId,
  documentId,
  inboxRoute,
  prepare,
  renderSettings,
  selectionLabel,
  tasks,
} from "./fixture.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const register = new URL("../../packages/document/test/support/register.ts", import.meta.url).href;
const options = {
  adapter: { type: "string" },
  baseline: { type: "string" },
  claude: { type: "string", default: "claude" },
  run: { type: "boolean" },
  "setup-only": { type: "boolean" },
  revalidate: { type: "string" },
  out: { type: "string" },
  window: { type: "string" },
  "probe-pin": { type: "boolean" },
  "allow-version-drift": { type: "boolean" },
  help: { type: "boolean", short: "h" },
};
const { values } = parseArgs({ options });
if (values.help) {
  console.log(
    "node scripts/workshop-benchmark/run.mjs [--setup-only | --run | --revalidate DIR] " +
      "[--adapter FILE] [--baseline FILE] [--claude PATH] [--window hidden|visible] [--allow-version-drift] [--probe-pin] [--out FILE]",
  );
  process.exit(0);
}

assert.ok(
  [values.run, values["setup-only"], values.revalidate].filter(Boolean).length <= 1,
  "Choose one of --run, --setup-only, or --revalidate.",
);
const requiredNode = JSON.parse(readFileSync(join(root, "package.json"), "utf8")).engines.node;
assert.equal(
  process.versions.node.split(".")[0],
  /^>=(\d+)/.exec(requiredNode)?.[1],
  `Use the Node major version required by package.json (${requiredNode}).`,
);
const adapterPath = values.adapter
  ? resolve(values.adapter)
  : fileURLToPath(new URL("./baseline.mjs", import.meta.url));
const adapter = values.adapter ? (await import(pathToFileURL(adapterPath))).default : baseline;
const setupOnly = !values.run;
assert.ok(!values["probe-pin"] || (values["setup-only"] && adapter.probePin),
  "Use --probe-pin with --setup-only and a pin-capable adapter.");
const repetitions = setupOnly ? 2 : 3;
const windowVisibility = values.window ?? "hidden";
assert.ok(
  ["hidden", "visible"].includes(windowVisibility),
  "Use --window hidden or --window visible.",
);
const harnessSha256 = Object.fromEntries(
  [
    ...["run.mjs", "fixture.mjs", "evidence.mjs"].map((file) => [
      file,
      new URL(file, import.meta.url),
    ]),
    ["adapter", adapterPath],
  ].map(([name, path]) => [name, sha256(readFileSync(path))]),
);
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

const windows = process.platform === "win32";
const children = new Map();
const controller = new AbortController();
const { signal } = controller;
let signalExitCode;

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
    signalExitCode = exitCode;
    controller.abort(new Error(`Interrupted by ${signal}.`));
    for (const child of children.keys()) terminate(child);
  });
}

function start(command, args, { stdout = "ignore", ...options } = {}) {
  signal.throwIfAborted();
  const child = spawn(command, args, {
    ...options,
    detached: !windows,
    windowsHide: true,
    stdio: ["ignore", stdout, "pipe"],
  });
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
  children.set(child, done);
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

async function preflight(server, task, fixture) {
  const fromMcp = createRequire(join(root, "apps/mcp/package.json"));
  const [{ Client }, { StdioClientTransport }] = await Promise.all(
    ["index", "stdio"].map(
      (name) =>
        import(pathToFileURL(fromMcp.resolve(`@modelcontextprotocol/sdk/client/${name}.js`))),
    ),
  );
  signal.throwIfAborted();
  const transport = new StdioClientTransport({ ...server, stderr: "pipe" });
  const client = new Client({ name: "workshop-benchmark", version: "1" });
  const requestOptions = { timeout: 10_000, signal };
  let closing;
  const close = () => (closing ??= transport.close());
  const cancel = () => void close().catch(() => {});
  let stderr = "";
  transport.stderr?.setEncoding("utf8").on("data", (chunk) => {
    stderr = (stderr + chunk).slice(-4000);
  });
  signal.addEventListener("abort", cancel, { once: true });
  try {
    await client.connect(transport, requestOptions);
    const discovery = await client.listTools({}, requestOptions);
    const { tools } = discovery;
    const tool = adapter.preflightTool ?? "workshop_status";
    assert.ok(
      tools.some(({ name }) => name === tool),
      `MCP tool ${tool} is available`,
    );
    const call = async (name, args = {}) => {
      const reply = await client.callTool({ name, arguments: args }, undefined, requestOptions);
      assert.ok(!reply.isError, JSON.stringify(reply.content));
      return reply.structuredContent;
    };
    const status = await call(tool);
    const ready = await adapter.verifyPreflight?.({ status, task, fixture, call });
    const pin = values["probe-pin"] && task.id === "shoulder" ? await adapter.probePin({ task, ready, call }) : undefined;
    const listed = JSON.stringify(discovery);
    return {
      toolListBytes: Buffer.byteLength(listed),
      toolListCharacters: listed.length,
      ...(ready ? { ready } : {}),
      ...(pin ? { pin } : {}),
    };
  } catch (error) {
    throw new Error(`Workshop MCP preflight failed: ${error.message} ${stderr.trim()}`);
  } finally {
    signal.removeEventListener("abort", cancel);
    await close();
  }
}

async function observeHost(task, fixture) {
  if (task.id === "shoulder") return {};
  const { human, initial, selected, message } = fixture;
  const head = await human.call("inspect", { documentId });
  const byAgent = head.history.some(({ revision, author, undone }) =>
    revision > initial.revision && !undone && author.kind === "agent" && author.id === agentId);
  const part = (view, id) => view.document.parts.find((p) => p.id === id);
  if (task.id === "tail") {
    const tail = initial.document.parts.find((p) => p.slot === "tail");
    assert.ok(tail, "The seeded starter must have a tail.");
    return {
      before: tail.size[2],
      after: part(head, tail.id)?.size[2] ?? null,
      tailPartId: tail.id,
      byAgent,
      revision: head.revision,
    };
  }
  const steering = await human.call("steer.get", { messageId: message.messageId });
  return {
    selectedPartLabel: part(head, selected.id)?.label ?? null,
    selectedPartId: selected.id,
    byAgent,
    steeringStatus: steering.status,
    acknowledged: !!steering.acknowledged,
  };
}

function score(task, run, trace) {
  const { host, images = [], pins = [], highlights = [] } = run.observations;
  if (task.id === "tail") {
    const extended = host.byAgent && Math.abs(host.after / host.before - 1.2) < 0.001;
    const sideShown = images.some(
      (image) =>
        image.documentId === documentId &&
        image.revision === host.revision &&
        image.view === "side" &&
        image.software === run.renderer.software &&
        (image.live ? image.width > 0 && image.height > 0 :
          image.width >= renderSettings.width * renderSettings.pixelRatio &&
          image.height >= renderSettings.height * renderSettings.pixelRatio),
    );
    return { extended, sideShown };
  }
  if (task.id === "shoulder") {
    const answer = trace.answer.toLowerCase();
    const displacement = Math.abs(task.edit.translate[0]);
    const metres = String(displacement).replace(".", "\\.");
    const centimetres = String(Math.round(displacement * 100));
    const amount = new RegExp("(?<![\\d.])(?:" + metres + "|" + centimetres + "\\s*cm)(?!\\d)");
    const diagnosis = answer.includes(task.edit.part)
      && amount.test(answer)
      && /\b(?:outwards?|laterally|to the left|away from (?:the )?(?:torso|body|shoulder)|along (?:the )?\+x)\b/.test(answer);
    const pointed = [...pins, ...highlights].some(
      (pin) => pin.documentId === documentId && pin.partId === task.edit.part,
    );
    return { diagnosis, pointed };
  }
  return {
    acked: host.acknowledged,
    renamed: host.byAgent && host.selectedPartLabel === selectionLabel,
    applied: host.steeringStatus === "applied",
  };
}

function scoreRun(task, run, trace, chosenModel) {
  Object.assign(run, measure(trace, chosenModel));
  run.verified = score(task, run, trace);
  const { acked: _partialCredit, ...required } = run.verified;
  run.completed =
    Object.values(required).every((value) => value === true) && !trace.error && run.exitCode === 0;
  run.drafted = Boolean(run.observations.draft) && !trace.error && run.exitCode === 0;
}

function writeResults(path, summary) {
  writeFileSync(path, JSON.stringify(summary, null, 2) + "\n");
  console.log(`Results: ${path}`);
}

async function revalidate(directory) {
  const sourcePath = join(directory, "results.json");
  const sourceBytes = readFileSync(sourcePath);
  const summary = JSON.parse(sourceBytes);
  const legacy = summary.schemaVersion === undefined;
  assert.ok(
    legacy ? summary.toolset === "baseline" && adapter === baseline : summary.schemaVersion === 2,
    "Unsupported capture schema.",
  );
  assert.equal(summary.toolset, adapter.id, "Use the adapter that captured this evidence.");
  assert.equal(summary.repetitions, 3, "Revalidation requires three trials per task.");
  assert.deepEqual(
    summary.tasks.map(({ id }) => id),
    tasks.map(({ id }) => id),
  );
  assert.equal(summary.model, model, "Recorded task model differs from this benchmark.");
  summary.revalidation = {
    captureSummarySha256: sha256(sourceBytes),
    captureResult: summary.result,
    captureHarnessSha256: summary.harnessSha256 ?? null,
  };
  summary.harnessSha256 = harnessSha256;
  summary.schemaVersion = 2;
  summary.windowVisibility ??= "hidden";
  if (values.window) assert.equal(windowVisibility, summary.windowVisibility);
  if (legacy) {
    summary.revalidation.captureExitCode = summary.blocker ? 1 : 0;
    summary.revalidation.captureBlocker = summary.blocker;
  }
  for (const task of summary.tasks) {
    const { runs, medians: _medians, completions: _completions, draftedForReview: _drafted, ...definition } = task;
    assert.deepEqual(
      definition,
      tasks.find(({ id }) => id === task.id),
      "Recorded task differs from fixture.",
    );
    assert.deepEqual(
      runs.map(({ repetition }) => repetition),
      [1, 2, 3],
    );
    for (const run of runs) {
      signal.throwIfAborted();
      assert.equal(
        run.transcript,
        `${task.id}-${run.repetition}.jsonl`,
        "Unexpected transcript name.",
      );
      const trace = readTrace(join(directory, run.transcript));
      assert.equal(
        trace.transcriptSha256,
        run.transcriptSha256,
        `Transcript hash mismatch: ${run.transcript}`,
      );
      if (legacy) {
        const host = recoverHost(task, run, trace);
        run.observations = { ...(await adapter.observe({ task, trace, host })), host };
        if (task.steering) run.steeringRoute = inboxRoute;
        delete run.models;
      }
      Object.assign(run.observations, await adapter.observeTranscript?.({ task, trace, run }));
      scoreRun(task, run, trace, summary.model);
    }
  }
  summary.result = "passed";
  summary.blocker = null;
  summarize(summary, false);
  const output = values.out ? resolve(values.out) : join(directory, "revalidated-results.json");
  assert.notEqual(
    output,
    sourcePath,
    "Use a separate output file to preserve the capture summary.",
  );
  writeResults(output, summary);
}

if (values.revalidate) {
  await revalidate(resolve(values.revalidate));
  process.exit(0);
}

const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
const productPaths = ["apps", "packages", "pnpm-lock.yaml"];
const measuredCommit = git("rev-parse", "HEAD");
const buildPath = join(root, "apps/desktop/dist/build.json");
const buildHint = "Build the desktop from this checkout with pnpm --filter @irudd/desktop build.";
assert.ok(existsSync(buildPath), buildHint);
const desktopBuild = JSON.parse(readFileSync(buildPath, "utf8")).build;
assert.match(desktopBuild, /^[0-9a-f]{40}$/, buildHint);
assert.equal(
  git("status", "--porcelain", "--", ...productPaths),
  "",
  "Commit product changes before measuring.",
);
assert.equal(
  git("diff", "--name-only", desktopBuild, "HEAD", "--", ...productPaths),
  "",
  buildHint,
);

function claudeCommand(requested) {
  const command =
    windows && requested === "claude"
      ? (spawnSync("where.exe", ["claude"], { windowsHide: true, encoding: "utf8" })
          .stdout?.split(/\r?\n/)
          .find((path) => /\.(exe|cmd)$/i.test(path)) ?? requested)
      : requested;
  const executable = /[\\/]/.test(command) ? resolve(command) : command;
  if (!windows || !/\.cmd$/i.test(executable)) return { command: executable, args: [] };
  const binDirectory = dirname(resolve(executable));
  const packages = ["node_modules", ".."].map((entry) =>
    join(binDirectory, entry, "@anthropic-ai", "claude-code"),
  );
  const pkg = packages.find((path) => existsSync(join(path, "package.json")));
  assert.ok(
    pkg,
    "Could not locate the Claude Code npm package next to the shim. Use --claude with its native executable.",
  );
  const entry = JSON.parse(readFileSync(join(pkg, "package.json"), "utf8")).bin.claude;
  return { command: process.execPath, args: [resolve(pkg, entry)] };
}

const evidence = mkdtempSync(join(tmpdir(), "workshop-benchmark-"));
const scratch = mkdtempSync(join(tmpdir(), "irudd-workshop-bench-"));
const settingsPath = join(scratch, "settings.json");
writeFileSync(settingsPath, JSON.stringify(settings));
console.log(`Evidence directory: ${evidence}`);
const summary = {
  schemaVersion: 2,
  measuredCommit,
  desktopBuild,
  harnessSha256,
  windowVisibility,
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
let claudeBin;

async function runTask(task, repetition) {
  const started = performance.now();
  const name = `${task.id}-${repetition}`;
  const paths = {
    project: join(scratch, name, "project"),
    stateDir: join(scratch, name, "state"),
    userData: join(scratch, task.id, "user-data"),
  };
  mkdirSync(join(scratch, name));
  const run = {
    repetition,
    profile: repetition === 1 ? "cold" : "warm",
  };
  task.runs.push(run);
  let fixture;
  try {
    fixture = await prepare(task, paths, start, adapter, { windowVisibility, signal });
    run.renderer = fixture.renderer.gpu;
    if (fixture.steeringRoute) run.steeringRoute = fixture.steeringRoute;
    const server = await adapter.mcp({
      root,
      register,
      credentialFile: fixture.credentialFile,
      stateDir: paths.stateDir,
    });
    run.preflight = await preflight(server, task, fixture);
    signal.throwIfAborted();
    run.setupMs = Math.round(performance.now() - started);
    console.log(`${name}: desktop and MCP ready in ${run.setupMs} ms`);
    if (setupOnly) return;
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
        claudeBin.command,
        [
          ...claudeBin.args,
          ...claudeArgs,
          "--settings",
          settingsPath,
          "--mcp-config",
          config,
          "--",
          task.prompt,
        ],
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
    if (claude.stderr) writeFileSync(join(evidence, `${name}.stderr.txt`), claude.stderr);
    const trace = readTrace(path);
    run.transcriptSha256 = trace.transcriptSha256;
    signal.throwIfAborted();
    const host = await observeHost(task, fixture);
    run.observations = { ...(await adapter.observe({ task, trace, fixture, host })), host };
    Object.assign(run.observations, await adapter.observeTranscript?.({ task, trace, run }));
    try {
      scoreRun(task, run, trace, model);
    } catch (error) {
      const detail = outcome.error || trace.error || claude.stderr.trim();
      throw new Error(
        `${name}, Claude Code exit ${outcome.exitCode}: ${error.message}${detail ? ` (${detail})` : ""}`,
      );
    }
    console.log(
      `${name}: ${run.toolCalls} tool calls, ${run.inputTokens} input and ${run.outputTokens} output tokens, completed=${run.completed}`,
    );
  } finally {
    await fixture?.close();
    run.wallMs = Math.round(performance.now() - started);
  }
}

const started = performance.now();
try {
  if (!setupOnly) {
    console.log(
      "This run starts nine paid sessions. Baseline estimate: ~748k task input tokens, ~13k task output tokens and ~$1.08 at reported list prices. Usage consumes API or subscription quota.",
    );
  }
  if (!setupOnly || values.adapter) {
    claudeBin = claudeCommand(values.claude);
    try {
      summary.claudeVersion = execFileSync(claudeBin.command, [...claudeBin.args, "--version"], {
        cwd: scratch,
        encoding: "utf8",
        windowsHide: true,
        timeout: 10_000,
      }).trim();
    } catch (error) {
      throw new Error(
        `Could not start Claude Code. Set --claude to its executable or npm claude.cmd path. ${error.message}`,
      );
    }
  }
  if (values.adapter) {
    const benchmarkBaseline = JSON.parse(
      readFileSync(
        values.baseline
          ? resolve(values.baseline)
          : new URL("./baseline-results.json", import.meta.url),
        "utf8",
      ),
    );
    assert.equal(benchmarkBaseline.result, "passed", "Use a passing baseline for comparison.");
    assert.equal(
      windowVisibility,
      benchmarkBaseline.windowVisibility,
      "Use the baseline's window visibility.",
    );
    const versionDrift = summary.claudeVersion !== benchmarkBaseline.claudeVersion;
    assert.ok(
      !versionDrift || values["allow-version-drift"],
      `Baseline requires ${benchmarkBaseline.claudeVersion}. Found ${summary.claudeVersion}. Use --allow-version-drift to record a comparison with this difference.`,
    );
    summary.comparison = { baselineClaudeVersion: benchmarkBaseline.claudeVersion, versionDrift };
  }
  for (let repetition = 1; repetition <= repetitions; repetition++) {
    for (const task of summary.tasks) await runTask(task, repetition);
  }
  summary.result = setupOnly ? "setup-only" : "passed";
} catch (error) {
  summary.blocker = signal.reason?.message ?? error.message;
} finally {
  summary.wallMs = Math.round(performance.now() - started);
  for (const child of children.keys()) terminate(child);
  await Promise.all(children.values());
  try {
    rmSync(scratch, { recursive: true, maxRetries: 3 });
  } catch (error) {
    console.error(`Could not remove temporary benchmark projects at ${scratch}: ${error.message}`);
  }
  if (signal.aborted) {
    summary.result = "blocked";
    summary.blocker = signal.reason.message;
  }
  summarize(summary, setupOnly);
  writeResults(join(evidence, "results.json"), summary);
  if (values.out) writeResults(resolve(values.out), summary);
}
if (summary.blocker) {
  console.error(summary.blocker);
  process.exitCode = signalExitCode ?? 1;
}
