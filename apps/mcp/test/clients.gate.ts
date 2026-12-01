import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile, spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { actions, mcpDescription } from "@irudd/workshop/actions";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { connect, type WorkshopClient } from "@irudd/workshop/client";
import { openWindow, type TestWindow } from "../../../packages/workshop/test/support/window.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../../..");
const register = pathToFileURL(path.join(root, "packages/document/test/support/register.ts")).href;
const hostMain = path.join(root, "packages/workshop/src/host/main.ts");
const cliMain = path.join(root, "apps/cli/src/main.ts");
const mcpMain = path.join(root, "apps/mcp/src/main.ts");
const launcher = path.join(root, "apps/cli/bin/irudd.cmd");

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "irudd-clients-"));
const project = path.join(scratch, "project");
const stateDir = path.join(scratch, "state");
const env = { ...process.env, IRUDD_STATE_DIR: stateDir };
const stringEnv: Record<string, string> = Object.fromEntries(
  Object.entries(env).filter((entry): entry is [string, string] => typeof entry[1] === "string"),
);
const doc = "doc-gate01";

interface Ran {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
}

function cli(...args: string[]): Promise<Ran> {
  return new Promise((resolve) => {
    execFile(
      process.execPath,
      ["--import", register, cliMain, ...args, "--project", project],
      { env, windowsHide: true },
      (error, stdout, stderr) => {
        const code = error && typeof error.code === "number" ? error.code : error ? 1 : 0;
        resolve({ code, stdout, stderr });
      },
    );
  });
}

async function cliJson(
  ...args: string[]
): Promise<{ code: number; value: Record<string, unknown> }> {
  const ran = await cli(...args, "--json");
  let value: unknown;
  try {
    value = JSON.parse(ran.stdout);
  } catch {
    assert.fail(
      `irudd ${args.join(" ")} printed no JSON (exit ${ran.code}): ${ran.stdout}${ran.stderr}`,
    );
  }
  assert.ok(typeof value === "object" && value !== null && !Array.isArray(value));
  return { code: ran.code, value: { ...value } };
}

function startHost(
  create: boolean,
): Promise<{ child: ChildProcess; ready: Record<string, unknown> }> {
  const child = spawn(
    process.execPath,
    [
      "--import",
      register,
      hostMain,
      project,
      ...(create ? ["--create", "--label", "Clients gate"] : []),
      "--json",
      "--durability",
      "normal",
    ],
    { env, stdio: ["ignore", "pipe", "pipe"], windowsHide: true },
  );
  let stderr = "";
  child.stderr?.on("data", (chunk: Buffer) => (stderr += chunk.toString()));
  return new Promise((resolve, reject) => {
    let out = "";
    child.stdout?.on("data", (chunk: Buffer) => {
      out += chunk.toString();
      const line = out.split("\n")[0];
      if (out.includes("\n") && line) {
        const ready: unknown = JSON.parse(line);
        if (typeof ready === "object" && ready !== null) resolve({ child, ready: { ...ready } });
      }
    });
    child.once("exit", (code) => reject(new Error(`host exited ${String(code)}: ${stderr}`)));
  });
}

function killed(child: ChildProcess): Promise<void> {
  return new Promise((resolve) => {
    if (child.exitCode !== null) return resolve();
    child.once("exit", () => resolve());
    child.kill();
  });
}

interface ToolReply {
  readonly isError: boolean;
  readonly summary: string;
  readonly value: unknown;
}

async function tool(
  client: Client,
  name: string,
  args: Record<string, unknown> = {},
): Promise<ToolReply> {
  const result = await client.callTool({ name, arguments: args });
  const content: unknown[] = Array.isArray(result.content) ? result.content : [];
  const first: unknown = content[0];
  const text: unknown =
    typeof first === "object" && first !== null ? Reflect.get(first, "text") : undefined;
  assert.equal(typeof text, "string");
  const body = String(text);
  const split = body.indexOf("\n\n");
  let value: unknown = null;
  if (split >= 0) value = JSON.parse(body.slice(split + 2));
  return {
    isError: result.isError === true,
    summary: split >= 0 ? body.slice(0, split) : body,
    value,
  };
}

const field = (value: unknown, ...keys: Array<string | number>): unknown =>
  keys.reduce<unknown>(
    (v, k) => (typeof v === "object" && v !== null ? Reflect.get(v, k) : undefined),
    value,
  );

