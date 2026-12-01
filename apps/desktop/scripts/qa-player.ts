import { spawn } from "node:child_process";
import { builtinModules } from "node:module";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { build } from "../../../tools/build/warnings.js";
import { repository } from "../../../tools/build/bundle-report.js";
import { appDir, appEnvironment, electronExecutable } from "./electron.js";

import { checkExportPlayer } from "./export-player-check.js";

const { values } = parseArgs({
  args: process.argv.slice(2).filter((argument) => argument !== "--"),
  options: { packaged: { type: "string" }, screenshots: { type: "string" } },
});
const source = join(appDir, "qa", "player");
const out = mkdtempSync(join(tmpdir(), "irudd-player-qa-"));
const builtins = new Set(builtinModules.flatMap((name) => [name, `node:${name}`]));

try {
  await build({
    configFile: false,
    root: source,
    base: "./",
    logLevel: "warn",
    build: {
      outDir: join(out, "page"),
      emptyOutDir: true,
      target: "es2024",
      modulePreload: false,
      chunkSizeWarningLimit: 4096,
    },
  });

  await build({
    configFile: false,
    root: appDir,
    logLevel: "warn",
    ssr: { noExternal: true, external: ["electron"] },
    build: {
      ssr: join(source, "host.ts"),
      outDir: join(out, "host"),
      emptyOutDir: true,
      target: "node26",
      rolldownOptions: {
        external: (id) => id === "electron" || builtins.has(id),
        output: { format: "esm", entryFileNames: "host.mjs", codeSplitting: false },
      },
    },
  });

  const child = spawn(electronExecutable(), [join(out, "host", "host.mjs")], {
    stdio: ["ignore", "inherit", "inherit"],
    env: appEnvironment({
      IRUDD_QA_PAGE: join(out, "page"),
      IRUDD_QA_EXAMPLES: join(repository, "examples"),
    }),
  });
  const code = await new Promise<number>((resolve, reject) => {
    child.once("exit", (code) => resolve(code ?? 1));
    child.once("error", reject);
  });
  console.log(code === 0 ? "player check passed" : "player check FAILED");
  if (code === 0 && values.packaged)
    await checkExportPlayer(resolve(values.packaged), values.screenshots);
  process.exitCode = code;
} finally {
  rmSync(out, { recursive: true, force: true });
}
