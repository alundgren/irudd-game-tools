import { isJsonObject } from "@irudd/document";
import assert from "node:assert/strict";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { type Proposal } from "@irudd/document";
import { expect, test, vi } from "vite-plus/test";
import { sessionCaptureLongEdge } from "@irudd/workshop/wire";
import { ActionButton, TextField } from "../../src/renderer/ui/controls.js";
import { DraftChanges, NameEdit } from "../../src/renderer/draft-fields.js";
import {
  createCommandRegistry,
  runCommand,
  type WindowCommand,
} from "../../src/renderer/commands.js";
import { collaborationCommands } from "../../src/renderer/panels/collaboration-commands.js";
import { personHistory } from "../../src/renderer/panels/person-history.js";
import { createPanelRegistry } from "../../src/renderer/panel-registry.js";
import { captureViewportFrame } from "../../src/renderer/viewport-capture.js";
import { captureCaption } from "../../src/renderer/capture-caption.js";
import { viewportPrimitive } from "../../src/renderer/viewport-primitive.js";
import { createParts } from "@ui-sdk/react/primitive";
import {
  createWindowStore,
  draftPreviewVersion,
  sessionPreview,
} from "../../src/renderer/window-state.js";
import { sessionFixture } from "./session-fixture.js";

test("only a person-owned comparison queues an agent preview", () => {
  const store = createWindowStore();
  const agent = { kind: "agent", id: "claude" } as const;
  const person = { kind: "human", id: "you" } as const;
  const draft = { proposalId: "prop-review", version: 2 };
  store.set({ draftComparison: [new Uint8Array(), new Uint8Array()], draftComparisonOwner: agent });
  expect(sessionPreview(store.read())?.owner).toBe(agent);
  expect(store.showDraft(draft, agent)).toBe(true);
  expect(sessionPreview(store.read())).toMatchObject({
    owner: agent,
    ...draft,
    awaiting: "person",
  });
  store.set({
    draftComparison: [new Uint8Array(), new Uint8Array()],
    draftComparisonOwner: person,
  });
  expect(sessionPreview(store.read())).toMatchObject({ owner: person, ...draft, awaiting: null });
  expect(captureCaption({ bytes: new Uint8Array(), overlays: "scene-only" }, store.read())).toMatch(
    /side by side/,
  );
  expect(store.showDraft({ ...draft, version: 3 }, agent)).toBe(false);
  expect(store.read().waitingDraft?.version).toBe(3);
  expect(store.showDraft(null, agent)).toBe(false);
  expect(store.read().waitingDraft).toBeNull();
  expect(store.read().draftGhost).toEqual(draft);
});

test("draft previews accept only stored versions", () => {
  expect(draftPreviewVersion(10)).toBe(10);
  expect(draftPreviewVersion(10, 2)).toBe(2);
  for (const version of [0, 1, 10.5, 11, Number.NaN])
    expect(() => draftPreviewVersion(10, version)).toThrow("That draft version is unavailable.");
});

test("the trusted Ctrl+Z command commits the person's undo while an agent step is in flight", async () => {
  const { session, store, start, responses, personEvent, humanCommit } = await sessionFixture();
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const started = vi.fn();
  const person = { id: "you", kind: "human" } as const;
  const undo = personHistory({
    commit: async (command, label, _base, event) =>
      Boolean(await session.runEdit((commit) => commit(command, label), { event })),
    say: vi.fn(),
  });
  const history = [
    {
      revision: 1,
      kind: "edit",
      actor: person,
      author: person,
      summary: "Your edit",
      undone: false,
      digest: "",
      requestId: "prior",
      changeCount: 1,
    },
  ] as const;
  const inspect = store.read().inspect;
  assert.ok(inspect);
  store.set({ inspect: { ...inspect, history } });
  const applyUndo = (event?: Event) => undo(false, store.read().inspect?.history, event);
  const command = collaborationCommands.find(({ id }) => id === "undo");
  assert.ok(command);
  try {
    render(
      <ActionButton
        onClick={(event) => {
          void session.runEdit(
            async () => {
              started();
              await held;
            },
            { event: event.nativeEvent },
            false,
          );
        }}
      >
        Slow view action
      </ActionButton>,
    );
    const job = start([{ ref: "Slow view action", action: "press" }]);
    await waitFor(() => expect(started).toHaveBeenCalledOnce());
    expect(
      responses.some((reply) => "requestId" in reply && reply.requestId === job.requestId),
    ).toBe(false);
    const key = personEvent("keydown");
    await runCommand(
      { ...command, run: ({ event }) => applyUndo(event) },
      {
        state: { ...store.read(), document: store.read().inspect?.document ?? undefined },
        store,
        editor: null,
      },
      session,
      { event: key },
    );
    expect(humanCommit).toHaveBeenCalledWith(
      { type: "undo", target: 1 },
      "Undo Your edit",
      expect.anything(),
      expect.anything(),
    );
  } finally {
    release();
    cleanup();
    session.dispose();
  }
});

