import { builtinModules } from "node:module";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { build } from "../../../tools/build/warnings.js";
import { bundleReport, repository } from "../../../tools/build/bundle-report.js";
import { appDir as root } from "./electron.js";

export async function buildRenderer(dist: string, development = false): Promise<void> {
  await build({
    configFile: false,
    root: join(root, "src", "renderer"),
    base: "./",
    logLevel: "warn",
    build: {
      outDir: join(dist, "renderer"),
      emptyOutDir: true,
      target: "es2024",
      assetsInlineLimit: (filePath) => (filePath.endsWith(".woff2") ? false : undefined),
      modulePreload: false,
      chunkSizeWarningLimit: 4096,
      rolldownOptions: {
        input: {
          ...(development ? {} : { index: join(root, "src", "renderer", "index.html") }),
          review: join(root, "src", "renderer", "review", "review.html"),
        },
      },
    },
    plugins: [bundleReport("renderer", join(dist, "renderer"))],
  });
}

const builtins = new Set(builtinModules.flatMap((name) => [name, `node:${name}`]));
const nodeExternal = (id: string): boolean =>
  builtins.has(id) || builtins.has(id.replace(/\/.*$/, ""));

async function bundleNode(name: string, entry: string, outDir: string): Promise<void> {
  await build({
    configFile: false,
    root: repository,
    logLevel: "warn",
    ssr: { noExternal: true },
    build: {
      ssr: entry,
      outDir,
      emptyOutDir: false,
      target: "node26",
      rolldownOptions: {
        external: nodeExternal,
        output: { format: "esm", entryFileNames: `${name}.mjs`, codeSplitting: false },
      },
    },
    plugins: [bundleReport(name, outDir)],
  });
}

export async function buildClients(dist: string): Promise<void> {
  const clients = join(dist, "clients");
  rmSync(clients, { recursive: true, force: true });
  await bundleNode("irudd", join(repository, "apps/cli/src/main.ts"), clients);
  await bundleNode("irudd-mcp", join(repository, "apps/mcp/src/main.ts"), clients);
  await bundleNode("irudd-host", join(root, "src/main/headless.ts"), clients);
  rmSync(join(dist, "update"), { recursive: true, force: true });
  await bundleNode("activate", join(root, "src/main/update/activate.ts"), join(dist, "update"));
}
