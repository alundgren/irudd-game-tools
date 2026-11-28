import assert from "node:assert/strict";
import baseline from "./baseline.mjs";
import { agentId, documentId } from "./fixture.mjs";

function sessionReplies(trace) {
  return trace.calls.flatMap(({ name, id, input }) => {
    const tool = name.split("__").at(-1);
    if (tool !== "session_read" && tool !== "session_act") return [];
    const reply = trace.results.get(id);
    if (!reply || reply.is_error) return [];
    const blocks = typeof reply.content === "string" ? [{ text: reply.content }] : reply.content;
    const text = blocks?.find(({ text }) => text?.startsWith("{"))?.text;
    if (!text) return [];
    return [
      { tool, input, value: JSON.parse(text), delivered: blocks.some(({ type }) => type === "image") },
    ];
  });
}

export default {
  id: "shared-session",
  mcp: baseline.mcp,
  preflightTool: "session_read",
  async prepareView({ page, selected, documentId }) {
    const { characterPicker, press, selectPart, selectedPartItem, tab } =
      await import("../../apps/desktop/scripts/core-controls.ts");
    await page.reload({ timeout: 30_000 });
    await page.locator("body[data-ready=true]").waitFor({ state: "attached", timeout: 30_000 });
    const picker = characterPicker(page);
    await picker.selectOption(documentId, { timeout: 30_000 });
    await tab(page, "Draft");
    await page.locator("#viewport canvas").waitFor({ timeout: 30_000 });
    if (selected) {
      await press(page, "Workshop panels");
      await press(page, "Outliner");
      await selectPart(page, selected.id);
      assert.equal(await selectedPartItem(page).getAttribute("data-part-id"), selected.id);
    }
  },
  async verifyPreflight({ status, fixture, task }) {
    const { state, steering } = status.structuredContent;
    assert.ok(state.windowId && state.camera, "The workshop must serve the open viewport.");
    assert.deepEqual(state.stamp, { documentId, revision: fixture.initial.revision });
    if (task.steering) {
      assert.equal(state.selection?.partId, fixture.selected.id);
      assert.equal(steering?.messageId, fixture.message.messageId);
      assert.equal(steering?.text, task.steering);
    }
    const viewportRenderer = await fixture.page.locator("#viewport canvas").evaluate((canvas) => {
      const gl = canvas.getContext("webgl2");
      const info = gl?.getExtension("WEBGL_debug_renderer_info");
      return gl?.getParameter(info?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER);
    });
    assert.equal(viewportRenderer, fixture.renderer.gpu.renderer);
  },
  observeTranscript({ task, trace, run }) {
    if (task.steering) return {};
    const replies = sessionReplies(trace);
    if (task.id === "tail") {
      const liveImages = replies.flatMap(({ tool, input, value, delivered }) => {
        const { image, state } = value;
        const stamp = tool === "session_read" ? state?.stamp : input.stamp;
        if (!delivered || !image || !stamp || !Number.isInteger(stamp.revision)) return [];
        return [
          {
            ...stamp,
            view: /\bCamera: Side\./.test(image.caption) ? "side" : null,
            width: image.width,
            height: image.height,
            software: run.renderer.software,
            overlays: image.overlays,
          },
        ];
      });
      return { images: [...baseline.observe({ task, trace }).images, ...liveImages] };
    }
    if (task.id === "shoulder") {
      const pins = replies.flatMap(({ tool, input, value }) => {
        if (tool === "session_read") {
          return (value.state?.pins ?? [])
            .filter(({ author }) => author?.id === agentId)
            .map(({ partId }) => ({ documentId: value.state.stamp?.documentId, partId }));
        }
        return (value.result?.steps ?? []).flatMap(({ step, result }) => {
          const action = input.steps?.[step];
          return step < value.completedSteps &&
            action?.action === "pin" &&
            typeof result === "string" &&
            result.startsWith("Pinned a note on ")
            ? [{ documentId: input.stamp?.documentId, partId: action.args?.[0] }]
            : [];
        });
      });
      return { pins };
    }
  },
  observe({ task, trace, fixture }) {
    if (!task.steering) return {};
    return {
      sawSelection: sessionReplies(trace).some(
        ({ value }) =>
          value.state?.stamp?.documentId === documentId &&
          value.state.selection?.partId === fixture.selected.id,
      ),
    };
  },
};
