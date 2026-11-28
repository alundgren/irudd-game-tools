import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { dirname } from "node:path";
import { chromium, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { channels, type UpdateStatus } from "../src/shared/api.js";
export interface Running {
  readonly page: Page;
  readonly browser: Browser;
  capture(
    rect: { x: number; y: number; width: number; height: number },
    page?: string,
  ): Promise<Buffer>;
  answerDialogs(answers: { save?: string; open?: string }): Promise<void>;
  notifyUpdate(status: UpdateStatus): Promise<void>;
  sizeWindow(width: number, height: number): Promise<void>;
  minimize(minimized: boolean): Promise<{ visibilityEmulated: boolean }>;
  observeReload(): Promise<() => Promise<{ requests: string[]; violations: string[] }>>;
  pauseAfterActStep(
    step: number,
  ): Promise<{ wait: () => Promise<void>; resume: () => Promise<void> }>;
  close(options?: { discardUntitled?: boolean }): Promise<void>;
}

export async function waitForEditor(page: Page): Promise<void> {
  await page.locator("body[data-ready=true]").waitFor({ timeout: 60_000 });
}

export async function observeEditorErrors(page: Page, problems: string[]): Promise<void> {
  page.on("pageerror", (error) => problems.push(`pageerror: ${error.message}`));
  page.on("console", (message) => {
    if (message.type() === "error") problems.push(`console: ${message.text()}`);
  });
  const observe = () => {
    document.addEventListener("securitypolicyviolation", (event) => {
      console.error(`CSP violation: ${event.effectiveDirective} blocked ${event.blockedURI}`);
    });
  };
  await page.addInitScript(observe);
  await page.evaluate(observe);
}

async function editorPage(context: BrowserContext): Promise<Page> {
  for (let i = 0; i < 600; i++) {
    const editor = context
      .pages()
      .find((page) => /^file:.*\/dist\/renderer\/index\.html(?:#.*)?$/.test(page.url()));
    if (editor) return editor;
    await new Promise((done) => setTimeout(done, 100));
  }
  throw new Error("The desktop editor page did not open.");
}

async function evaluateInMain(url: string, expression: string): Promise<unknown> {
  const socket = new WebSocket(url);
  await new Promise<void>((done, fail) => {
    socket.addEventListener("open", () => done(), { once: true });
    socket.addEventListener("error", () => fail(new Error("The main-process inspector refused.")), {
      once: true,
    });
  });
  try {
    const reply = await new Promise<unknown>((done, fail) => {
      socket.addEventListener("message", (event) => {
        const message: unknown = JSON.parse(String(event.data));
        if (typeof message === "object" && message !== null && Reflect.get(message, "id") === 1)
          done(message);
      });
      socket.addEventListener("close", () => fail(new Error("The inspector closed.")));
      socket.send(
        JSON.stringify({
          id: 1,
          method: "Runtime.evaluate",
          params: {
            expression,
            includeCommandLineAPI: true,
            awaitPromise: true,
            returnByValue: true,
          },
        }),
      );
    });
    const result: unknown = Reflect.get(Object(reply), "result");
    const exception: unknown = Reflect.get(Object(result), "exceptionDetails");
    if (exception) throw new Error(`Main-process evaluation failed: ${JSON.stringify(exception)}`);
    return Reflect.get(Object(Reflect.get(Object(result), "result")), "value");
  } finally {
    socket.close();
  }
}

export async function launchEditor(
  executable: string,
  extra: string[],
  userData: string,
  env: Record<string, string>,
  problems: string[],
  app?: string,
  visible = false,
): Promise<Running> {
  const child = spawn(
    executable,
    [
      ...(app ? [app] : []),
      ...(visible ? [] : ["--hidden"]),
      "--inspect=0",
      "--remote-debugging-port=0",
      "--user-data",
      userData,
      ...extra,
    ],
    { cwd: dirname(executable), env, stdio: ["ignore", "ignore", "pipe"] },
  );
  const exited = new Promise<void>((done) => child.once("exit", () => done()));
  try {
    const { devtools, inspector } = await new Promise<{ devtools: string; inspector: string }>(
      (done, fail) => {
        let text = "";
        const timer = setTimeout(
          () => fail(new Error(`No endpoints: ${text.slice(-800)}`)),
          60_000,
        );
        child.stderr?.on("data", (data: Buffer) => {
          text += data.toString();
          const devtools = /DevTools listening on (ws:\/\/\S+)/.exec(text)?.[1];
          const inspector = /Debugger listening on (ws:\/\/\S+)/.exec(text)?.[1];
          if (devtools && inspector) {
            clearTimeout(timer);
            done({ devtools, inspector });
          }
        });
        child.once("exit", (code) =>
          fail(new Error(`The app exited with ${code}: ${text.slice(-800)}`)),
        );
      },
    );
    const browser = await chromium.connectOverCDP(devtools);
    const context = browser.contexts()[0];
    if (!context) throw new Error("The app has no browser context.");
    const page = await editorPage(context);
    await observeEditorErrors(page, problems);
    await waitForEditor(page);
    return {
      page,
      browser,
      async capture(rect, shown = "/renderer/index.html") {
        const png = await evaluateInMain(
          inspector,
          `(async()=>{
          const window=require("electron").BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().split("#")[0].endsWith(${JSON.stringify(shown)}));
          const image=await window.webContents.capturePage(${JSON.stringify(rect)},{stayHidden:true,stayAwake:true});
          return image.toPNG().toString("base64");
        })()`,
        );
        assert.ok(
          typeof png === "string" && png.length > 64,
          "The desktop window must have a rendered frame.",
        );
        return Buffer.from(png, "base64");
      },
      answerDialogs: (answers) => answerFileDialogs(inspector, answers),
      async notifyUpdate(status) {
        const result = await evaluateInMain(
          inspector,
          `(() => {
          const target = require("electron").BrowserWindow.getAllWindows().find(w => w.webContents.getURL().split("#")[0].endsWith("/renderer/index.html"));
          if (!target) return false;
          target.webContents.send(${JSON.stringify(channels.updateStatus)}, ${JSON.stringify(status)});
          return true;
        })()`,
        );
        assert.equal(result, true);
      },
      async sizeWindow(width, height) {
        const size = await evaluateInMain(
          inspector,
          `(() => {
          const win = require("electron").BrowserWindow.getAllWindows().find(w => w.webContents.getURL().split("#")[0].endsWith("/renderer/index.html"));
          win.setContentSize(${width}, ${height});
          win.center();
          return win.getContentSize();
        })()`,
        );
        assert.deepEqual(size, [width, height]);
        await page.waitForFunction(
          ([w, h]) => innerWidth === w && innerHeight === h,
          [width, height],
        );
      },
      async observeReload() {
        const requests: string[] = [];
        page.on("request", (request) => {
          if (/^(?:https?|wss?):/i.test(request.url())) requests.push(request.url());
        });
        await page.addInitScript(() => {
          const violations: string[] = [];
          Reflect.set(window, "workshopCspViolations", violations);
          document.addEventListener("securitypolicyviolation", (event) =>
            violations.push(`${event.effectiveDirective}: ${event.blockedURI}`),
          );
        });
        await page.reload({ waitUntil: "domcontentloaded" });
        await waitForEditor(page);
        return async () => ({
          requests: [...requests],
          violations: await page.evaluate(() => {
            const violations: unknown = Reflect.get(window, "workshopCspViolations");
            if (!Array.isArray(violations)) throw new Error("The CSP listener did not start.");
            return violations.map(String);
          }),
        });
      },
      async pauseAfterActStep(step) {
        await evaluateInMain(
          inspector,
          `(() => {
          const qa = globalThis.iruddQaSession;
          if (!qa || qa.progress) throw new Error("The session QA hook is unavailable.");
          let signal, release;
          const reached = new Promise(resolve => { signal = resolve; });
          const paused = new Promise(resolve => { release = resolve; });
          qa.progress = async (completed) => {
            if (completed === ${step}) {
              signal();
              await paused;
            }
          };
          globalThis.viewportProgressGate = {
            reached,
            resume: () => {
              delete qa.progress;
              delete globalThis.viewportProgressGate;
              release();
            }
          };
        })()`,
        );
        return {
          async wait() {
            assert.equal(
              await evaluateInMain(
                inspector,
                `Promise.race([
              globalThis.viewportProgressGate.reached.then(() => true),
              new Promise(resolve => setTimeout(resolve, 8_000, false))
            ])`,
              ),
              true,
              `act reached step ${step}`,
            );
          },
          async resume() {
            await evaluateInMain(inspector, "globalThis.viewportProgressGate?.resume()");
          },
        };
      },
      async minimize(minimized) {
        const native = await evaluateInMain(
          inspector,
          `(async () => {
          const win = require("electron").BrowserWindow.getAllWindows().find(w => w.webContents.getURL().endsWith("/renderer/index.html"));
          if (!win) throw new Error("The workshop window is unavailable.");
          win.${minimized ? "minimize" : "restore"}();
          for (let attempt = 0; attempt < 20; attempt++) {
            if (win.isMinimized() === ${minimized}) return true;
            await new Promise(resolve => setTimeout(resolve, 50));
          }
          return false;
        })()`,
        );
        assert.equal(native, true, "Electron reported the requested native window state");
        await page.evaluate(() => {
          if (Object.getOwnPropertyDescriptor(document, "hidden")?.configurable)
            Reflect.deleteProperty(document, "hidden");
        });
        const observed = await page
          .waitForFunction((state) => document.hidden === state, minimized, {
            polling: 50,
            timeout: 600,
          })
          .then(
            () => true,
            () => false,
          );
        if (observed) return { visibilityEmulated: false };
        return page.evaluate((state) => {
          const visibilityEmulated = document.hidden !== state;
          if (visibilityEmulated)
            Object.defineProperty(document, "hidden", { value: state, configurable: true });
          if (visibilityEmulated || !state) document.dispatchEvent(new Event("visibilitychange"));
          return { visibilityEmulated };
        }, minimized);
      },
      async close(options) {
        const timeout = setTimeout(() => child.kill(), 20_000);
        try {
          if (options?.discardUntitled) {
            await evaluateInMain(
              inspector,
              `(() => {
                const win = require("electron").BrowserWindow.getAllWindows().find(w => w.webContents.getURL().split("#")[0].endsWith("/renderer/index.html"));
                if (win) setImmediate(() => win.close());
              })()`,
            );
            await page
              .getByRole("alertdialog", { name: "Save changes before leaving?" })
              .getByRole("button", { name: "Discard", exact: true })
              .click()
              .catch((error: unknown) => {
                if (!page.isClosed()) throw error;
              });
          } else {
            await page.evaluate(() => window.close()).catch(() => undefined);
          }
        } finally {
          await exited;
          clearTimeout(timeout);
        }
        assert.equal(child.exitCode, 0, "the app quit cleanly");
      },
    };
  } catch (error) {
    if (child.exitCode === null) child.kill();
    await exited;
    throw error;
  }
}

export async function answerFileDialogs(
  inspector: string,
  answers: { save?: string; open?: string },
) {
  const value = await evaluateInMain(
    inspector,
    `(() => {
            const { dialog } = require("electron");
            const answers = ${JSON.stringify(answers)};
            if (answers.save) dialog.showSaveDialog = async () => ({ canceled: false, filePath: answers.save });
            if (answers.open) dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [answers.open] });
            return "answered";
          })()`,
  );
  assert.equal(value, "answered");
}

export async function callEditor(page: Page, method: string, params: unknown): Promise<unknown> {
  const outcome = await page.evaluate(
    async ([m, p]) => {
      const api: unknown = Reflect.get(window, "workshop");
      const fn: unknown = Reflect.get(Object(api), "call");
      const callable = (f: unknown): f is (method: string, params: unknown) => Promise<unknown> =>
        typeof f === "function";
      if (!callable(fn)) throw new Error("No workshop bridge.");
      return await fn(m, p);
    },
    [method, params] as const,
  );
  const ok: unknown = Reflect.get(Object(outcome), "ok");
  if (ok !== true) throw new Error(`${method}: ${JSON.stringify(outcome)}`);
  return Reflect.get(Object(outcome), "value");
}
