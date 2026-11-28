import assert from "node:assert/strict";
import { join } from "node:path";
import { documentId } from "./fixture.mjs";

export function content(result) {
  if (!result || result.is_error) return [];
  return typeof result.content === "string"
    ? [{ type: "text", text: result.content }]
    : (result.content ?? []);
}

function reply(trace, call) {
  const text = content(trace.results.get(call.id)).find(({ type }) => type === "text")?.text;
  const start = text?.indexOf("\n\n{") ?? -1;
  return start < 0 ? null : JSON.parse(text.slice(start + 2));
}

export function toolReplies(trace, tool) {
  return trace.calls
    .filter(({ name }) => name.endsWith(`__${tool}`))
    .flatMap((call) => {
      const value = reply(trace, call);
      return value ? [{ call, value }] : [];
    });
}

export function recoverHost(task, run, trace) {
  if (task.id === "shoulder") return {};
  const [{ value: initial }] = toolReplies(trace, "read_document");
  assert.equal(initial.documentId, documentId);
  const commits = toolReplies(trace, "edit_document").filter(
    ({ value }) => value.kind === "committed" && value.receipt.documentId === documentId,
  );
  if (task.id === "tail") {
    const [{ call, value }] = commits;
    assert.equal(commits.length, 1, "The legacy tail trial must have one committed agent edit.");
    const [{ params }] = call.input.ops;
    const before = initial.document.parts.find((part) => part.slot === "tail").size[2];
    const after = params.tail.length * params.scale;
    assert.equal(before, run.verified.before);
    assert.equal(after, run.verified.after);
    return { before, after, byAgent: true, revision: value.receipt.revision };
  }
  assert.equal(commits.length, 0, "The legacy steering trial must have no committed agent edits.");
  const [{ value: inbox }] = toolReplies(trace, "read_inbox");
  const message = inbox.messages.find(({ requestId }) => requestId === "bench-steer");
  assert.equal(message.text, task.steering);
  const acknowledgement = toolReplies(trace, "ack_steering").find(
    ({ value }) => value.messageId === message.messageId && value.acknowledged,
  );
  const steering = acknowledgement?.value ?? message;
  assert.equal(steering.status, run.verified.steeringStatus);
  const selectedPartLabel = initial.document.parts.find(
    (part) => part.label === task.selectLabel,
  )?.label;
  return {
    byAgent: false,
    selectedPartLabel,
    steeringStatus: steering.status,
    acknowledged: !!steering.acknowledged,
  };
}

export default {
  id: "baseline",
  mcp({ root, register, credentialFile, stateDir }) {
    return {
      command: process.execPath,
      args: [
        "--import",
        register,
        join(root, "apps/mcp/src/main.ts"),
        "--credential",
        credentialFile,
      ],
      env: { IRUDD_STATE_DIR: stateDir },
    };
  },
  async prepareView({ page, selected }) {
    await page.reload({ timeout: 30_000 });
    await page.locator("body[data-ready=true]").waitFor({ state: "attached", timeout: 30_000 });
    await page.locator(`#document option[value="${documentId}"]`).waitFor({
      state: "attached",
      timeout: 30_000,
    });
    await page.selectOption("#document", documentId);
    await page.locator("#outliner [data-part]").first().waitFor({ timeout: 30_000 });
    if (selected) {
      await page.locator(`#outliner [data-part="${selected.id}"]`).click();
      await page
        .locator(`#outliner .selected[data-part="${selected.id}"]`)
        .waitFor({ timeout: 30_000 });
    }
  },
  observe({ task, trace }) {
    if (task.id !== "tail") return {};
    const retrieved = new Set(
      trace.calls
        .filter(
          ({ name, id }) =>
            name.endsWith("__review_image") &&
            content(trace.results.get(id)).some(({ type }) => type === "image"),
        )
        .map(({ input }) => input.sha256),
    );
    const images = toolReplies(trace, "inspect_character").flatMap(({ call, value: manifest }) => {
      const blocks = content(trace.results.get(call.id));
      return (manifest.images ?? [])
        .filter(
          (image) =>
            retrieved.has(image.sha256) ||
            blocks.some(
              (block, index) =>
                block.type === "text" &&
                block.text.includes(image.sha256) &&
                blocks[index + 1]?.type === "image",
            ),
        )
        .map((image) => ({
          documentId: manifest.source?.documentId,
          revision: manifest.source?.revision,
          view: image.name
            .replace(/\.png$/, "")
            .split("-")
            .at(-1),
          width: image.width,
          height: image.height,
          software: manifest.gpu?.software,
        }));
    });
    return { images };
  },
};