test("capture reads report a scene fallback and stop on cancellation", async () => {
  const { session, store, request, responses, windowId, actor } = await sessionFixture();
  const read = (capture: true | "scene" = true) => {
    const job = {
      kind: "read",
      requestId: crypto.randomUUID(),
      windowId,
      actor,
      capture,
      deadline: Date.now() + 8_000,
      captureLongEdge: sessionCaptureLongEdge,
    } as const;
    request(job);
    return job;
  };
  const compose = vi.fn(async () => null);
  const scene = vi.fn(async () => new Uint8Array([1, 2, 3]));
  try {
    store.set({
      banner: { kind: "error", message: "Move cancelled.", details: ["The revision changed."] },
    });
    read();
    await waitFor(() =>
      expect(responses.at(-1)).toMatchObject({
        outcome: {
          ok: true,
          value: {
            imageError: "No viewport: Start stage",
            view: { error: "Move cancelled.\nThe revision changed." },
          },
        },
      }),
    );
    store.set({ stage: "export", checkFileOpen: true, banner: null });
    read();
    await waitFor(() =>
      expect(responses.at(-1)).toMatchObject({
        outcome: { ok: true, value: { imageError: "No character viewport: file check open" } },
      }),
    );
    store.set({ stage: "refine", checkFileOpen: false });
    session.setCapture((_cap, signal, _id, sceneOnly) =>
      captureViewportFrame(signal, scene, compose, () => false, sceneOnly),
    );
    read();
    await waitFor(() =>
      expect(responses.at(-1)).toMatchObject({
        outcome: {
          ok: true,
          value: {
            imagePng: "AQID",
            imageDetails: { overlays: "scene-only", reason: "window not composited" },
          },
        },
      }),
    );
    read("scene");
    await waitFor(() =>
      expect(responses.at(-1)).toMatchObject({
        outcome: { ok: true, value: { imageDetails: { reason: "scene requested" } } },
      }),
    );
    expect(compose).toHaveBeenCalledTimes(1);
    const retry = vi.fn(async (): Promise<Uint8Array | "resize"> => new Uint8Array([4, 5, 6]));
    retry.mockResolvedValueOnce("resize");
    session.setCapture((_cap, signal) => captureViewportFrame(signal, scene, retry, () => false));
    read();
    await waitFor(() =>
      expect(responses.at(-1)).toMatchObject({
        outcome: { ok: true, value: { imagePng: "BAUG", imageDetails: { overlays: "included" } } },
      }),
    );
    expect(retry).toHaveBeenCalledTimes(2);
    let complete = () => {};
    const waiting = () =>
      new Promise<null>((resolve) => {
        complete = () => resolve(null);
      });
    session.setCapture((_cap, signal) => captureViewportFrame(signal, scene, waiting, () => false));
    const job = read();
    request({ kind: "cancel", windowId, requestId: job.requestId });
    complete();
    await waitFor(() =>
      expect(responses.at(-1)).toMatchObject({
        requestId: job.requestId,
        outcome: { ok: false, message: "The host canceled the workshop action." },
      }),
    );
    expect(scene).toHaveBeenCalledTimes(2);
  } finally {
    session.dispose();
  }
});

