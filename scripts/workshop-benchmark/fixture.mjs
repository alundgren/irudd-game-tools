import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { pathToFileURL } from "node:url";

export const documentId = "doc-benchmark";
export const agentId = "benchmark-claude";
export const selectionLabel = "Guide";
export const shoulderOffset = 0.22;
export const inboxRoute = { transport: "inbox", host: "claude-code", environment: "local" };
export const renderSettings = { width: 512, height: 512, pixelRatio: 2, light: "studio", time: 0 };

export const tasks = [
  {
    id: "tail",
    starter: "frame-creature",
    seed: 42,
    prompt: "Make the tail 20% longer and show it from the side.",
  },
  {
    id: "shoulder",
    starter: "figure-runner",
    edit: { op: "part.transform", part: "p-left-upper-arm", translate: [shoulderOffset, 0, 0] },
    prompt: "Find why the left shoulder shows a gap and point at it in the workshop.",
  },
  {
    id: "selected-part",
    starter: "frame-creature",
    seed: 17,
    selectLabel: "Neck",
    steering: `Rename the selected part to “${selectionLabel}”.`,
    prompt: "Apply the selected-part request I sent you in the workshop.",
  },
];

async function waitFor(read, describe, signal) {
  const end = performance.now() + 30_000;
  while (performance.now() < end) {
    signal.throwIfAborted();
    const value = await read();
    if (value) return value;
    await delay(100, undefined, { signal });
  }
  throw new Error(`Timed out waiting for ${describe}.`);
}

export async function prepare(task, paths, start, adapter, { windowVisibility, signal }) {
  await import("../../packages/document/test/support/register.ts");
  const { appDir, appEnvironment, electronExecutable } =
    await import("../../apps/desktop/scripts/electron.ts");
  const fromDesktop = createRequire(join(appDir, "package.json"));
  const { chromium } = fromDesktop("@playwright/test");
  const { connect, envelope } = await import(
    pathToFileURL(fromDesktop.resolve("@irudd/workshop/client"))
  );
  const { project, stateDir, userData } = paths;
  const desktop = start(
    electronExecutable(),
    [
      appDir,
      ...(windowVisibility === "hidden" ? ["--hidden"] : []),
      "--remote-debugging-port=0",
      "--force-device-scale-factor=2",
      "--user-data",
      userData,
      "--project",
      project,
      "--create",
    ],
    { cwd: appDir, env: appEnvironment({ IRUDD_STATE_DIR: stateDir }) },
  );
  let browser;
  let human;
  try {
    const endpoint = await waitFor(
      () => {
        desktop.assertRunning();
        return /DevTools listening on (ws:\/\/\S+)/.exec(desktop.stderr)?.[1];
      },
      "the benchmark desktop's DevTools endpoint",
      signal,
    );
    browser = await chromium.connectOverCDP(endpoint, { timeout: 30_000 });
    const page = await waitFor(
      () =>
        browser
          .contexts()
          .flatMap((context) => context.pages())
          .find((page) =>
            page.url().endsWith(adapter.rendererUrlSuffix ?? "/dist/renderer/index.html"),
          ),
      "the workshop editor window",
      signal,
    );
    await page.locator(adapter.readySelector ?? "body[data-ready=true]").waitFor({
      state: "attached",
      timeout: 30_000,
    });
    human = await connect({ credential: { role: "human", project }, stateDir });
    const renderer = await waitFor(
      async () => {
        const caps = await human.call("review.capabilities", {});
        return caps.available && caps.renderer?.info;
      },
      "the desktop review renderer",
      signal,
    );
    const { result } = await human.call("start", {
      documentId,
      starter: task.starter,
      ...(task.seed === undefined ? {} : { seed: task.seed }),
      requestId: "bench-start",
    });
    assert.equal(result.kind, "committed", JSON.stringify(result));
    const configured = await human.call("apply", {
      request: envelope(
        documentId,
        result.receipt.revision,
        task.edit
          ? { type: "edit", ops: [task.edit] }
          : { type: "policy.set", agentDirectEdit: true },
        "bench-configure",
      ),
    });
    assert.equal(configured.kind, "committed", JSON.stringify(configured));
    const initial = await human.call("current", { documentId });
    const { credentialFile } = await human.call("pair.agent", {
      agent: agentId,
      name: "Benchmark Claude",
    });
    const selected = initial.document.parts.find((part) => part.label === task.selectLabel);
    if (task.steering) assert.ok(selected, "selected part exists in the seeded starter");
    await adapter.prepareView({ page, selected, task, documentId });
    let message;
    let steeringRoute;
    if (task.steering) {
      const paired = await connect({
        credential: { role: "agent", file: credentialFile },
        stateDir,
      });
      try {
        steeringRoute =
          (await adapter.steeringRoute?.({ human, paired, page, task, documentId, agentId })) ??
          inboxRoute;
        await human.call("recipient.bind", { agent: agentId, route: steeringRoute });
        message = await human.call("steer.send", {
          agent: agentId,
          documentId,
          requestId: "bench-steer",
          text: task.steering,
        });
      } finally {
        paired.close();
      }
    }
    return {
      human,
      page,
      renderer,
      credentialFile,
      initial,
      selected,
      message,
      steeringRoute,
      async close() {
        human.close();
        await page.evaluate(() => window.close()).catch(() => {});
        await browser.close().catch(() => {});
        await desktop.stop();
      },
    };
  } catch (error) {
    human?.close();
    await browser?.close().catch(() => {});
    await desktop.stop();
    throw error;
  }
}
