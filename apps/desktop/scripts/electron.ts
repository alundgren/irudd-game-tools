import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const appDir = fileURLToPath(new URL("../", import.meta.url));
export const devDist = join(appDir, "dist-dev");
const pkg = join(appDir, "node_modules", "electron");

function installedElectron(): string | undefined {
  const marker = join(pkg, "path.txt");
  if (!existsSync(marker)) return;
  const name = readFileSync(marker, "utf8").trim();
  const executable = join(pkg, "dist", name);
  return name && existsSync(executable) ? executable : undefined;
}

export function electronExecutable(): string {
  const executable = installedElectron();
  if (!executable)
    throw new Error("Run vp dev or vp run start from the repository root to install Electron.");
  return executable;
}

export function ensureElectron(): string {
  const installed = installedElectron();
  if (installed) return installed;
  execFileSync(process.execPath, [join(pkg, "install.js")], {
    env: appEnvironment(),
    stdio: "inherit",
    windowsHide: true,
  });
  return electronExecutable();
}

export function appEnvironment(
  extra: Readonly<Record<string, string>> = {},
): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries({ ...process.env, ...extra }))
    if (
      value !== undefined &&
      key !== "ELECTRON_RUN_AS_NODE" &&
      key !== "ELECTRON_NO_ATTACH_CONSOLE"
    )
      env[key] = value;
  return env;
}
