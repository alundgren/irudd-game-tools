import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildClients, buildRenderer } from "./build-bundles.js";
import { buildElectron } from "./electron-build.js";
import { repository } from "../../../tools/build/bundle-report.js";

const out = mkdtempSync(join(tmpdir(), "irudd-check-build-"));
const started = performance.now();
try {
  await buildRenderer(out);
  await buildElectron(out);
  await buildClients(out);
  execFileSync(
    process.execPath,
    ["--import", "./packages/document/test/support/register.ts", "apps/player/scripts/build.ts"],
    { cwd: repository, stdio: "inherit" },
  );
  console.log(`Warning-free bundles checked in ${Math.round(performance.now() - started)} ms.`);
} finally {
  rmSync(out, { recursive: true, force: true });
}