test(
  "CLI and an MCP SDK client share one host, across a host restart",
  { timeout: 120_000 },
  async () => {
    const started = Date.now();
    const timings: Record<string, number> = {};
    const mark = (name: string, since: number) => (timings[name] = Date.now() - since);

    let t = Date.now();
    let host = await startHost(true);
    mark("host start (create)", t);
    try {
      const pair = await cliJson("pair", "claude", "--name", "Claude");
      assert.equal(pair.code, 0);
      const credentialFile = String(pair.value["credentialFile"]);
      assert.ok(fs.existsSync(credentialFile));

      const created = await cliJson("new", doc, "--preset", "default");
      assert.equal(created.code, 0, JSON.stringify(created.value));
      assert.equal(field(created.value, "receipt", "revision"), 1);
      const showWindow = async () => {
        const person = await connect({ credential: { role: "human", project }, stateDir });
        return { person, window: await openWindow(person, doc) };
      };
      let person: WorkshopClient;
      let window: TestWindow;
      ({ person, window } = await showWindow());

      t = Date.now();
      const transport = new StdioClientTransport({
        command: process.execPath,
        args: ["--import", register, mcpMain, "--credential", credentialFile],
        env: stringEnv,
        stderr: "pipe",
      });
      const client = new Client({ name: "clients-gate", version: "1.0.0" });
      await client.connect(transport);
      mark("mcp initialize", t);
      assert.equal(client.getServerVersion()?.name, "irudd-workshop");
      const discovery = await client.listTools();
      const instructions = client.getInstructions() ?? "";
      const listBytes = Buffer.byteLength(JSON.stringify(discovery));
      const instructionBytes = Buffer.byteLength(instructions);
      const discoveryBudget = 29_000;
      assert.ok(
        listBytes <= discoveryBudget,
        `tools/list is ${listBytes} bytes. The 29 kB discovery ceiling leaves about 10% above the compact catalog to bound client startup cost.`,
      );
      process.stdout.write(
        `# tools/list ${listBytes} bytes, instructions ${instructionBytes} bytes\n`,
      );
      assert.ok(
        instructionBytes > 0 && instructionBytes < 2_000,
        `instructions are ${instructionBytes} bytes`,
      );
      assert.doesNotMatch(instructions, /credential/i);
      assert.match(instructions, /read_document/);
      assert.match(instructions, /session_read.*session_wait/);
      const listed = discovery.tools;
      const largest = listed
        .map((tool) => ({
          name: tool.name,
          bytes: Buffer.byteLength(JSON.stringify(tool)),
        }))
        .sort((a, b) => b.bytes - a.bytes)
        .slice(0, 3);
      process.stdout.write(`# largest tool schemas ${JSON.stringify(largest)}\n`);
      const tools = listed.map((x) => x.name).sort();
      assert.equal(
        listed.find((tool) => tool.name === actions.document.name)?.description,
        mcpDescription(actions.document),
      );
      assert.match(
        JSON.stringify(listed.find((tool) => tool.name === actions.edit.name)?.inputSchema),
        /part\.rename/,
      );
      const invalid = await tool(client, actions.document.name, { documentId: 123 });
      assert.ok(invalid.isError);
      assert.match(invalid.summary, /Invalid arguments/);
      for (const name of [
        "workshop_status",
        "read_document",
        "read_changes",
        "create_document",
        "edit_document",
        "document_history",
        "check_request",
        "session_read",
        "session_query",
        "session_act",
        "session_wait",
        "undo_revision",
        "pair_agent",
        "list_pairs",
        "unpair_agent",
      ])
        assert.ok(tools.includes(name), `missing tool ${name}`);
      assert.ok(!tools.includes("session_image"));

      t = Date.now();
      const status = await tool(client, "workshop_status");
      mark("first mcp call (connects to host)", t);
      assert.ok(!status.isError, status.summary);
      assert.equal(field(status.value, "you", "actor", "id"), "claude");
      assert.equal(field(status.value, "you", "role"), "agent");

      const first = await tool(client, "read_document", { documentId: doc });
      assert.equal(field(first.value, "revision"), 1);
      const part = String(field(first.value, "document", "parts", 1, "id"));
      assert.equal(typeof field(first.value, "document", "parts", 1, "kind"), "string");
      assert.equal(field(first.value, "document", "parts", 1, "sculpt"), undefined);
      const full = await tool(client, "read_document", { documentId: doc, detail: "full" });
      assert.ok(Array.isArray(field(full.value, "document", "parts", 1, "sculpt")));
      for (const detail of [undefined, "full"]) {
        const scoped = await tool(client, "read_document", {
          documentId: doc,
          partId: part,
          ...(detail === undefined ? {} : { detail }),
        });
        assert.ok(!scoped.isError, scoped.summary);
        assert.equal(field(scoped.value, "revision"), 1);
        assert.deepEqual(field(scoped.value, "part"), field(full.value, "document", "parts", 1));
        assert.equal(field(scoped.value, "document"), undefined);
      }
      const missing = await tool(client, "read_document", {
        documentId: doc,
        partId: "p-unavailable",
      });
      assert.ok(missing.isError);
      assert.match(missing.summary, /p-unavailable is unavailable/);
      const malformed = await tool(client, "edit_document", {
        documentId: doc,
        baseRevision: 1,
        ops: [{ op: "part.rename", part }],
        requestId: "gate-invalid-0001",
      });
      assert.ok(malformed.isError);
      assert.match(JSON.stringify(malformed.value), /"label"/);

      const manual = await cliJson("rename", doc, part, "Left foreleg", "--base", "1");
      assert.equal(manual.code, 0, JSON.stringify(manual.value));
      const delta = await tool(client, "read_changes", { documentId: doc, since: 1, by: "human" });
      assert.equal(field(delta.value, "deltas", "length"), 1);
      assert.equal(field(delta.value, "deltas", 0, "actor", "kind"), "human");

      const edit = {
        documentId: doc,
        baseRevision: 2,
        summary: "Longer tail for balance",
        ops: [{ op: "generation.steer", params: { tail: { length: 1.3 } } }],
        requestId: "gate-edit-0001",
      };
      const edited = await tool(client, "edit_document", edit);
      assert.ok(!edited.isError, edited.summary);
      assert.equal(field(edited.value, "kind"), "committed");
      assert.equal(field(edited.value, "receipt", "revision"), 3);
      const duplicate = await tool(client, "edit_document", edit);
      assert.equal(field(duplicate.value, "kind"), "replayed");

      const stale = await cliJson("rename", doc, part, "Stale", "--base", "1");
      assert.equal(stale.code, 4);
      assert.equal(field(stale.value, "diagnostics", 0, "code"), "stale-revision");

      t = Date.now();
      person.close();
      await killed(host.child);
      const down = await tool(client, "read_document", { documentId: doc });
      assert.ok(down.isError);
      assert.match(down.summary, /HostUnavailable|ConnectionLost/);
      const downCli = await cli("status");
      assert.equal(downCli.code, 3);
      assert.match(downCli.stderr, /has stopped|not answering/);
      host = await startHost(false);
      mark("kill and restart host", t);
      assert.notEqual(host.ready["instance"], undefined);

      ({ person, window } = await showWindow());

      const replayAfterRestart = await tool(client, "edit_document", edit);
      assert.ok(!replayAfterRestart.isError, replayAfterRestart.summary);
      assert.equal(
        field(replayAfterRestart.value, "kind"),
        "replayed",
        "a duplicate across a restart replays",
      );
      const receipt = await tool(client, "check_request", {
        documentId: doc,
        requestId: "gate-edit-0001",
      });
      assert.equal(field(receipt.value, "command"), "edit");
      const head = await tool(client, "read_document", { documentId: doc });
      assert.equal(field(head.value, "revision"), 3);
      assert.equal(field(head.value, "document", "parts", 1, "label"), "Left foreleg");
      assert.equal(field(head.value, "document", "generation", "params", "tail", "length"), 1.3);

      await window.handsOff(true);
      const refused = await tool(client, "edit_document", {
        documentId: doc,
        baseRevision: 3,
        ops: [{ op: "part.rename", part, label: "Hands off rename" }],
        requestId: "gate-hands-off-0001",
      });
      assert.ok(refused.isError);
      assert.match(refused.summary, /^HandsOff: The person turned on Hands off\./);
      await window.handsOff(false);
      await window.show(null);
      const hidden = await tool(client, "read_document", { documentId: doc });
      assert.ok(hidden.isError);
      assert.match(hidden.summary, /^NotVisible:/);
      await window.show(doc);

      const undone = await cliJson("undo", doc, "3", "--base", "3");
      assert.equal(undone.code, 0, JSON.stringify(undone.value));
      assert.equal(field(undone.value, "receipt", "revision"), 4);
      const human = await cliJson("receipt", doc, String(field(undone.value, "requestId")));
      assert.equal(human.code, 0);
      assert.equal(human.value["command"], "undo");

      const steered = await cliJson("steer", doc, "--base", "4", "--set", "tail.length=1.6");
      assert.equal(steered.code, 0, JSON.stringify(steered.value));
      assert.equal(field(steered.value, "receipt", "revision"), 5);
      const headAfterSteer = await tool(client, actions.document.name, { documentId: doc });
      assert.equal(field(headAfterSteer.value, "document", "parts", 1, "label"), "Left foreleg");
      assert.equal(
        field(headAfterSteer.value, "document", "generation", "params", "tail", "length"),
        1.6,
      );

      if (process.platform === "win32") {
        t = Date.now();
        const viaLauncher = await new Promise<Ran>((resolve) => {
          execFile(
            "cmd.exe",
            ["/d", "/s", "/c", `""${launcher}" status --project "${project}" --json"`],
            { env, windowsHide: true, windowsVerbatimArguments: true },
            (error, stdout, stderr) =>
              resolve({
                code: error && typeof error.code === "number" ? error.code : 0,
                stdout,
                stderr,
              }),
          );
        });
        mark("irudd.cmd status", t);
        assert.equal(viaLauncher.code, 0, viaLauncher.stderr);
        assert.equal(field(JSON.parse(viaLauncher.stdout), "you", "kind"), "human");
      }

      const created2 = await tool(client, "create_document", {
        documentId: "doc-gate02",
        starter: "frame-creature",
        requestId: "gate-create-0001",
      });
      assert.ok(!created2.isError, created2.summary);
      assert.match(created2.summary, /doc-gate02 is open in the workshop window/);
      assert.deepEqual(window.opened, ["doc-gate02"]);
      assert.equal(field(window.view(), "stamp", "documentId"), "doc-gate02");

      person.close();
      await client.close();
    } finally {
      await killed(host.child);
      timings["total"] = Date.now() - started;
      process.stdout.write(`# clients gate timings (ms): ${JSON.stringify(timings)}\n`);
      fs.rmSync(scratch, { recursive: true, force: true });
    }
  },
);
