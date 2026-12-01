import { builtinModules } from "node:module";
import { join } from "node:path";
import { build } from "../../../tools/build/warnings.js";
import { bundleReport } from "../../../tools/build/bundle-report.js";
import { appDir as root } from "./electron.js";

const builtins = new Set(
  builtinModules.flatMap((name) => [name, `node:${name}`, name.replace(/^node:/, "")]),
);
const nodeExternal = (id: string): boolean =>
  id === "electron" || builtins.has(id) || builtins.has(id.replace(/\/.*$/, ""));

export async function buildElectron(dist: string): Promise<void> {
  await build({
    configFile: false,
    root,
    logLevel: "warn",
    ssr: { noExternal: true, external: ["electron"] },
    build: {
      ssr: join(root, "src", "preload", "preload.ts"),
      outDir: join(dist, "preload"),
      emptyOutDir: true,
      target: "node26",
      rolldownOptions: {
        external: ["electron"],
        output: { format: "cjs", entryFileNames: "preload.cjs", codeSplitting: false },
      },
    },
    plugins: [bundleReport("preload", join(dist, "preload"))],
  });

  await build({
    configFile: false,
    root,
    logLevel: "warn",
    ssr: { noExternal: true, external: ["electron"] },
    build: {
      ssr: join(root, "src", "main", "main.ts"),
      outDir: join(dist, "main"),
      emptyOutDir: true,
      target: "node26",
      rolldownOptions: {
        external: nodeExternal,
        output: { format: "esm", entryFileNames: "main.js", codeSplitting: false },
      },
    },
    plugins: [bundleReport("main", join(dist, "main"))],
  });
}