test("workshop acts preserve the origin of asynchronous field and button edits", async () => {
  const { session, store, start, responses, humanCommit, personEvent, confirm } =
    await sessionFixture();
  function deferred() {
    let resolve = () => {};
    const promise = new Promise<void>((done) => {
      resolve = done;
    });
    return { promise, resolve };
  }
  const queued = { field: deferred(), button: deferred(), late: deferred() };
  const buttonStarted = vi.fn();
  const lateStarted = vi.fn();
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  const edit = (label: string) => ({ type: "edit", ops: [{ op: "document.label", label }] });

  try {
    render(
      <main>
        <TextField
          label="Character name"
          defaultValue="Mosswing"
          onValueChange={(value, details) => {
            void session.runEdit(async (commit) => {
              await queued.field.promise;
              await commit(edit(value), "Field rename");
            }, details);
          }}
        />
        <ActionButton
          onClick={(e) => {
            void session.runEdit(
              async (commit) => {
                buttonStarted();
                await queued.button.promise;
                await commit(edit("Button name"), "Button rename");
              },
              { event: e.nativeEvent },
            );
          }}
        >
          Rename from button
        </ActionButton>
        <ActionButton
          data-agent-confirm="Allow this rename?"
          onClick={(e) => {
            void session.runEdit((commit) => commit(edit("Confirmed name"), "Confirmed rename"), {
              event: e.nativeEvent,
            });
          }}
        >
          Rename after approval
        </ActionButton>
        <ActionButton
          onClick={(e) => {
            void session.runEdit(
              async (commit) => {
                lateStarted();
                await queued.late.promise;
                await commit(edit("Late name"), "Late rename");
              },
              { event: e.nativeEvent },
            );
          }}
        >
          Late rename
        </ActionButton>
      </main>,
    );
    const first = start([
      { ref: "Character name", action: "setValue", args: ["Field name"] },
      { ref: "Rename from button", action: "press" },
    ]);
    await act(async () => queued.field.resolve());
    await waitFor(() => expect(buttonStarted).toHaveBeenCalledOnce());
    expect(
      responses.some(
        (response) => "requestId" in response && response.requestId === first.requestId,
      ),
    ).toBe(false);
    expect(humanCommit).not.toHaveBeenCalled();
    queued.button.resolve();
    await waitFor(() => {
      const reply = responses.find(
        (response) => "requestId" in response && response.requestId === first.requestId,
      );
      assert.ok(
        reply && "outcome" in reply && reply.outcome.ok && reply.outcome.value.kind === "act",
      );
      expect(reply.outcome.value.status).toBe("completed");
      expect(reply.outcome.value.completedSteps).toBe(2);
      expect(reply.outcome.value.requests.map(({ command }) => command)).toEqual([
        { ...edit("Field name"), summary: "Field rename" },
        { ...edit("Button name"), summary: "Button rename" },
      ]);
    });
    await waitFor(() => expect(store.read().control).toBe("idle"));

    const confirmation = start([{ ref: "Rename after approval", action: "press" }]);
    await waitFor(() => {
      const reply = responses.find(
        (response) => "requestId" in response && response.requestId === confirmation.requestId,
      );
      assert.ok(
        reply && "outcome" in reply && reply.outcome.ok && reply.outcome.value.kind === "act",
      );
      expect(reply.outcome.value.status).toBe("waiting-for-person");
      expect(reply.outcome.value.confirmLabel).toBe("Allow this rename?");
      expect(reply.outcome.value.requests).toEqual([]);
    });
    session.decide(true, personEvent("click"));
    expect(
      responses.some((response) => "kind" in response && response.kind === "act-settled"),
    ).toBe(false);
    confirm(confirmation.actId, "Allow this rename?");
    session.decide(true, new Event("click"));
    expect(
      responses.some((response) => "kind" in response && response.kind === "act-settled"),
    ).toBe(false);
    await expect(
      session.runEdit((commit) => commit(edit("Ambiguous"), "Ambiguous")),
    ).rejects.toThrow("trusted person event");
    await expect(
      session.runEdit((commit) => commit(edit("Programmatic"), "Programmatic"), {
        source: "programmatic",
      }),
    ).rejects.toThrow("trusted person event");
    await session.runEdit((commit) => commit(edit("Human name"), "Human rename"), {
      event: personEvent("click"),
    });
    expect(humanCommit).toHaveBeenCalledOnce();
    humanCommit.mockClear();
    session.decide(true, personEvent("click"));
    await waitFor(() => {
      const settled = responses.find(
        (response) =>
          "kind" in response &&
          response.kind === "act-settled" &&
          response.actId === confirmation.actId,
      );
      assert.ok(settled && "kind" in settled && settled.kind === "act-settled");
      expect(settled.decision).toBe("confirmed");
      expect(settled.completedSteps).toBe(1);
      expect(settled.requests?.map(({ command }) => command)).toEqual([
        { ...edit("Confirmed name"), summary: "Confirmed rename" },
      ]);
    });
    await waitFor(() => expect(store.read().control).toBe("idle"));

    const canceled = start([{ ref: "Late rename", action: "press" }]);
    await waitFor(() => expect(lateStarted).toHaveBeenCalledOnce());
    const second = start([{ ref: "Rename from button", action: "press" }]);
    await waitFor(() => {
      const reply = responses.find(
        (item) => "requestId" in item && item.requestId === second.requestId,
      );
      assert.ok(reply && "outcome" in reply && !reply.outcome.ok);
      expect(reply.outcome.message).toContain("Another workshop action");
    });
    expect(session.isAgentExecuting()).toBe(true);
    document.body.dispatchEvent(personEvent("keydown"));
    await waitFor(() => {
      const reply = responses.find(
        (item) => "requestId" in item && item.requestId === canceled.requestId,
      );
      assert.ok(reply && "outcome" in reply && !reply.outcome.ok);
      expect(reply.outcome.message).toContain("The person took control");
    });
    expect(store.read().control).toBe("person");
    queued.late.resolve();
    await waitFor(() =>
      expect(warn).toHaveBeenCalledWith("Dropped a late workshop edit: Late rename"),
    );
    expect(humanCommit).not.toHaveBeenCalled();
  } finally {
    warn.mockRestore();
    session.dispose();
    cleanup();
  }
});

