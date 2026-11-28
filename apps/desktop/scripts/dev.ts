import { execFile, spawn, type ChildProcess } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import react from "@vitejs/plugin-react";
import { type Plugin, type ViteDevServer, type ViteUserConfig } from "vite-plus";
import { buildElectron } from "./electron-build.js";
import { appDir, appEnvironment, devDist, ensureElectron } from "./electron.js";

const host = "127.0.0.1";
const repository = resolve(appDir, "../..");
const renderer = join(appDir, "src", "renderer");
const run = promisify(execFile);

async function devInputs(): Promise<string | undefined> {
  const args = [
    "-z",
    "--cached",
    "--others",
    "--exclude-standard",
    "--",
    "apps/desktop/src",
    "apps/desktop/scripts/build.ts",
    "apps/desktop/scripts/electron-build.ts",
    "apps/desktop/scripts/electron.ts",
    "apps/desktop/scripts/forms.ts",
    "packages",
    "tools/build",
    "scripts",
    "character-view",
    "examples",
    "verification/families",
    "docs/licenses",
    "pnpm-lock.yaml",
    "pnpm-workspace.yaml",
  ];
  const git = (options: string[]) => run("git", ["ls-files", ...options], { cwd: repository });
  try {
    const [source, references] = await Promise.all([
      git(args),
      git([
        "-z",
        "--others",
        "--ignored",
        "--exclude-standard",
        "--",
        "examples",
        ".reference-cache",
      ]),
    ]);
    const hash = createHash("sha256");
    hash.update(JSON.stringify([process.versions.node, process.env["WORKSHOP_REFERENCES"]]));
    for (const file of (source.stdout + references.stdout).split("\0").filter(Boolean).sort()) {
      const stat = statSync(join(repository, file), { throwIfNoEntry: false });
      hash.update(JSON.stringify([file, stat?.mtimeMs, stat?.size]));
    }
    return hash.digest("hex");
  } catch {
    return undefined;
  }
}

async function prepareDev(server: ViteDevServer): Promise<void> {
  const fingerprint = await devInputs();
  const stamp = join(devDist, ".inputs");
  const required = [
    ".inputs",
    "package.json",
    "build.json",
    "assets",
    "forms",
    "main/main.js",
    "preload/preload.cjs",
    "renderer/review/review.html",
    "renderer/studies.json",
    "renderer/rig-available.json",
  ];
  if (
    fingerprint &&
    required.every((file) => existsSync(join(devDist, file))) &&
    readFileSync(stamp, "utf8") === fingerprint
  ) {
    server.config.logger.info("Reusing the desktop development build.");
    return;
  }
  await run(
    process.execPath,
    [
      "--import",
      pathToFileURL(join(repository, "packages/document/test/support/register.ts")).href,
      join(appDir, "scripts/build.ts"),
      "--dev",
    ],
    { cwd: appDir },
  );
  if (fingerprint) writeFileSync(stamp, fingerprint);
}

function desktop(nonce: string): Plugin {
  let electron: ChildProcess | undefined;
  let exited: Promise<void> | undefined;
  let rebuild: Promise<void> | undefined;
  let queued = false;
  let closing = false;
  let http: ViteDevServer["httpServer"] | undefined;

  async function stop() {
    const child = electron;
    if (!child || child.exitCode !== null || child.signalCode !== null) return;
    child.kill();
    await exited;
  }

  return {
    name: "irudd-workshop-desktop",
    transformIndexHtml: {
      order: "pre",
      handler: (html) => {
        if (!html.includes('<meta property="csp-nonce" />')) return html;
        const address = http?.address();
        if (!address || typeof address === "string") return html;
        return html
          .replace('<meta property="csp-nonce" />', "")
          .replace("script-src 'self'", `script-src 'self' 'nonce-${nonce}'`)
          .replace("style-src 'self'", `style-src 'self' 'nonce-${nonce}'`)
          .replace("connect-src 'self'", `connect-src 'self' ws://${host}:${address.port}`);
      },
    },
    async configureServer(server) {
      if (!server.httpServer)
        throw new Error("The desktop development server needs an HTTP listener.");
      const listener = server.httpServer;
      http = listener;
      await prepareDev(server);
      const executable = ensureElectron();
      for (const file of ["studies.json", "rig-available.json"]) {
        server.middlewares.use(`/${file}`, (_request, response) => {
          response.setHeader("Content-Type", "application/json");
          response.end(readFileSync(join(devDist, "renderer", file)));
        });
      }

      const packages = join(repository, "packages");
      const nativeSources = [
        ...["main", "preload", "shared"].map((name) => join(appDir, "src", name)),
        ...readdirSync(packages, { withFileTypes: true })
          .filter((entry) => entry.isDirectory())
          .map(({ name }) => join(packages, name, "src")),
      ];
      const start = () => {
        const address = listener.address();
        if (closing || !address || typeof address === "string") return;
        const url = `http://${host}:${address.port}/index.html`;
        const child = spawn(executable, [devDist, "--dev-server", url], {
          cwd: appDir,
          env: appEnvironment(),
          stdio: "inherit",
        });
        electron = child;
        exited = new Promise((done) => child.once("close", () => done()));
        child.on("error", (error) => server.config.logger.error(error.message));
        server.config.logger.info(`Workshop Electron started (PID ${child.pid ?? "unknown"}).`);
      };
      listener.once("listening", start);

      async function refresh() {
        while (queued && !closing) {
          queued = false;
          try {
            await buildElectron(devDist);
            if (!queued && !closing) {
              await stop();
              start();
            }
          } catch (error) {
            server.config.logger.error(error instanceof Error ? error.message : String(error));
          }
        }
      }

      server.watcher.add(nativeSources).on("all", (event, file) => {
        if (event !== "add" && event !== "change" && event !== "unlink") return;
        const absolute = resolve(file);
        if (!nativeSources.some((source) => absolute.startsWith(source + sep))) return;
        queued = true;
        rebuild ??= refresh().finally(() => {
          rebuild = undefined;
        });
      });
    },
    async closeBundle() {
      closing = true;
      await stop();
      await rebuild;
    },
  };
}

export function desktopDevelopment(): ViteUserConfig {
  const nonce = randomBytes(18).toString("base64");
  return {
    root: renderer,
    html: { cspNonce: nonce },
    plugins: [react(), desktop(nonce)],
    resolve: { dedupe: ["react", "react-dom"] },
    server: { host, watch: { ignored: ["**/dist-dev/**"] } },
  };
}
