import { app } from "electron";
import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { readInstallation } from "./update/installation.js";

let connectingAgents: Promise<string> | undefined;

export function connectAgents(dist: string): Promise<string> {
  const repository = path.resolve(dist, "../../..");
  const windows = process.platform === "win32";
  const configured = process.env["IRUDD_AGENT_COMMAND"];
  const home = app.getPath("home");
  const localCommand = path.join(home, ".local", "bin", "irudd");
  const bundledCommand = path.join(path.dirname(process.execPath), "irudd");
  const stableMacLauncher = () => {
    try {
      return fs.realpathSync(localCommand) === fs.realpathSync(bundledCommand)
        ? localCommand
        : bundledCommand;
    } catch {
      return bundledCommand;
    }
  };
  const installedWindowsLauncher = () => {
    const installation = readInstallation(path.dirname(dist));
    return installation ? path.join(installation.root, "bin", "irudd.exe") : undefined;
  };
  const launcher = app.isPackaged
    ? (configured ?? (windows ? installedWindowsLauncher() : stableMacLauncher()))
    : path.join(repository, "apps", "cli", "bin", windows ? "irudd.cmd" : "irudd");
  if (!launcher || !fs.existsSync(launcher))
    return Promise.resolve("Open Irudd Workshop from its installed shortcut to connect agents.");
  const cli = app.isPackaged
    ? [path.join(dist, "clients", "irudd.mjs")]
    : [
        "--import",
        pathToFileURL(
          path.join(repository, "packages", "document", "test", "support", "register.ts"),
        ).href,
        path.join(repository, "apps", "cli", "src", "main.ts"),
      ];
  const env: NodeJS.ProcessEnv = { ...process.env, ELECTRON_RUN_AS_NODE: "1" };
  if (!windows) {
    const search = [
      env["PATH"],
      path.join(home, ".local", "bin"),
      "/opt/homebrew/bin",
      "/usr/local/bin",
    ];
    env["PATH"] = search.filter(Boolean).join(path.delimiter);
  }
  connectingAgents ??= promisify(execFile)(
    process.execPath,
    ["--no-warnings=ExperimentalWarning", ...cli, "agents", "connect", "--command", launcher],
    { env, windowsHide: true },
  )
    .then(
      ({ stdout }) => stdout.trim(),
      (error: unknown) =>
        error instanceof Error && "stderr" in error
          ? [Reflect.get(error, "stdout"), error.stderr]
              .filter((value): value is string => typeof value === "string")
              .join("")
              .trim() || error.message
          : String(error),
    )
    .finally(() => {
      connectingAgents = undefined;
    });
  return connectingAgents;
}
