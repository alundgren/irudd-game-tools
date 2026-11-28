import fs from "node:fs";
import path from "node:path";
import {
  cliHelpRow,
  exposedActions,
  workshopInstructions,
  wrapCliText,
} from "@irudd/workshop/actions";
import { parseArgs } from "node:util";
import { WorkshopError } from "@irudd/workshop/client";
import { AgentCredential, readJsonFile } from "@irudd/workshop/endpoint";
import { exit, UsageError, type Context, type Verb } from "./commands.js";
import { buildId } from "./build.js";
import { runAgents } from "./agents.js";
import { validateCliBindings, verbs } from "./verbs.js";

const global = {
  project: {
    type: "string",
    value: "dir",
    help: "Project directory (default: $IRUDD_PROJECT, or the current directory if it holds a project).",
  },
  credential: {
    type: "string",
    value: "file",
    help: "Act as the paired agent of this credential file (from irudd pair) instead of as yourself.",
  },
  json: { type: "boolean", help: "Print the host's reply as JSON." },
  help: { type: "boolean", short: "h", help: "Show help." },
} as const;

const unavailableTags = new Set([
  "HostUnavailable",
  "CredentialMissing",
  "CredentialRejected",
  "HostImpostor",
  "ConnectionLost",
]);

interface OptionHelp {
  readonly help: string;
  readonly value?: string;
  readonly short?: string;
}

function optionLines(options: Readonly<Record<string, OptionHelp>>): string[] {
  return Object.entries(options).flatMap(([name, spec]) => {
    const value = spec.value ? ` <${spec.value}>` : "";
    const short = spec.short ? `-${spec.short}, ` : "";
    return cliHelpRow(`${short}--${name}${value}`, spec.help);
  });
}

function mainHelp(): string {
  const commandRows = (audience: "agent" | undefined) =>
    verbs
      .filter((verb) => verb.action?.cliAudience === audience)
      .flatMap((verb) => cliHelpRow(`${verb.name} ${verb.args}`.trimEnd(), verb.summary));
  return [
    "Usage: irudd <command> [options]",
    "",
    "Work on a character workshop project through the host that owns it.",
    "",
    "You",
    ...cliHelpRow("host <dir> [--create]", "Serve a project headlessly"),
    ...cliHelpRow("mcp", "Run the workshop MCP server on stdio"),
    ...cliHelpRow("agents connect", "Register the server with Claude Code and Codex"),
    ...cliHelpRow("version [--json]", "Show the CLI build"),
    ...cliHelpRow("guide", "Show workshop agent instructions"),
    ...commandRows(undefined),
    "",
    "Paired agents (--credential)",
    ...commandRows("agent"),
    "",
    "Options for every command:",
    ...optionLines(global),
    "",
    "Writes take --base (the revision you prepared the change against, or head) and",
    "--request-id (reuse it to retry safely). Exit codes: 0 ok, 2 usage, 3 host or",
    "credential unavailable, 4 rejected (nothing written), 5 host error.",
    "",
    "Start with: irudd host <dir> --create, then irudd status --project <dir>.",
  ].join("\n");
}

function verbHelp(verb: Verb, subcommand?: string): string {
  const selected =
    verb.subcommands?.find((action) => action.name === `${verb.name} ${subcommand}`) ?? verb;
  const description =
    selected.action?.cliDescription ?? selected.action?.description ?? selected.summary;
  const options =
    selected === verb && verb.subcommands?.every((action) => action.options !== undefined)
      ? {}
      : (selected.options ?? verb.options);
  return [
    ...wrapCliText(
      `Usage: irudd ${`${selected.name} ${selected.args}`.trimEnd()}${Object.keys(options).length > 0 ? " [options]" : ""}`,
    ),
    "",
    ...wrapCliText(description.endsWith(".") ? description : `${description}.`),
    ...(verb.details ? ["", ...wrapCliText(verb.details)] : []),
    ...(selected === verb && verb.subcommands
      ? [
          "",
          ...verb.subcommands.flatMap(({ name, args, summary }) =>
            cliHelpRow(`${name} ${args}`.trimEnd(), summary),
          ),
        ]
      : []),
    ...(Object.keys(options).length > 0 ? ["", "Options:", ...optionLines(options)] : []),
    "",
    "Global options:",
    ...optionLines(global),
  ].join("\n");
}

