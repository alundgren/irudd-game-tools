import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const appDir = fileURLToPath(new URL("../", import.meta.url));
export const devDist = join(appDir, "dist-dev");

export function electronExecutable(): string {
  const pkg = join(appDir, "node_modules", "electron");
  const marker = join(pkg, "path.txt");
  if (!existsSync(marker))
    throw new Error("Install Electron with vp -C apps/desktop exec install-electron.");
  const name = readFileSync(marker, "utf8").trim();
  return join(pkg, "dist", name);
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