test("an accepted confirmation reply survives the request deadline and SDK timeout", async () => {
  vi.useFakeTimers();
  const { session, start, responses, personEvent, confirm } = await sessionFixture();
  const picked = vi.fn();
  try {
    render(
      <ActionButton data-agent-confirm="Proceed?" onClick={picked}>
        Review action
      </ActionButton>,
    );
    const job = start([{ ref: "Review action", action: "press" }]);
    await vi.advanceTimersByTimeAsync(2_000);
    const reply = responses.find((item) => "requestId" in item && item.requestId === job.requestId);
    assert.ok(
      reply && "outcome" in reply && reply.outcome.ok && reply.outcome.value.kind === "act",
    );
    expect(reply.outcome.value.status).toBe("waiting-for-person");
    confirm(job.actId, "Proceed?");
    await vi.advanceTimersByTimeAsync(6 * 60_000);
    expect(responses.some((item) => "kind" in item && item.kind === "act-settled")).toBe(false);
    expect(picked).not.toHaveBeenCalled();
    session.decide(true, personEvent("click"));
    await vi.advanceTimersByTimeAsync(2_000);
    expect(picked).toHaveBeenCalledOnce();
    const settled = responses.find((item) => "kind" in item && item.kind === "act-settled");
    assert.ok(
      settled && "kind" in settled && settled.kind === "act-settled",
      JSON.stringify(responses),
    );
    expect(settled.decision).toBe("confirmed");
  } finally {
    session.dispose();
    cleanup();
    vi.useRealTimers();
  }
});

