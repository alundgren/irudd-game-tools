import { execFile, spawn, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { join, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import react from "@vitejs/plugin-react";
import { type Plugin, type ViteUserConfig } from "vite-plus";
import { buildElectron } from "./electron-build.js";
import { appDir, appEnvironment, devDist, electronExecutable } from "./electron.js";

const host = "127.0.0.1";
const repository = resolve(appDir, "../..");
const renderer = join(appDir, "src", "renderer");

function desktop(nonce: string): Plugin {
  let electron: ChildProcess | undefined;
  let exited: Promise<void> | undefined;
  let rebuild: Promise<void> | undefined;
  let queued = false;
  let closing = false;

  async function stop() {
    if (electron?.exitCode === null && electron.signalCode === null) electron.kill();
    await exited;
  }

  return {
    name: "irudd-workshop-desktop",
    transformIndexHtml: {
      order: "pre",
      handler: (html) =>
        html
          .replace('<meta property="csp-nonce" />', "")
          .replace("script-src 'self'", `script-src 'self' 'nonce-${nonce}'`)
          .replace("style-src 'self'", `style-src 'self' 'nonce-${nonce}'`)
          .replace("connect-src 'self'", `connect-src 'self' ws://${host}:*`),
    },
    async configureServer(server) {
      const http = server.httpServer;
      if (!http) throw new Error("The desktop development server needs an HTTP listener.");
      const executable = electronExecutable();
      await promisify(execFile)(
        process.execPath,
        [
          "--import",
          pathToFileURL(join(repository, "packages/document/test/support/register.ts")).href,
          join(appDir, "scripts/build.ts"),
          "--dev",
        ],
        { cwd: appDir },
      );
      for (const file of ["studies.json", "rig-available.json"]) {
        server.middlewares.use(`/${file}`, (_request, response) => {
          response.setHeader("Content-Type", "application/json");
          response.end(readFileSync(join(devDist, "renderer", file)));
        });
      }

      const nativeSources = ["main", "preload", "shared"].map((name) => join(appDir, "src", name));
      const start = () => {
        const address = http.address();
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
      http.once("listening", start);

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
    server: { host },
  };
}
