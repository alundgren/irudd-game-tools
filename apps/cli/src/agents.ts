import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { parseArgs } from "node:util";

const serverName = "irudd";

interface AgentClient {
  readonly label: string;
  readonly executable: string;
  readonly add: (command: ReadonlyArray<string>) => ReadonlyArray<string>;
  readonly remove: ReadonlyArray<string>;
  readonly get: ReadonlyArray<string>;
}

const clients: ReadonlyArray<AgentClient> = [
  {
    label: "Claude Code",
    executable: "claude",
    add: (command) => ["mcp", "add", "--scope", "user", serverName, "--", ...command],
    remove: ["mcp", "remove", "--scope", "user", serverName],
    get: ["mcp", "get", serverName],
  },
  {
    label: "Codex",
    executable: "codex",
    add: (command) => ["mcp", "add", serverName, "--", ...command],
    remove: ["mcp", "remove", serverName],
    get: ["mcp", "get", serverName],
  },
];

export const agentsUsage = `Usage: irudd agents <connect|disconnect|status> [--command <file>] [--json]

Register the workshop MCP server with the agents on this machine, so every
Claude Code and Codex session can use the running Irudd Workshop without
pairing. The installer runs "irudd agents connect"; run it again after
installing one of those agents.

  connect      Add the server "${serverName}" to the user configuration of each
               installed agent, replacing an older "${serverName}" entry.
  disconnect   Remove the "${serverName}" entry this command added.
  status       Show which agents have it.

Options:
  --command <file>   The irudd launcher to register (default: the launcher
                     running this command).
  --json             Report a structured registration result.
  -h, --help         Show this help.
`;

function findExecutable(name: string): string | undefined {
  const extensions =
    process.platform === "win32"
      ? (process.env["PATHEXT"] ?? ".EXE;.CMD;.BAT").split(";").filter(Boolean)
      : [""];
  for (const dir of (process.env["PATH"] ?? "").split(path.delimiter)) {
    if (!dir) continue;
    for (const extension of extensions) {
      const candidate = path.join(dir, name + extension.toLowerCase());
      try {
        if (fs.statSync(candidate).isFile()) return candidate;
      } catch {}
    }
  }
  return undefined;
}

const quote = (value: string) =>
  /[\s"&|<>^()]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;

function run(executable: string, args: ReadonlyArray<string>): { code: number; output: string } {
  const result = /\.(cmd|bat)$/i.test(executable)
    ? spawnSync(
        process.env["ComSpec"] ?? "cmd.exe",
        ["/d", "/s", "/c", `"${[executable, ...args].map(quote).join(" ")}"`],
        { encoding: "utf8", windowsVerbatimArguments: true, windowsHide: true, timeout: 60_000 },
      )
    : spawnSync(executable, [...args], { encoding: "utf8", windowsHide: true, timeout: 60_000 });
  return {
    code: result.status ?? 1,
    output: `${result.stdout ?? ""}${result.stderr ?? ""}${result.error ? String(result.error) : ""}`,
  };
}

function serverCommand(launcher: string): ReadonlyArray<string> {
  return /\.(cmd|bat)$/i.test(launcher) ? ["cmd", "/c", launcher, "mcp"] : [launcher, "mcp"];
}

const normalized = (text: string) => text.replace(/\\/g, "/").toLowerCase();

type Registration = "set-up" | "not-set-up" | "not-installed" | "other" | "error";
type RegistrationResult = {
  client: string;
  status: Registration;
  message?: string;
  matchesLauncher?: boolean;
};

function workshopCommand(output: string) {
  const command = /^[ \t]*(?:command|args):[ \t]*(.*)$/gim;
  const invocation = [...output.matchAll(command)].map((match) => match[1]).join(" ");
  return /(?:^|[/\\])irudd(?:\.exe|\.cmd)?["']?[ \t]+mcp(?:\s|$)/i.test(invocation);
}

export function runAgents(
  argv: ReadonlyArray<string>,
  out: (text: string) => void,
  err: (text: string) => void,
): number {
  let parsed;
  try {
    parsed = parseArgs({
      args: [...argv],
      allowPositionals: true,
      options: {
        command: { type: "string" },
        json: { type: "boolean" },
        help: { type: "boolean", short: "h" },
      },
    });
  } catch (error) {
    err(
      `irudd agents: ${error instanceof Error ? error.message : String(error)}\n\n${agentsUsage}`,
    );
    return 2;
  }
  const action = parsed.positionals[0];
  if (parsed.values.help || action === undefined) {
    out(agentsUsage);
    return parsed.values.help ? 0 : 2;
  }
  if (!["connect", "disconnect", "status"].includes(action)) {
    err(`irudd agents: unknown action ${action}.\n\n${agentsUsage}`);
    return 2;
  }
  const launcherOption = parsed.values.command ?? process.env["IRUDD_AGENT_COMMAND"];
  if (action === "connect" && !launcherOption) {
    err("irudd agents: run this through the irudd launcher, or give --command <file>.");
    return 2;
  }
  const launcher = launcherOption ? path.resolve(launcherOption) : undefined;
  const results: RegistrationResult[] = [];
  for (const client of clients) {
    const report = (status: Registration, message?: string, matchesLauncher?: boolean) =>
      results.push({
        client: client.label,
        status,
        ...(message ? { message } : {}),
        ...(matchesLauncher === undefined ? {} : { matchesLauncher }),
      });
    const executable = findExecutable(client.executable);
    if (!executable) {
      report("not-installed");
      continue;
    }
    const current = run(executable, client.get);
    const registered = current.code === 0;
    const targetMatches =
      registered &&
      launcher !== undefined &&
      normalized(current.output).includes(normalized(launcher));
    const workshop = registered && (targetMatches || workshopCommand(current.output));
    if (registered && !workshop) {
      report("other", 'Another server uses the name "irudd".');
      continue;
    }
    if (
      !registered &&
      current.output.trim() &&
      !/(?:not found|no (?:such |mcp )?server|not (?:configured|registered)|does not exist)/i.test(
        current.output,
      )
    ) {
      report("error", current.output.trim());
      continue;
    }
    if (action === "status") {
      report(workshop ? "set-up" : "not-set-up", undefined, workshop ? targetMatches : undefined);
      continue;
    }
    if (action === "disconnect" || (workshop && !targetMatches)) {
      if (!workshop) {
        report("not-set-up");
        continue;
      }
      const removed = run(executable, client.remove);
      if (removed.code !== 0) {
        report("error", `Could not remove the registration. ${removed.output.trim()}`);
        continue;
      }
      if (action === "disconnect") {
        report("not-set-up");
        continue;
      }
    }
    if (targetMatches) report("set-up", undefined, true);
    else {
      const added = run(executable, client.add(serverCommand(launcher ?? "irudd")));
      if (added.code === 0) report("set-up", undefined, true);
      else report("error", `Could not add the registration. ${added.output.trim()}`);
    }
  }
  if (parsed.values.json) out(JSON.stringify(results));
  else {
    for (const { client, status, message } of results) {
      const line = `${client}: ${message ?? status.replaceAll("-", " ")}.`;
      if (status === "error") err(line);
      else out(line);
    }
  }
  return results.some(
    ({ status }) => status === "error" || (action === "connect" && status === "other"),
  )
    ? 1
    : 0;
}