test("taking control before approving does not let a synthetic edit impersonate the person", async () => {
  vi.useFakeTimers();
  const { session, store, start, responses, personEvent, confirm, humanCommit } =
    await sessionFixture();
  const attempted = vi.fn();
  try {
    render(
      <ActionButton
        data-agent-confirm="Proceed?"
        onClick={() => {
          attempted();
          void session.runEdit((commit) => commit({ type: "edit", ops: [] }, "Synthetic edit"), {
            event: new Event("click"),
          });
          void session.runEdit((commit) => commit({ type: "edit", ops: [] }, "Trusted edit"), {
            event: personEvent("click"),
          });
        }}
      >
        Review panel edit
      </ActionButton>,
    );
    const job = start([{ ref: "Review panel edit", action: "press" }]);
    await vi.advanceTimersByTimeAsync(200);
    expect(responses.some((item) => "requestId" in item && item.requestId === job.requestId)).toBe(
      true,
    );
    confirm(job.actId, "Proceed?");
    document.dispatchEvent(personEvent("wheel"));
    expect(store.read().control).toBe("person");
    session.decide(true, personEvent("click"));
    await vi.advanceTimersByTimeAsync(200);
    expect(attempted).toHaveBeenCalledOnce();
    expect(humanCommit).toHaveBeenCalledOnce();
    expect(humanCommit).toHaveBeenCalledWith(
      { type: "edit", ops: [] },
      "Trusted edit",
      expect.anything(),
      expect.anything(),
    );
    expect(
      responses.some(
        (item) => "kind" in item && item.kind === "act-settled" && item.decision === "confirmed",
      ),
    ).toBe(true);
  } finally {
    session.dispose();
    cleanup();
    vi.useRealTimers();
  }
});

test("trusted pointer hold keeps control past the quiet period and refuses viewport actions", async () => {
  vi.useFakeTimers();
  const { session, store, start, responses, personEvent } = await sessionFixture();
  try {
    render(<div id="viewport" />);
    const viewport = document.querySelector("#viewport");
    const down = personEvent("pointerdown");
    Object.defineProperty(down, "pointerId", { value: 7 });
    viewport?.dispatchEvent(down);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(store.read().control).toBe("person");
    const action = vi.fn(() => "Moved");
    await expect(session.runViewportAction(action)).rejects.toThrow("person is driving");
    const job = start([{ ref: "Viewport", action: "focus" }]);
    await vi.advanceTimersByTimeAsync(10);
    expect(responses).toContainEqual(
      expect.objectContaining({
        requestId: job.requestId,
        outcome: { ok: false, message: "The person is driving the workshop." },
      }),
    );
    expect(action).not.toHaveBeenCalled();
    const up = personEvent("pointerup");
    Object.defineProperty(up, "pointerId", { value: 7 });
    viewport?.dispatchEvent(up);
    await vi.advanceTimersByTimeAsync(1_499);
    expect(store.read().control).toBe("person");
    await vi.advanceTimersByTimeAsync(1);
    expect(store.read().control).toBe("idle");
  } finally {
    session.dispose();
    cleanup();
    vi.useRealTimers();
  }
});

test("the act waits for the viewport work before reporting step progress", async () => {
  const { session, start, responses } = await sessionFixture();
  let finish = (label: string) => {
    void label;
  };
  const motion = new Promise<string>((resolve) => {
    finish = resolve;
  });
  const entered = vi.fn();
  try {
    render(
      <ActionButton
        onClick={() => {
          void session.runViewportAction(() => {
            entered();
            return motion;
          });
        }}
      >
        Turn camera
      </ActionButton>,
    );
    const job = start([{ ref: "Turn camera", action: "press" }]);
    await waitFor(() => expect(entered).toHaveBeenCalledOnce());
    expect(responses.some((item) => "kind" in item && item.kind === "act-progress")).toBe(false);
    finish("Turned camera to Side");
    await waitFor(() => {
      const progress = responses.find((item) => "kind" in item && item.kind === "act-progress");
      assert.ok(progress && "kind" in progress && progress.kind === "act-progress");
      expect(progress.actId).toBe(job.actId);
      expect(progress.activity?.label).toBe("Turned camera to Side");
    });
  } finally {
    session.dispose();
    cleanup();
  }
});

test("a pin step returns its viewport result text", async () => {
  const { Root: Viewport } = createParts(viewportPrimitive, { root: "div" });
  const { session, start, responses } = await sessionFixture();
  try {
    render(
      <Viewport
        aria-label="Viewport"
        available
        perform={() => session.runViewportAction(() => "Pinned a note on Left upper arm")}
      />,
    );
    const job = start([{ ref: "Viewport", action: "pin", args: ["p-arm", [0, 0, 0], "Gap"] }]);
    await waitFor(() => {
      const reply = responses.find(
        (entry) => "requestId" in entry && entry.requestId === job.requestId,
      );
      assert.ok(
        reply && "outcome" in reply && reply.outcome.ok && reply.outcome.value.kind === "act",
      );
      expect(reply.outcome.value.result).toMatchObject({
        steps: [{ result: "Pinned a note on Left upper arm" }],
      });
    });
  } finally {
    session.dispose();
    cleanup();
  }
});

