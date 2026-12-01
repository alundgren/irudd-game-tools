import { choose, press, section, selectPart, tab } from "./core-controls.js";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import type { WorkshopClient } from "@irudd/workshop/client";
import { hardwareRenderer, viewportScreenshot } from "./display-check.js";

async function captureWindow(page: Page, path: string) {
  const session = await page.context().newCDPSession(page);
  const frame = Promise.withResolvers<string>();
  session.once("Page.screencastFrame", ({ data }) => frame.resolve(data));
  const timeout = setTimeout(
    () => frame.reject(new Error("No frame from the hidden workshop window.")),
    15000,
  );
  try {
    await session.send("Page.startScreencast", { format: "png" });
    writeFileSync(path, Buffer.from(await frame.promise, "base64"));
  } finally {
    clearTimeout(timeout);
    await session.detach();
  }
}

export async function verifyVariation(
  page: Page,
  agent: WorkshopClient,
  documentId: string,
  out = mkdtempSync(join(tmpdir(), "irudd-variation-output-")),
) {
  mkdirSync(out, { recursive: true });
  console.log("Variation output", out);
  console.log("Variation GPU", await hardwareRenderer(page));
  await tab(page, "Refine");
  await selectPart(page, "p-body");
  await press(page, "Open nudge controls");
  const nudge = page.locator("#part-nudge-fields");
  const reroll = nudge.getByRole("button", { name: "Small reroll" });
  const amount = nudge.getByLabel("Nudge amount", { exact: true });
  await reroll.click();
  const rolled = Math.abs(Number(await amount.inputValue()));
  assert.ok(rolled >= 3 && rolled <= 12);
  await nudge.getByRole("button", { name: "Reset nudge", exact: true }).click();
  assert.equal(await amount.inputValue(), "10");
  const before = await agent.call("inspect", { documentId });
  await reroll.click();
  await nudge.getByRole("button", { name: "Apply nudge" }).click();
  await page.waitForFunction(
    (n) =>
      document
        .querySelector('[aria-label="Character revision"]')
        ?.textContent?.includes("revision " + n + " ·"),
    before.revision + 1,
  );
  const after = await agent.call("inspect", { documentId });
  assert.equal(after.revision, before.revision + 1);
  assert.notDeepEqual(
    after.document?.parts.find((p) => p.id === "p-body")?.size,
    before.document?.parts.find((p) => p.id === "p-body")?.size,
  );
  await press(page, "Keep shape");
  await tab(page, "Draft");
  await tab(page, "Variation");
  await section(page, "Variation decks");
  await page
    .getByRole("textbox", { name: "Random choices" })
    .fill("mood = calm | wary | fierce\nfabric = silk | wool");
  await choose(page, "Variation range", "Radical");
  await page.evaluate(() => {
    const original = crypto.getRandomValues.bind(crypto);
    const seeds = [1, 2];
    crypto.getRandomValues = (buffer) => {
      if (buffer instanceof Uint32Array && buffer.length === 1 && seeds.length) {
        buffer[0] = seeds.shift() ?? 0;
        if (!seeds.length) crypto.getRandomValues = original;
        return buffer;
      }
      return original(buffer);
    };
  });
  const draw = page.getByRole("button", { name: "Draw variation", exact: true });
  const beforeDraw = await agent.call("current", { documentId });
  await draw.click();
  const rows = page
    .getByRole("region", { name: "Drawn direction" })
    .locator("[data-workshop-switch-label]");
  assert.match(await rows.nth(2).innerText(), /mood = wary/);
  const pinned = await rows.first().innerText();
  await rows.first().getByRole("switch").click();
  await page.locator("#viewport").press("ControlOrMeta+d");
  await page.getByText("Pin mood = fierce", { exact: true }).waitFor();
  assert.match(await rows.nth(2).innerText(), /mood = fierce/);
  assert.equal(await rows.first().innerText(), pinned);
  assert.equal((await agent.call("current", { documentId })).revision, beforeDraw.revision);
  const expected = await rows.allInnerTexts();
  await section(page, "Direction code tools");
  const input = page.getByRole("textbox", { name: "Direction code" });
  const code = await input.inputValue();
  await press(page, "Copy code");
  await page.getByRole("status").filter({ hasText: "Direction code copied" }).waitFor();
  await press(page, "Clear direction");
  await input.focus();
  await input.press("ControlOrMeta+v");
  assert.equal(await input.inputValue(), code);
  await press(page, "Replay direction");
  assert.deepEqual(await rows.allInnerTexts(), expected);
  assert.equal(await rows.first().getByRole("switch").getAttribute("aria-checked"), "true");
  await captureWindow(page, join(out, "direction.png"));
  await tab(page, "Refine");
  await tab(page, "Refs");
  await choose(page, "Reference role", "Body silhouette");
  const picture = await viewportScreenshot(page);
  const guide = join(out, "guide.png");
  writeFileSync(guide, picture);
  const cdp = await page.context().newCDPSession(page);
  try {
    const { root } = await cdp.send("DOM.getDocument");
    const { nodeId } = await cdp.send("DOM.querySelector", {
      nodeId: root.nodeId,
      selector: '#reference-pictures input[type="file"]',
    });
    assert.ok(nodeId, "The visual reference chooser is mounted");
    await cdp.send("DOM.setFileInputFiles", { nodeId, files: [guide] });
  } finally {
    await cdp.detach();
  }
  await page
    .getByRole("button", { name: /Remove.*guide\.png/ })
    .waitFor()
    .catch(async (error: unknown) => {
      throw new Error(
        `The visual reference did not attach. ${await page.locator("#reference-pictures").innerText()}`,
        { cause: error },
      );
    });
  await page.locator("#reference-pictures").scrollIntoViewIfNeeded();
  await captureWindow(page, join(out, "refs-tab.png"));
  const items = expected.map((s) => s.trim().replace(/^Pin /, ""));
  async function briefFor(text: string) {
    const message = (await agent.call("inbox.read", {})).messages.find((m) =>
      m.text.includes(text),
    );
    assert.ok(message);
    for (const item of items) assert.ok(message.text.includes(item), item);
    assert.match(message.text, /Protected regions: p-body/);
    const request = (await agent.call("art.list", { documentId, all: true })).requests.find(
      (r) => r.messageId === message.messageId,
    );
    assert.ok(request);
    const brief = await agent.call("art.get", { artId: request.artId });
    assert.deepEqual(brief.brief.protected, ["p-body"]);
    const ref = brief.attachments.find((a) => a.role === "reference");
    assert.ok(ref);
    assert.equal(ref.label, "Body silhouette: guide.png");
    assert.deepEqual(brief.brief.variation?.cues, items.slice(0, 2));
    assert.deepEqual(
      brief.brief.variation?.choices.map((c) => c.label + " = " + c.value),
      items.slice(2),
    );
    const read = await agent.call("art.read", { artId: request.artId, digest: ref.digest });
    assert.deepEqual(Buffer.from(read.base64, "base64"), picture);
    return request;
  }
  await tab(page, "Refine");
  await press(page, "Request artwork");
  await choose(page, "Kind of artwork", "Variation (new geometry)");
  await page
    .getByRole("textbox", { name: "Direction", exact: true })
    .fill("Try the artwork direction");
  await press(page, "Send brief");
  await briefFor("Try the artwork direction");
  await press(page, "Close chat");
  await tab(page, "Draft");
  await tab(page, "Variation");
  await press(page, "Ask agent");
  const message = page.getByRole("textbox", { name: "Steering message" });
  assert.match(await message.inputValue(), /current direction, references and protected parts/);
  await message.fill("Try the steering direction");
  await press(page, "Send to qa-agent");
  const request = await briefFor("Try the steering direction");
  await page.getByRole("button", { name: "Close chat" }).click();
  await tab(page, "Refine");
  await press(page, "Keep shape");
  await tab(page, "Part");
  await agent.call("inbox.ack", { messageId: request.messageId });
  const requestId = "qa-steering-unprotected-part";
  const changed = await agent.call("apply", {
    request: {
      format: "irudd.command",
      version: 1,
      documentId,
      expectedRevision: request.brief.revision,
      requestId,
      command: {
        type: "edit",
        ops: [{ op: "part.set", part: "p-head", set: { size: [1, 1, 1] } }],
      },
    },
  });
  assert.equal(changed.kind, "committed", JSON.stringify(changed));
  const revision = request.brief.revision + 1;
  const edited = await agent.call("inspect", { documentId });
  assert.equal(edited.revision, revision);
  assert.equal(edited.history.at(-1)?.actor.id, "qa-agent", "the edit commits as the agent");
  await agent.call("inbox.applied", { messageId: request.messageId, requestId, documentId });
  await page.locator("#chat").click();
  await page
    .getByRole("region", { name: "Steering messages" })
    .getByRole("listitem")
    .filter({ hasText: "Try the steering direction" })
    .getByText(`Applied in revision ${revision}`, { exact: true })
    .waitFor();
  await captureWindow(page, join(out, "protected-brief-applied.png"));
  await press(page, "Close chat");
  await page.locator("#viewport").focus();
  await page.keyboard.press("Control+z");
  for (let attempt = 0; attempt < 100; attempt++) {
    if ((await agent.call("inspect", { documentId })).revision === revision + 1) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error("Undo did not revert the agent's edit.");
}
