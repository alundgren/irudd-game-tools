import { app } from "electron";
import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import type {
  AgentRegistration,
  AgentRegistrationAction,
  AgentRegistrationStatus,
} from "../shared/api.js";
import { readInstallation } from "./update/installation.js";

function installedLauncher(dist: string): string | undefined {
  if (process.platform === "win32") {
    const root =
      (app.isPackaged ? readInstallation(path.dirname(dist))?.root : undefined) ??
      process.env["IRUDD_INSTALL_ROOT"] ??
      path.join(
        process.env["LOCALAPPDATA"] ?? path.join(app.getPath("home"), "AppData", "Local"),
        "irudd-game-tools",
      );
    const launcher = path.join(root, "bin", "irudd.exe");
    if (path.isAbsolute(launcher) && fs.existsSync(launcher)) return launcher;
  }
  if (process.platform === "darwin") {
    const application = path.join(app.getPath("home"), "Applications", "Irudd Workshop.app");
    const launcher = path.join(application, "Contents", "Resources", "irudd");
    if (
      fs.lstatSync(application, { throwIfNoEntry: false })?.isSymbolicLink() &&
      fs.existsSync(launcher)
    )
      return launcher;
  }
  return undefined;
}

function isRegistration(value: unknown): value is AgentRegistration {
  return (
    typeof value === "object" &&
    value !== null &&
    "client" in value &&
    typeof value.client === "string" &&
    "status" in value &&
    typeof value.status === "string" &&
    ["set-up", "not-set-up", "not-installed", "other", "error"].includes(value.status) &&
    (!("message" in value) || typeof value.message === "string") &&
    (!("matchesLauncher" in value) || typeof value.matchesLauncher === "boolean")
  );
}

let queue = Promise.resolve();

export function agentRegistration(
  dist: string,
  action: AgentRegistrationAction,
  mockLauncher?: string,
) {
  const result = queue.then(() => runRegistration(dist, action, mockLauncher));
  queue = result.then(
    () => {},
    () => {},
  );
  return result;
}

async function runRegistration(
  dist: string,
  action: AgentRegistrationAction,
  mockLauncher?: string,
): Promise<AgentRegistrationStatus> {
  const repository = path.resolve(dist, "../../..");
  const windows = process.platform === "win32";
  const home = app.getPath("home");
  const installed = mockLauncher ?? installedLauncher(dist);
  const checkout = !app.isPackaged
    ? path.join(repository, "apps", "cli", "bin", windows ? "irudd.cmd" : "irudd")
    : undefined;
  const target = action === "restore" ? installed : (checkout ?? installed);
  const launcher =
    target && fs.existsSync(target)
      ? { path: target, kind: target === checkout ? ("checkout" as const) : ("installed" as const) }
      : undefined;
  const options = { ...(launcher ? { launcher } : {}), ...(installed ? { installed } : {}) };
  if ((action === "connect" || action === "restore") && !launcher)
    return {
      ...options,
      clients: [],
      message: "Install Irudd Workshop to register a launcher that stays available after updates.",
    };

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
  delete env["IRUDD_AGENT_COMMAND"];
  if (!windows)
    env["PATH"] = [
      env["PATH"],
      path.join(home, ".local", "bin"),
      "/opt/homebrew/bin",
      "/usr/local/bin",
    ]
      .filter(Boolean)
      .join(path.delimiter);
  const args = [
    "--no-warnings=ExperimentalWarning",
    ...cli,
    "agents",
    action === "restore" ? "connect" : action,
    "--json",
    ...(launcher ? ["--command", launcher.path] : []),
  ];
  try {
    const stdout = await promisify(execFile)(process.execPath, args, {
      env,
      windowsHide: true,
    }).then(
      (result) => result.stdout,
      (error: unknown) => {
        if (
          error instanceof Error &&
          "stdout" in error &&
          typeof error.stdout === "string" &&
          error.stdout.trim()
        )
          return error.stdout;
        throw error;
      },
    );
    const decoded: unknown = JSON.parse(stdout);
    if (!Array.isArray(decoded) || !decoded.every(isRegistration))
      throw new Error("The launcher returned an unexpected registration status.");
    return { ...options, clients: decoded };
  } catch (error) {
    return {
      ...options,
      clients: [],
      message: error instanceof Error ? error.message : String(error),
    };
  }
}