test("takeover settles the viewport callback without an unhandled rejection", async () => {
  const { session, start, personEvent } = await sessionFixture();
  let pending: Promise<void> | undefined;
  try {
    render(
      <ActionButton
        onClick={() => {
          pending = session.runViewportAction(
            ({ signal }) =>
              new Promise<string>((_resolve, reject) => {
                signal.addEventListener("abort", () => reject(signal.reason), { once: true });
              }),
          );
        }}
      >
        Orbit
      </ActionButton>,
    );
    start([{ ref: "Orbit", action: "press" }]);
    await waitFor(() => expect(pending).toBeInstanceOf(Promise));
    document.dispatchEvent(personEvent("wheel"));
    await pending;
  } finally {
    session.dispose();
    cleanup();
  }
});

test("an agent rename stays in the amber draft diff and never becomes editable person text", async () => {
  const { session, store, start, responses, humanCommit, personEvent } = await sessionFixture();
  const field = (pending: boolean) => (
    <NameEdit
      label="Mosswing"
      partId={undefined}
      disabled={false}
      pending={pending}
      session={session}
      store={store}
    />
  );
  try {
    const ui = render(<main>{field(false)}</main>);
    const job = start([{ ref: "Character name", action: "setValue", args: ["Marsh Strider"] }]);
    await waitFor(
      () => {
        const reply = responses.find(
          (item) => "requestId" in item && item.requestId === job.requestId,
        );
        assert.ok(
          reply && "outcome" in reply && reply.outcome.ok && reply.outcome.value.kind === "act",
          JSON.stringify(responses),
        );
        expect(reply.outcome.value.requests).toHaveLength(1);
        expect(reply.outcome.value.completedSteps).toBe(1);
      },
      { timeout: 5_000 },
    );
    const draft: Proposal = {
      id: "prop-name",
      version: 1,
      baseRevision: 1,
      summary: "Rename character",
      status: "draft",
      author: { kind: "agent", id: "atlas" },
      lastEditor: { kind: "agent", id: "atlas" },
      changes: [{ path: ["label"], before: "Mosswing", after: "Marsh Strider" }],
    };
    ui.rerender(
      <main>
        {field(true)}
        <DraftChanges draft={draft} document={undefined} />
      </main>,
    );
    const input = screen.getByRole<HTMLInputElement>("textbox", { name: "Character name" });
    const apply = screen.getByRole<HTMLButtonElement>("button", { name: "Apply name" });
    expect(input.value).toBe("Mosswing");
    expect(apply.disabled).toBe(true);
    expect(screen.getByText("Marsh Strider").closest("[data-state=draft]")).not.toBeNull();
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(
        input,
        "My own name",
      );
      input.dispatchEvent(personEvent("input"));
    });
    expect(input.value).toBe("My own name");
    expect(apply.disabled).toBe(true);
    apply.click();
    expect(humanCommit).not.toHaveBeenCalled();
    ui.rerender(<main>{field(false)}</main>);
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Apply name" }).disabled).toBe(
      false,
    );
    const inspect = store.read().inspect;
    assert.ok(inspect);
    store.set({ inspect: { ...inspect, proposals: [draft] } });
    expect(store.read().draftGhost).toEqual({ proposalId: draft.id, version: 1 });
    const acceptError = { proposalId: draft.id, version: 1, message: "Draft conflict" };
    store.set({ draftAcceptErrors: [acceptError] });
    store.set({ draftGhost: null });
    store.set({ inspect: { ...inspect, revision: 2, proposals: [{ ...draft }] } });
    expect(store.read().draftGhost).toBeNull();
    expect(store.read().draftAcceptErrors).toEqual([acceptError]);
    store.set({ inspect: { ...inspect, revision: 2, proposals: [{ ...draft, version: 2 }] } });
    expect(store.read().draftAcceptErrors).toEqual([]);
    store.set({ draftGhost: { proposalId: draft.id, version: 1 } });
    store.set({ inspect: { ...inspect, revision: 3, proposals: [{ ...draft, version: 2 }] } });
    expect(store.read().draftGhost).toEqual({ proposalId: draft.id, version: 1 });
    expect(
      store.showDraft({ proposalId: draft.id, version: 1 }, { kind: "human", id: "person" }),
    ).toBe(true);
    const incoming = { ...draft, id: "prop-incoming" };
    store.set({ inspect: { ...inspect, proposals: [draft, incoming] } });
    expect(store.read().waitingDraft).toEqual({ proposalId: incoming.id, version: 1 });
    store.set({ inspect: { ...inspect, proposals: [draft] } });
    expect(store.read().waitingDraft).toBeNull();
    expect(store.read().draftPreviewOwner?.kind).toBe("human");
    expect(store.showDraft({ proposalId: draft.id, version: 2 }, draft.author)).toBe(false);
    expect(store.showDraft(null, draft.author)).toBe(false);
    store.set({ inspect: { ...inspect, revision: 3, proposals: [{ ...draft, version: 3 }] } });
    expect(store.read().waitingDraft).toEqual({ proposalId: draft.id, version: 3 });
    expect(store.read().draftGhost).toEqual({ proposalId: draft.id, version: 1 });
    store.closePersonDraftPreview();
    expect(store.read().waitingDraft).toBeNull();
    expect(store.read().draftGhost).toEqual({ proposalId: draft.id, version: 3 });
    const live = store.read().session;
    assert.ok(live);
    store.set({
      session: {
        ...live,
        participants: [
          { actor: draft.author, status: "ready", lastActiveAt: 0, focusPartId: null },
        ],
      },
    });
    store.showDraft({ proposalId: draft.id, version: 1 }, { kind: "human", id: "person" });
    store.showDraft({ proposalId: draft.id, version: 3 }, draft.author);
    expect(store.read().waitingDraft?.version).toBe(3);
    store.set({ session: { ...live, participants: [] } });
    expect(store.read().waitingDraft).toBeNull();
    expect(store.read().draftGhost).toEqual({ proposalId: draft.id, version: 1 });
    store.set({ inspect: { ...inspect, proposals: [draft, incoming] } });
    expect(store.read().waitingDraft).toEqual({ proposalId: incoming.id, version: 1 });
    store.set({
      inspect: { ...inspect, proposals: [{ ...draft, status: "discarded" }, incoming] },
    });
    expect(store.read().waitingDraft).toBeNull();
    expect(store.read().draftGhost).toEqual({ proposalId: incoming.id, version: 1 });
  } finally {
    session.dispose();
    cleanup();
  }
});

