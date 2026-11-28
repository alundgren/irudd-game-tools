import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import baseline, { toolReplies } from "./baseline.mjs";
import { agentId, documentId, selectionLabel } from "./fixture.mjs";

await import("../../packages/document/test/support/register.ts");
const { actions } = await import("../../packages/workshop/src/actions/index.ts");
const readTool = actions.sessionRead.name;
const actTool = actions.sessionAct.name;

function sessionReplies(trace) {
  return trace.calls.flatMap(({ name, id, input }) => {
    const tool = name.split("__").at(-1);
    if (tool !== readTool && tool !== actTool) return [];
    const reply = trace.results.get(id);
    if (!reply) return [];
    const blocks = typeof reply.content === "string" ? [{ text: reply.content }] : reply.content;
    const text = blocks?.find(({ text }) => text?.startsWith("{"))?.text;
    if (!text) return [];
    return [
      { tool, input, value: JSON.parse(text), delivered: blocks.some(({ type }) => type === "image") },
    ];
  });
}

function completedSteps(replies) {
  return replies.flatMap(({ tool, input, value }) =>
    tool === actTool && input.stamp?.documentId === documentId
      ? (value.result?.steps ?? []).flatMap(({ step, result }) =>
          step < value.completedSteps && input.steps?.[step] ? [{ ...input.steps[step], result }] : [],
        )
      : [],
  );
}

function shownDraft(task, trace, run, replies, steps) {
  const { host, drafts } = run.observations;
  const shown = new Map();
  let side = false;
  for (const step of steps) {
    if (step.action === "setCameraPreset") side = step.args?.[0] === "side";
    if (step.action === "setCameraPose") side = false;
    if (step.action === "showDraft" && step.result === "Showed the draft ghost" && step.args?.[0])
      shown.set(step.args[0], side);
  }
  for (const { value } of replies) {
    if (value.state?.stamp?.documentId !== documentId || !value.state.preview?.proposalId) continue;
    if (value.state.preview.awaiting) continue;
    const id = value.state.preview.proposalId;
    shown.set(id, shown.get(id) || /\bCamera: Side\./.test(value.image?.caption));
  }
  const linked = new Set(toolReplies(trace, actions.applied.name)
    .filter(({ value }) => value.status === "proposed" && value.report?.documentId === documentId)
    .map(({ value }) => value.report.proposal?.id));
  if (drafts) {
    return drafts.find((draft) => shown.has(draft.id) && (
      task.steering
        ? linked.has(draft.id) && draft.selectedPartLabel === selectionLabel
        : shown.get(draft.id) && Math.abs(draft.tailLength / host.before - 1.2) < 0.001
    ));
  }
  const initial = toolReplies(trace, actions.document.name).find(({ value }) => value.documentId === documentId)
    ?.value.document;
  const selected = host.selectedPartId ?? (run.observations.sawSelection &&
    replies.find(({ value }) => value.state?.stamp?.documentId === documentId && value.state.selection?.partId)
      ?.value.state.selection.partId);
  return [actions.propose.name, actions.refine.name].flatMap((name) => toolReplies(trace, name))
    .find(({ call, value }) => {
      const proposal = value.receipt?.proposal;
      if (!proposal || proposal.status !== "draft" || value.receipt.documentId !== documentId ||
          !shown.has(proposal.id)) return false;
      if (task.steering)
        return linked.has(proposal.id) &&
          call.input.ops?.some((op) => op.op === "part.rename" && op.part === selected && op.label === selectionLabel);
      const steer = call.input.steer ?? call.input.ops?.find((op) => op.op === "generation.steer")?.params;
      const scale = steer?.scale ?? initial?.generation?.params.scale;
      return shown.get(proposal.id) &&
        Math.abs(steer?.tail?.length * scale / host.before - 1.2) < 0.001;
    })?.value.receipt.proposal;
}

export default {
  id: "shared-session",
  mcp: baseline.mcp,
  preflightTool: readTool,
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
  async verifyPreflight({ status, fixture, task, call }) {
    const idle = ({ state }) => state.control === "idle" && (state.quietUntil ?? 0) <= Date.now();
    const deadline = Date.now() + 10_000;
    while (!idle(status) && Date.now() < deadline) {
      await delay(100);
      status = await call(readTool);
    }
    assert.ok(idle(status), "The benchmark person must release control before measurement.");
    const { state, steering } = status;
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
    assert.ok(state.parts?.length >= fixture.initial.document.parts.length);
    return { control: state.control, quietUntil: state.quietUntil, checkedAt: Date.now(), stamp: state.stamp };
  },
  async probePin({ task, ready, call }) {
    const partId = task.edit.part;
    const act = await call(actTool, {
      stamp: ready.stamp,
      intent: "point",
      steps: [{ ref: "Viewport", action: "pin", args: [partId, [0, 0, 0], "Benchmark pin"] }],
    });
    assert.equal(act.completedSteps, 1);
    const label = act.result?.steps?.[0]?.result;
    assert.match(label, /^Pinned a note on /);
    const { state } = await call(readTool);
    assert.ok(state.pins.some((pin) => pin.partId === partId && pin.author.id === agentId));
    return { partId, label };
  },
  observeTranscript({ task, trace, run }) {
    const replies = sessionReplies(trace);
    const steps = completedSteps(replies);
    if (task.steering) return { draft: shownDraft(task, trace, run, replies, steps) ?? null };
    if (task.id === "tail") {
      const liveImages = replies.flatMap(({ tool, input, value, delivered }) => {
        const { image, state } = value;
        const stamp = tool === readTool ? state?.stamp : input.stamp;
        if (!delivered || !image || !stamp || !Number.isInteger(stamp.revision)) return [];
        return [
          {
            ...stamp,
            view: /\bCamera: Side\./.test(image.caption) ? "side" : null,
            width: image.width,
            height: image.height,
            software: run.renderer.software,
            overlays: image.overlays,
            live: true,
          },
        ];
      });
      return {
        images: [...baseline.observe({ task, trace }).images, ...liveImages],
        draft: shownDraft(task, trace, run, replies, steps) ?? null,
      };
    }
    if (task.id === "shoulder") {
      const pins = replies.flatMap(({ tool, input, value }) => {
        if (tool === readTool) {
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
      const highlights = steps.filter(({ action, args }) => action === "highlight" && typeof args?.[0] === "string")
        .map(({ args }) => ({ documentId, partId: args[0] }));
      return { pins, highlights };
    }
  },
  async observe({ task, trace, fixture, host }) {
    if (task.id === "shoulder") return {};
    const inspect = await fixture.human.call("inspect", { documentId });
    const drafts = [];
    for (const { id, version } of inspect.proposals.filter(({ status, author }) =>
      status === "draft" && author.kind === "agent" && author.id === agentId)) {
      const draft = await fixture.human.call("draft", { documentId, proposalId: id, version });
      if (!draft.ok) continue;
      const idToCheck = task.steering ? host.selectedPartId : host.tailPartId;
      const part = draft.preview.parts.find((part) => part.id === idToCheck);
      drafts.push({ id, version, ...(task.steering
        ? { selectedPartLabel: part?.label ?? null }
        : { tailLength: part?.size[2] ?? null }) });
    }
    return {
      drafts,
      ...(task.steering ? { sawSelection: sessionReplies(trace).some(
        ({ value }) =>
          value.state?.stamp?.documentId === documentId &&
          value.state.selection?.partId === fixture.selected.id,
      ) } : {}),
    };
  },
};