function resolveProject(option: string | undefined, credential: string | undefined): string {
  if (credential !== undefined) {
    const read = readJsonFile(credential, AgentCredential);
    if (read === undefined) throw new UsageError(`No agent credential at ${credential}.`);
    if (!read.ok) throw new UsageError(`${credential} is not an irudd agent credential.`);
    if (
      option !== undefined &&
      path.resolve(option).toLowerCase() !== path.resolve(read.value.project).toLowerCase()
    )
      throw new UsageError(`The credential is for ${read.value.project}, not ${option}.`);
    return read.value.project;
  }
  const named = option ?? process.env["IRUDD_PROJECT"];
  if (named) return path.resolve(named);
  if (fs.existsSync(path.join(process.cwd(), "workshop.sqlite"))) return process.cwd();
  throw new UsageError("Name the project with --project <dir>, or set IRUDD_PROJECT.");
}

async function run(
  argv: ReadonlyArray<string>,
  out: (text: string) => void,
  err: (text: string) => void,
): Promise<number> {
  const [name, ...rest] = argv;
  if (name === undefined || name === "help" || name === "--help" || name === "-h") {
    const topic = name === "help" ? verbs.find((v) => v.name === rest[0]) : undefined;
    out(topic ? verbHelp(topic, rest[1]) : mainHelp());
    return exit.ok;
  }
  if (name === "guide") {
    out(workshopInstructions(exposedActions("cli"), "cli"));
    return exit.ok;
  }
  if (name === "version") {
    const build = buildId();
    out(
      rest.includes("--json")
        ? JSON.stringify({
            build,
            node: process.versions.node,
            electron: process.versions["electron"] ?? null,
          })
        : `irudd ${build}`,
    );
    return exit.ok;
  }
  if (name === "agents") return runAgents(rest, out, err);
  if (name === "host" || name === "mcp") {
    err(
      `irudd ${name} runs in its own process. Use the launcher (apps/cli/bin/irudd.cmd on Windows, apps/cli/bin/irudd elsewhere), which starts ${name === "host" ? "packages/workshop/src/host/main.ts" : "apps/mcp/src/main.ts"}.`,
    );
    return exit.usage;
  }
  const verb = verbs.find((v) => v.name === name);
  if (!verb) {
    err(`irudd: unknown command ${name}. Run "irudd help" for the list.`);
    return exit.usage;
  }
  let parsed;
  try {
    parsed = parseArgs({
      args: [...rest],
      allowPositionals: true,
      strict: true,
      options: { ...global, ...verb.options },
    });
  } catch (error) {
    err(
      `irudd ${verb.name}: ${error instanceof Error ? error.message : String(error)}\nRun "irudd ${verb.name} --help".`,
    );
    return exit.usage;
  }
  const values: Record<string, string | boolean | ReadonlyArray<string> | undefined> = {
    ...parsed.values,
  };
  if (values["help"] === true) {
    out(verbHelp(verb, parsed.positionals[0]));
    return exit.ok;
  }
  const json = values["json"] === true;
  try {
    const projectOption = values["project"];
    const credentialOption = values["credential"];
    const credential =
      typeof credentialOption === "string" ? path.resolve(credentialOption) : undefined;
    const context: Context = {
      project: resolveProject(
        typeof projectOption === "string" ? projectOption : undefined,
        credential,
      ),
      credential,
      json,
      positionals: parsed.positionals,
      options: values,
      out,
      stateDir: process.env["IRUDD_STATE_DIR"],
    };
    return await verb.run(context);
  } catch (error) {
    if (error instanceof UsageError) {
      err(`irudd ${verb.name}: ${error.message}\nRun "irudd ${verb.name} --help".`);
      return exit.usage;
    }
    if (error instanceof WorkshopError) {
      if (json) out(JSON.stringify({ error: error.detail }, null, 2));
      err(`irudd ${verb.name}: ${error.message}`);
      return unavailableTags.has(error._tag) ? exit.unavailable : exit.error;
    }
    err(
      `irudd ${verb.name}: unexpected failure: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`,
    );
    return exit.failed;
  }
}

validateCliBindings(verbs);
const code = await run(
  process.argv.slice(2),
  (text) => process.stdout.write(text + "\n"),
  (text) => process.stderr.write(text + "\n"),
);
process.exitCode = code;