test.each(["visible", "hidden"])("two agent steps settle promptly in a %s window", async (mode) => {
  const { session, store, start, responses, humanCommit } = await sessionFixture();
  let frameId = 0;
  const frame =
    mode === "hidden"
      ? vi.spyOn(globalThis, "requestAnimationFrame").mockImplementation(() => ++frameId)
      : undefined;
  const visibility = vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  const pressed = vi.fn();
  try {
    render(
      <>
        <NameEdit
          label="Mosswing"
          partId={undefined}
          disabled={false}
          pending={false}
          session={session}
          store={store}
        />
        <ActionButton onClick={pressed}>Inspect next</ActionButton>
      </>,
    );
    const started = performance.now();
    const job = start([
      { ref: "Character name", action: "setValue", args: ["Nightwing"] },
      { ref: "Inspect next", action: "press" },
    ]);
    await waitFor(
      () => {
        const response = responses.find(
          (item) => "requestId" in item && item.requestId === job.requestId,
        );
        assert.ok(
          response &&
            "outcome" in response &&
            response.outcome.ok &&
            response.outcome.value.kind === "act",
          JSON.stringify({ responses, frameId, pressed: pressed.mock.calls.length }),
        );
        expect(response.outcome.value.completedSteps).toBe(2);
        const { result } = response.outcome.value;
        assert.ok(isJsonObject(result) && isJsonObject(result["values"]));
        expect(Object.values(result["values"])).toContain("Nightwing");
        expect(response.outcome.value.requests.map(({ command }) => command)).toEqual([
          {
            type: "edit",
            summary: "Rename character",
            ops: [{ op: "document.label", label: "Nightwing" }],
          },
        ]);
      },
      { timeout: 500 },
    );
    expect(performance.now() - started).toBeLessThan(500);
    expect(pressed).toHaveBeenCalledOnce();
    expect(screen.getByRole<HTMLInputElement>("textbox", { name: "Character name" }).value).toBe(
      "Mosswing",
    );
    expect(humanCommit).not.toHaveBeenCalled();
  } finally {
    visibility.mockRestore();
    frame?.mockRestore();
    session.dispose();
    cleanup();
  }
});

