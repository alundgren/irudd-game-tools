import { mountShape } from "../../src/renderer/panels/shape.js";
import { ShapeSection } from "../../src/renderer/panels/core-registration.js";
import { resolve } from "node:path";
import { existsSync, readFileSync } from "node:fs";
import { useSyncExternalStore, type ReactNode } from "react";
import { createAgent } from "@ui-sdk/react/agent";
import { CharacterDocument, Command, createRegistry, familyFeatures } from "@irudd/document";
import { MotionPreview } from "@irudd/character";
import { EditorViewport } from "../../src/renderer/viewport.js";
import { createCoreChoices } from "../../src/renderer/panels/core-choices.js";
import { WorkshopPanelContext } from "../../src/renderer/workshop-context.js";
import type { Editor } from "../../src/renderer/editor.js";
import { Launchpad } from "../../src/renderer/panels/core-start.js";
import {
  Outliner,
  PartBuild,
  PartNudge,
  PartTransform,
} from "../../src/renderer/panels/core-parts.js";
import { SurfacePanel } from "../../src/renderer/panels/core-surface.js";
import { createMotionControls } from "../../src/renderer/panels/motion-controls.js";
import { MotionClips, MotionTransport, SavePose } from "../../src/renderer/panels/motion.js";
import { workshopCommands } from "../../src/renderer/workshop-commands.js";
import assert from "node:assert/strict";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { decodeWith, DocumentId, type Proposal } from "@irudd/document";
import { expect, test, vi } from "vite-plus/test";
import {
  sessionCaptureLongEdge,
  type SessionEvent,
  type SessionRequest,
  type SessionResponse,
  type SessionState,
} from "@irudd/workshop/wire";
import { ActionButton, TextField } from "../../src/renderer/ui/controls.js";
import { createWindowSession } from "../../src/renderer/window-session.js";
import { DraftChanges, NameEdit } from "../../src/renderer/draft-fields.js";
import { createWindowStore } from "../../src/renderer/window-state.js";
import { createCommandRegistry, type WindowCommand } from "../../src/renderer/commands.js";
import { createPanelRegistry } from "../../src/renderer/panel-registry.js";
import { captureViewportFrame } from "../../src/renderer/viewport-capture.js";

async function fixture(document?: CharacterDocument) {
  const windowId = crypto.randomUUID();
  const id = decodeWith(DocumentId, "doc-test");
  if (!id.ok) throw new Error("The fixture needs a valid document ID.");
  const stamp = { documentId: document?.id ?? id.value, revision: 1 };
  const actor = { kind: "agent", id: "atlas", name: "Atlas" } as const;
  const store = createWindowStore();
  store.set({
    document,
    documentId: stamp.documentId,
    inspect: {
      ...stamp,
      document: document ?? {
        format: "irudd.character",
        version: 1,
        id: stamp.documentId,
        label: "Mosswing",
        parts: [],
        assets: [],
        catalog: [],
        extensions: {},
        features: {},
        poses: [],
        requires: [],
      },
      documentDigest: null,
      journal: null,
      proposals: [],
      history: [],
      access: { mode: "writable", diagnostics: [] },
      policy: { agentDirectEdit: false },
    },
  });
  const state: SessionState = {
    windowId,
    stamp,
    stage: "refine",
    selection: null,
    camera: null,
    tool: null,
    tab: "part",
    control: "idle",
    pendingConfirm: null,
    preview: null,
    pins: [],
    highlight: null,
    activity: [],
    participants: [],
    cursor: "00000000000000000000000000000000:1",
    driver: null,
    controlSince: null,
    quietUntil: null,
  };
  let request: (job: SessionRequest) => void = () => {};
  let event: (update: SessionEvent) => void = () => {};
  const responses: SessionResponse[] = [];
  const personEvents = new WeakSet<Event>();
  const session = createWindowSession(
    {
      sessionReady: async () => state,
      sessionPublish: async () => state,
      sessionRespond: async (response) => {
        responses.push(response);
        return true;
      },
      onSessionRequest: (handler) => {
        request = handler;
        return () => {};
      },
      onSessionEvent: (handler) => {
        event = handler;
        return () => {};
      },
    },
    store,
    (event) => personEvents.has(event),
  );
  const humanCommit = vi.fn(async () => true);
  session.setPersonCommit(humanCommit);
  await session.connect();
  const start = (steps: Extract<SessionRequest, { kind: "act" }>["act"]["steps"]) => {
    const job = {
      kind: "act",
      requestId: crypto.randomUUID(),
      actId: crypto.randomUUID(),
      windowId,
      actor,
      deadline: Date.now() + 8_000,
      captureLongEdge: sessionCaptureLongEdge,
      act: { stamp, steps },
    } as const;
    request(job);
    return job;
  };

  const personEvent = (type: string) => {
    const input = new Event(type, { bubbles: true });
    personEvents.add(input);
    return input;
  };
  const confirm = (actId: string, label: string) =>
    event({
      t: "event",
      event: "session",
      cursor: state.cursor,
      change: { kind: "state", state: { ...state, pendingConfirm: { id: actId, actor, label } } },
    });
  return {
    session,
    store,
    start,
    responses,
    humanCommit,
    personEvent,
    confirm,
    request,
    windowId,
    actor,
  };
}

