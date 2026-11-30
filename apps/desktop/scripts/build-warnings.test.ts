import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { build } from "../../../tools/build/warnings.js";

test("only ui-sdk client directives are ignored by real bundles", async () => {
  const root = mkdtempSync(join(tmpdir(), "irudd-build-warnings-"));
  try {
    for (const [module, directive, allowed] of [
      ["node_modules/@ui-sdk/control/index.js", "use client", true],
      ["node_modules/@ui-sdk/control/index.js", "use server", false],
      ["node_modules/other/index.js", "use client", false],
      ["source.js", "use client", false],
    ] as const) {
      const entry = join(root, module);
      mkdirSync(dirname(entry), { recursive: true });
      writeFileSync(entry, `"${directive}"; export const value = 1;`);
      const run = () =>
        build({
          configFile: false,
          root,
          logLevel: "silent",
          build: {
            emptyOutDir: true,
            lib: { entry, formats: ["es"] },
            outDir: join(root, "out"),
          },
        });
      if (allowed) await run();
      else await assert.rejects(run, new RegExp(`module level directive "${directive}"`));
    }
    const entry = join(root, "entry.js");
    writeFileSync(entry, "export const value = 1;");
    await assert.rejects(
      () =>
        build({
          configFile: false,
          root,
          logLevel: "silent",
          plugins: [
            {
              name: "injected-warning",
              buildStart() {
                this.warn("injected bundler warning");
              },
            },
          ],
          build: {
            emptyOutDir: true,
            lib: { entry, formats: ["es"] },
            outDir: join(root, "out"),
          },
        }),
      /injected bundler warning/,
    );
    await assert.rejects(
      () =>
        build({
          configFile: false,
          root,
          logLevel: "silent",
          plugins: [
            {
              name: "injected-vite-warning",
              configResolved(config) {
                config.logger.warn("injected Vite warning");
              },
            },
          ],
          build: {
            emptyOutDir: true,
            lib: { entry, formats: ["es"] },
            outDir: join(root, "out"),
          },
        }),
      /injected Vite warning/,
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