test("registration replies to a buffered job for another window", async () => {
  const { session, request, responses } = await sessionFixture();
  try {
    const connecting = session.connect();
    const job = {
      kind: "read",
      windowId: crypto.randomUUID(),
      requestId: crypto.randomUUID(),
      actor: { kind: "agent", id: "atlas" },
      deadline: Date.now() + 45_000,
      captureLongEdge: sessionCaptureLongEdge,
      capture: false,
    } as const;
    request(job);
    await connecting;
    expect(responses).toContainEqual({
      windowId: job.windowId,
      requestId: job.requestId,
      outcome: { ok: false, message: "The workshop window changed before this request could run." },
    });
  } finally {
    session.dispose();
  }
});

test("registries preserve the first ID and reject a fourth deck move or a second primary", () => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  const commands = createCommandRegistry();
  const panels = createPanelRegistry();
  const move = (id: string, primary = false): WindowCommand => ({
    id,
    label: id,
    category: "Shape",
    description: "Perform a test edit.",
    home: "Draft",
    exposure: "look",
    tier: 1,
    stage: "draft",
    deck: { order: 1, primary },
    run: () => {},
  });
  const component = () => null;
  try {
    const cleanMoves = commands.register([move("one", true), move("two"), move("three")]);
    const cleanPanel = panels.register([{ id: "foot", slot: "tool", component }]);
    const cleanRejected = commands.register([move("one"), move("four")]);
    const cleanDuplicate = panels.register([{ id: "foot", slot: "outliner", component }]);
    cleanRejected();
    cleanDuplicate();
    expect(commands.read().map(({ id }) => id)).toEqual(["one", "two", "three"]);
    expect(panels.read()).toEqual([{ id: "foot", slot: "tool", component }]);
    cleanMoves();
    commands.register([move("one", true), move("second-primary", true)]);
    expect(commands.read().map(({ id }) => id)).toEqual(["one"]);
    cleanPanel();
    expect(panels.read()).toEqual([]);
    expect(warn).toHaveBeenCalledTimes(4);
  } finally {
    warn.mockRestore();
  }
});

test("an agent's accept, undo and policy buttons become act requests like any edit", async () => {
  const { session, start, responses, humanCommit } = await sessionFixture();
  const decisions = [
    { type: "proposal.accept", proposalId: "prop-1", version: 1 },
    { type: "undo", target: 2 },
    { type: "policy.set", agentDirectEdit: true },
  ] as const;
  try {
    render(
      <main>
        {decisions.map((command) => (
          <ActionButton
            key={command.type}
            onClick={(e) => {
              void session.runEdit((commit) => commit({ ...command }, command.type), {
                event: e.nativeEvent,
              });
            }}
          >
            {`Run ${command.type}`}
          </ActionButton>
        ))}
      </main>,
    );
    const job = start(decisions.map(({ type }) => ({ ref: `Run ${type}`, action: "press" })));
    await waitFor(() => {
      const reply = responses.find(
        (response) => "requestId" in response && response.requestId === job.requestId,
      );
      assert.ok(
        reply && "outcome" in reply && reply.outcome.ok && reply.outcome.value.kind === "act",
        JSON.stringify(reply),
      );
      expect(reply.outcome.value.status).toBe("completed");
      expect(reply.outcome.value.requests.map(({ command }) => command)).toEqual(
        decisions.map((command) => ({ ...command })),
      );
    });
    expect(humanCommit).not.toHaveBeenCalled();
  } finally {
    cleanup();
    session.dispose();
  }
});