test("capture reads report a scene fallback and stop on cancellation", async () => {
  const { session, store, request, responses, windowId, actor } = await fixture();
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
    read();
    await waitFor(() =>
      expect(responses.at(-1)).toMatchObject({
        outcome: { ok: true, value: { imageError: "No viewport: Start stage" } },
      }),
    );
    store.set({ stage: "refine", libraryOpen: true });
    read();
    await waitFor(() =>
      expect(responses.at(-1)).toMatchObject({
        outcome: { ok: true, value: { imageError: "No viewport: library open" } },
      }),
    );
    store.set({ libraryOpen: false });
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
  const { session, store, start, responses, humanCommit, personEvent, confirm } = await fixture();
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
        edit("Field name"),
        edit("Button name"),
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
      expect(settled.requests?.map(({ command }) => command)).toEqual([edit("Confirmed name")]);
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
  const { session, start, responses, personEvent, confirm } = await fixture();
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

test("taking control before approving does not let a synthetic legacy panel edit impersonate the person", async () => {
  vi.useFakeTimers();
  const { session, store, start, responses, personEvent, confirm, humanCommit } = await fixture();
  const attempted = vi.fn();
  try {
    render(
      <ActionButton
        data-agent-confirm="Proceed?"
        onClick={() => {
          attempted();
          void session.commitLegacy({ type: "policy.set", agentDirectEdit: true }, "Agent policy");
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
  const { session, store, start, responses, personEvent } = await fixture();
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
  const { session, start, responses } = await fixture();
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

test("takeover settles the viewport callback without an unhandled rejection", async () => {
  const { session, start, personEvent } = await fixture();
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
  const { session, store, start, responses, humanCommit, personEvent } = await fixture();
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
    store.set({ draftGhost: null });
    store.set({ inspect: { ...inspect, revision: 2, proposals: [{ ...draft }] } });
    expect(store.read().draftGhost).toBeNull();
    store.set({ inspect: { ...inspect, revision: 2, proposals: [{ ...draft, version: 2 }] } });
    store.set({ draftGhost: { proposalId: draft.id, version: 1 } });
    store.set({ inspect: { ...inspect, revision: 3, proposals: [{ ...draft, version: 2 }] } });
    expect(store.read().draftGhost).toEqual({ proposalId: draft.id, version: 1 });
  } finally {
    session.dispose();
    cleanup();
  }
});

test("a hidden window returns the draft name while animation frames are suspended", async () => {
  const { session, store, start, responses, humanCommit } = await fixture();
  const frame = vi.spyOn(window, "requestAnimationFrame").mockImplementation(() => 1);
  const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
  try {
    render(
      <NameEdit
        label="Mosswing"
        partId={undefined}
        disabled={false}
        pending={false}
        session={session}
        store={store}
      />,
    );
    const job = start([{ ref: "Character name", action: "setValue", args: ["Nightwing"] }]);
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
        );
        expect(response.outcome.value.completedSteps).toBe(1);
        expect(response.outcome.value.requests.map(({ command }) => command)).toEqual([
          {
            type: "edit",
            summary: "Rename character",
            ops: [{ op: "document.label", label: "Nightwing" }],
          },
        ]);
      },
      { timeout: 450 },
    );
    expect(screen.getByRole<HTMLInputElement>("textbox", { name: "Character name" }).value).toBe(
      "Mosswing",
    );
    expect(humanCommit).not.toHaveBeenCalled();
  } finally {
    visibility.mockRestore();
    frame.mockRestore();
    session.dispose();
    cleanup();
  }
});

test("registration replies to a buffered job for another window", async () => {
  const { session, request, responses } = await fixture();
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

function character(name: string): CharacterDocument {
  const relative = `verification/families/fixtures/${name}.json`;
  const directory = existsSync(resolve(relative)) ? "." : "../..";
  const parsed: unknown = JSON.parse(readFileSync(resolve(directory, relative), "utf8"));
  const result = decodeWith(CharacterDocument, parsed);
  assert.ok(result.ok, JSON.stringify(result));
  return result.value;
}

function viewportFixture() {
  const fixture: unknown = Object.create(EditorViewport.prototype);
  assert.ok(fixture instanceof EditorViewport);
  return fixture;
}

async function coreFixture(doc: CharacterDocument, viewport = viewportFixture()) {
  const harness = await fixture(doc);
  const { store, session, start, responses } = harness;
  const registry = createCommandRegistry();
  registry.register(workshopCommands);
  const panels = createPanelRegistry();
  const locks = new Set<string>();
  const defaultShelf = { starters: [], studies: [], rig: false };
  const unused = () => {
    throw new Error("The fixture does not provide that editor action.");
  };
  const editor: Editor = {
    ready: Promise.resolve(),
    dispose: () => {},
    acceptDraft: unused,
    discardDraft: unused,
    draftAction: unused,
    compareDraft: unused,
    setAgentPolicy: unused,
    disconnectAgent: unused,
    undo: unused,
    redo: unused,
    viewport,
    toggleHandles: unused,
    showDraftGhost: unused,
    refreshDraftGhost: unused,
    setTool: unused,
    setShapeMode: unused,
    shape: {
      render: unused,
      setMode: unused,
      getSections: () => [],
      subscribe: () => () => {},
      place: unused,
    },
    motion: createMotionControls(viewport),
    coreChoices: createCoreChoices(),
    traceContext: () => undefined,
    createTracedCharacter: unused,
    variationDirection: () => undefined,
    closePreview: unused,
    chooseCharacter: unused,
    say: () => {},
    session,
    isProtected: (id: string) => locks.has(id),
    protectPart(id: string, locked: boolean) {
      if (locked) locks.add(id);
      else locks.delete(id);
      store.set({ status: id + ":" + locked });
    },
    selectPart: (selection: string | null) => store.set({ selection }),
    humanBody: () => undefined,
    start: {
      getShelf: () => defaultShelf,
      subscribe: () => () => {},
      loadStarters: unused,
      start: unused,
      stop: () => {},
      fromPlan: unused,
    },
  };
  store.set({
    project: { directory: "fixture", label: "Fixture", mode: "host" },
    selection: doc.parts[0]?.id ?? null,
  });
  const bridge = createAgent();
  function Provider({ children }: { children: ReactNode }) {
    const state = useSyncExternalStore(store.subscribe, store.read);
    return (
      <WorkshopPanelContext.Provider value={{ state, store, registry, panels, session, editor }}>
        {children}
      </WorkshopPanelContext.Provider>
    );
  }
  async function drive(
    label: string,
    action: string,
    args?: (string | number | boolean)[],
    requests = 0,
  ) {
    const live = bridge.snapshot().filter((entry) => !entry.offPage && entry.component !== "more");
    for (const entry of live) expect(entry.label, `${entry.component} ${entry.ref}`).toBeTruthy();
    const target = live.find((entry) => entry.label === label);
    expect(target, live.map((entry) => entry.label).join(", ")).toBeDefined();
    assert.ok(target);
    const job = start([{ ref: target.ref, action, ...(args ? { args } : {}) }]);
    await waitFor(() => {
      const response = responses.find(
        (entry) => "requestId" in entry && entry.requestId === job.requestId,
      );
      assert.ok(
        response &&
          "outcome" in response &&
          response.outcome.ok &&
          response.outcome.value.kind === "act",
      );
      expect(
        response.outcome.value.completedSteps,
        JSON.stringify(response.outcome.value.result),
      ).toBe(1);
      expect(response.outcome.value.requests).toHaveLength(requests);
      for (const request of response.outcome.value.requests) {
        const command = decodeWith(Command, request.command);
        expect(command.ok, JSON.stringify(command)).toBe(true);
      }
    });
    await waitFor(() => expect(store.read().control).toBe("idle"));
    expect(harness.humanCommit).not.toHaveBeenCalled();
  }
  return {
    ...harness,
    editor,
    render: (child: ReactNode) => render(<Provider>{child}</Provider>),
    drive,
  };
}

test("Start and Part controls are named and return draft requests for character edits", async () => {
  const doc = character("arched-glider");
  const core = await coreFixture(doc);
  try {
    const launch = core.render(<Launchpad />);
    await core.drive("Choose Figure", "press");
    await core.drive("Figure form", "setValue", ["Humanoid"]);
    await core.drive("Starting seed", "setValue", [27]);
    await core.drive("Create figure", "press", undefined, 1);
    await core.drive("Choose Creature", "press");
    await core.drive("Creature family", "setValue", ["glider"]);
    await core.drive("Biome", "setValue", ["reef"]);
    await core.drive("Colour range", "setValue", ["Natural"]);
    await core.drive("Create creature", "press", undefined, 1);
    launch.unmount();

    const part = doc.parts.find(({ parent }) => parent !== null);
    assert.ok(part);
    const outliner = core.render(<Outliner />);
    await core.drive(`Select ${part.label}`, "press");
    expect(core.store.read().selection).toBe(part.id);
    await core.drive(`Protect ${part.label}`, "press");
    outliner.unmount();

    const panels = core.render(<PartBuild />);
    await core.drive("New part shape", "setValue", ["sweep"]);
    for (const action of ["Add part", "Mirror branch", "Duplicate branch", "Remove branch"])
      await core.drive(action, "press", undefined, 1);
    panels.unmount();

    const nudge = core.render(<PartNudge />);
    await core.drive("Small reroll", "press");
    await core.drive("Reset nudge", "press");
    await core.drive("Nudge operation", "setValue", ["Move (cm)"]);
    await core.drive("Nudge axis", "setValue", ["Z"]);
    await core.drive("Nudge amount", "setValue", [7]);
    await core.drive("Apply nudge", "press", undefined, 1);
    nudge.unmount();

    core.render(<PartTransform />);
    for (const axis of ["X", "Y", "Z"]) {
      await core.drive(`Position ${axis}`, "setValue", [0.15]);
      await core.drive(`Turn ${axis}`, "setValue", [30]);
      await core.drive(`Size ${axis}`, "setValue", [0.22]);
    }
    await core.drive("Part colour", "setValue", ["#223344"]);
    await core.drive("Apply transform", "press", undefined, 1);
  } finally {
    core.session.dispose();
    cleanup();
  }
}, 15_000);

test("surface materials and markings on a figure draft through the bridge", async () => {
  const core = await coreFixture(character("figure-42"));
  try {
    core.render(<SurfacePanel group="surface" />);
    await core.drive("Material and roles", "setOpen", [true]);
    await core.drive("Part colour", "setValue", ["#416c81"]);
    await core.drive("Surface finish", "setValue", ["metal"]);
    await core.drive("Clothing region", "setValue", ["accessory"]);
    await core.drive("Movement role", "setValue", ["head"]);
    await core.drive("Apply material", "press", undefined, 1);
    await core.drive("Surface markings", "setOpen", [true]);
    await core.drive("Marking pattern", "setValue", ["Rosettes"]);
    await core.drive("Marking colour", "setValue", ["#822f4c"]);
    await core.drive("Mark spacing", "setValue", [0.3]);
    await core.drive("Coverage", "setValue", [0.7]);
    await core.drive("Mark angle", "setValue", [30]);
    await core.drive("Apply markings", "press", undefined, 1);
    await core.drive("Redraw markings", "press", undefined, 1);
    await core.drive("Clear markings", "press", undefined, 1);
  } finally {
    core.session.dispose();
    cleanup();
  }
});

test("Shape and Scale drive the same edit operations as the workshop panels", async () => {
  const doc = character("figure-42");
  const viewport = viewportFixture();
  const canvas = document.createElement("canvas");
  Object.assign(viewport, {
    renderer: { domElement: canvas },
    setLocations: vi.fn(),
    request: vi.fn(),
    shows: () => true,
    height: () => 1.75,
  });
  const core = await coreFixture(doc, viewport);
  const originalFetch = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("[]"));
  const unused = () => {
    throw new Error("The shape fixture cannot open files.");
  };
  try {
    const ui = core.render(<div id="viewport" />);
    const shape = mountShape(
      {
        get doc() {
          return core.store.read().document;
        },
        get view() {
          return core.store.read().inspect;
        },
        get selection() {
          return core.store.read().selection;
        },
        part: (id) => doc.parts.find((part) => part.id === id),
        api: { bundledImage: unused, openCharacter: unused },
        host: { call: unused },
        showBanner: unused,
        say: () => {},
        selectPart: (part) => core.store.set({ selection: part }),
      },
      viewport,
      unused,
      () => createRegistry({ features: familyFeatures }),
      (shapeMode) => core.store.set({ shapeMode }),
      core.session,
      () => [],
      () => true,
    );
    Object.assign(core.editor, { shape });
    shape.render();
    ui.unmount();
    core.render(
      <>
        <ShapeSection name="Shape" />
        <ShapeSection name="World scale" />
      </>,
    );
    await core.drive("Shape mode", "setValue", ["Build"]);
    await core.drive("Build multiplier", "setValue", [1.25]);
    await core.drive("Shape build", "press", undefined, 1);
    await core.drive("Target height (m)", "setValue", [2.1]);
    await core.drive("Set height", "press", undefined, 1);
  } finally {
    originalFetch.mockRestore();
    core.session.dispose();
    cleanup();
  }
});

test("Test transport operates through the session without committing a person edit", async () => {
  const doc = character("human-42");
  const preview: unknown = Object.create(MotionPreview.prototype);
  assert.ok(preview instanceof MotionPreview);
  const seek = vi.fn((time: number) => {
    preview.time = time;
  });
  Object.assign(preview, {
    clips: [{ name: "Walk" }],
    select: vi.fn(),
    playing: false,
    time: 0,
    rig: { bindings: new Map() },
    posing: vi.fn(),
    capture: (name: string) => ({ name, joints: [] }),
    seek,
  });
  const viewport = viewportFixture();
  Object.assign(viewport, {
    motion: preview,
    preview: () => preview,
    shows: () => true,
    showJoints: vi.fn(),
    request: vi.fn(),
  });
  const core = await coreFixture(doc, viewport);
  core.editor.motion.sync(doc, true);
  try {
    core.render(
      <>
        <MotionClips />
        <MotionTransport />
        <SavePose />
      </>,
    );
    await core.drive("Pose or clip", "setValue", ["Walk"]);
    await core.drive("Show joints", "setChecked", [false]);
    await core.drive("Play motion", "press");
    expect(preview.playing).toBe(true);
    await core.drive("Clip time", "setValue", [0.25]);
    expect(seek).toHaveBeenCalledWith(0.25);
    await core.drive("Pose name", "setValue", ["Lifted pose"]);
    await core.drive("Save pose", "press", undefined, 1);
  } finally {
    core.session.dispose();
    cleanup();
  }
});
