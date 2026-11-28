import { mountShape } from "../../src/renderer/panels/shape.js";
import { corePanelCommands, ShapeSection } from "../../src/renderer/panels/core-registration.js";
import { resolve } from "node:path";
import { existsSync, readFileSync } from "node:fs";
import { Blob as NodeBlob } from "node:buffer";
import { useSyncExternalStore, type ReactNode } from "react";
import { createAgent } from "@ui-sdk/react/agent";
import {
  CharacterDocument,
  Command,
  createRegistry,
  emptyState,
  familyFeatures,
  figureSweep,
  figureEyes,
  figureHand,
  figureGroom,
  figurePiece,
  outfitWear,
  figurePlateSite,
  humanCorrections,
  isJsonObject,
  memoryEnvironment,
  reduce,
  type GeneratorDefinition,
  type Json,
} from "@irudd/document";
import {
  addDetail,
  armChains,
  buildCharacter,
  clayMaterials,
  MotionPreview,
  PoseSession,
  type PoseChoice,
} from "@irudd/character";
import { creatureGenerator, randomCreature } from "@irudd/character/creature";
import {
  humanAdultGenerator,
  loadHumanPacks,
  postureStyleNames,
  seededHumanAdult,
} from "@irudd/character/human";
import {
  cameraPresets,
  EditorViewport,
  type CameraAngle,
  type DisplayMode,
} from "../../src/renderer/viewport.js";
import { createCoreChoices } from "../../src/renderer/panels/core-choices.js";
import { WorkshopPanelContext } from "../../src/renderer/workshop-context.js";
import type { Editor } from "../../src/renderer/editor.js";
import { Launchpad } from "../../src/renderer/panels/core-start.js";
import {
  Outliner,
  PartBuild,
  PartCommandButton,
  PartNudge,
  PartTransform,
  SelectionActions,
  partCommands,
} from "../../src/renderer/panels/core-parts.js";
import { SurfacePanel } from "../../src/renderer/panels/core-surface.js";
import { createMotionControls } from "../../src/renderer/panels/motion-controls.js";
import {
  MotionClips,
  MotionFace,
  MotionTransport,
  PoseArms,
  PoseJoints,
  SavePose,
} from "../../src/renderer/panels/motion.js";
import { PostureFields } from "../../src/renderer/panels/posture.js";
import { WorkshopViewport } from "../../src/renderer/workshop-viewport.js";
import * as desktopEditor from "../../src/renderer/editor.js";
import { bridge as desktopBridge, workshop } from "../../src/renderer/bridge.js";
import { TraceTools } from "../../src/renderer/panels/trace-workbench.js";
import { createArtwork } from "../../src/renderer/art.js";
import { createProposalReview } from "../../src/renderer/panels/proposals.js";
import { createVariation } from "../../src/renderer/panels/variation.js";
import type { PanelContext } from "../../src/renderer/panels/context.js";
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
import {
  createCommandRegistry,
  runCommand,
  type WindowCommand,
} from "../../src/renderer/commands.js";
import { collaborationCommands } from "../../src/renderer/panels/collaboration-commands.js";
import { personHistory } from "../../src/renderer/panels/person-history.js";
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

test("the trusted Ctrl+Z command commits the person's undo while an agent step is in flight", async () => {
  const { session, store, start, responses, personEvent, humanCommit } = await fixture();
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
  const applyUndo = (event?: Event) =>
    undo(
      false,
      [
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
      ],
      event,
    );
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
    );
  } finally {
    release();
    cleanup();
    session.dispose();
  }
});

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

test.each(["visible", "hidden"])("two agent steps settle promptly in a %s window", async (mode) => {
  const { session, store, start, responses, humanCommit } = await fixture();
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

let loadedBody: Awaited<ReturnType<typeof loadHumanPacks>> | undefined;
async function adultBody() {
  if (loadedBody) return loadedBody;
  const relative = "packages/character/assets/human";
  const directory = resolve(existsSync(relative) ? "." : "../..", relative);
  vi.stubGlobal("Blob", NodeBlob);
  try {
    loadedBody = await loadHumanPacks((file) => readFileSync(resolve(directory, file)));
    return loadedBody;
  } finally {
    vi.unstubAllGlobals();
  }
}

function generatedCharacter(
  documentId: CharacterDocument["id"],
  generator: GeneratorDefinition,
  params: Json,
) {
  const { state, outcome } = reduce(
    emptyState(documentId),
    {
      format: "irudd.command",
      version: 1,
      requestId: "req-core-starter",
      documentId,
      actor: { kind: "human", id: "tester" },
      expectedRevision: 0,
      command: {
        type: "document.generate",
        label: "Seeded fixture",
        generator: generator.id,
        version: generator.version,
        params,
      },
    },
    memoryEnvironment(createRegistry({ features: familyFeatures, generators: [generator] })),
  );
  assert.ok(state.document, JSON.stringify(outcome));
  return state.document;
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
  registry.register(partCommands);
  registry.register(corePanelCommands);
  const panels = createPanelRegistry();
  const locks = new Set<string>();
  const defaultShelf = { starters: [], studies: [], rig: false };
  const unused = () => {
    throw new Error("The fixture does not provide that editor action.");
  };
  vi.stubGlobal("workshop", {
    app: unused,
    projectState: unused,
    call: unused,
    onCommit: unused,
    onSteer: unused,
    onArt: unused,
    library: unused,
    saveExport: unused,
    sessionReady: unused,
    sessionPublish: unused,
    sessionRespond: unused,
    captureViewport: unused,
    onSessionEvent: unused,
    onSessionRequest: unused,
  });
  const api = desktopBridge();
  vi.unstubAllGlobals();
  const host = { call: unused };
  const context: PanelContext = {
    api,
    host,
    doc,
    documentId: doc.id,
    project: store.read().project,
    view: store.read().inspect,
    humanBody: undefined,
    selection: null,
    part: (id) => doc.parts.find((entry) => entry.id === id),
    selectPart: unused,
    rename: unused,
    commit: unused,
    say: unused,
    showBanner: unused,
  };
  const documentRegistry = () => createRegistry({ features: familyFeatures });
  const editor: Editor = {
    ready: Promise.resolve(),
    dispose: () => {},
    proposals: createProposalReview(context, {
      guide: unused,
      reference: unused,
      thumbnail: unused,
      createCopy: unused,
      protectedParts: () => [],
      inspect: unused,
      enrich: (brief) => brief,
      selectedAgent: () => "",
      originalBrief: () => undefined,
      registry: documentRegistry,
      displayDocument: unused,
      showHead: unused,
    }),
    artwork: createArtwork({
      enrich: (brief) => brief,
      onRequests: () => {},
      api,
      host,
      current: () => undefined,
      locks: () => locks,
      measured: unused,
      capture: unused,
      picture: unused,
    }),
    variation: createVariation(context, () => {}),
    variationBrief: unused,
    host,
    peekDraft: unused,
    exportGlb: unused,
    saveCharacter: unused,
    openCharacter: unused,
    documentRegistry,
    undoRevision: unused,
    restoreRevision: unused,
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
      <WorkshopPanelContext.Provider
        value={{ state, store, registry, panels, session, editor, api }}
      >
        {children}
      </WorkshopPanelContext.Provider>
    );
  }
  function liveControls() {
    const live = bridge.snapshot().filter((entry) => !entry.offPage && entry.component !== "more");
    for (const entry of live) expect(entry.label, `${entry.component} ${entry.ref}`).toBeTruthy();
    return live;
  }
  async function driveAct(steps: NonNullable<Parameters<typeof start>[0]>, requests: number) {
    const job = start(steps);
    let captured: readonly { command: unknown }[] = [];
    await waitFor(
      () => {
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
        ).toBe(steps.length);
        expect(response.outcome.value.requests).toHaveLength(requests);
        captured = response.outcome.value.requests;
        for (const request of captured) expect(decodeWith(Command, request.command).ok).toBe(true);
      },
      { interval: 10, timeout: Math.max(1000, steps.length * 250) },
    );
    await waitFor(() => expect(store.read().control).toBe("idle"), { interval: 10 });
    expect(harness.humanCommit).not.toHaveBeenCalled();
    return captured;
  }
  async function drive(
    label: string,
    action: string,
    args?: (string | number | boolean)[],
    requests = 0,
  ) {
    const live = liveControls();
    const target = live.find((entry) => entry.label === label);
    expect(target, live.map((entry) => entry.label).join(", ")).toBeDefined();
    assert.ok(target);
    return driveAct([{ ref: target.ref, action, ...(args ? { args } : {}) }], requests);
  }
  return {
    ...harness,
    editor,
    api,
    context,
    registry,
    render: (child: ReactNode) => render(<Provider>{child}</Provider>),
    drive,
    driveAct,
  };
}

test("Start form choices and Create return draft requests", async () => {
  const doc = character("arched-glider");
  const core = await coreFixture(doc);
  try {
    const body = await adultBody();
    vi.spyOn(core.editor, "humanBody").mockReturnValue(body);
    const launch = core.render(<Launchpad />);
    await core.driveAct(
      [
        { ref: "Choose Figure", action: "press" },
        { ref: "Figure form", action: "setValue", args: ["Humanoid"] },
        { ref: "Figure archetype", action: "setValue", args: ["female"] },
        { ref: "Starting seed", action: "setValue", args: [27] },
        { ref: "Create figure", action: "press" },
      ],
      1,
    );
    await core.driveAct(
      [
        { ref: "Choose Human", action: "press" },
        { ref: "Adult archetype", action: "setValue", args: ["neutral"] },
        { ref: "Adult colour range", action: "setValue", args: ["Natural"] },
        { ref: "Create human", action: "press" },
      ],
      1,
    );
    await core.driveAct(
      [
        { ref: "Choose Creature", action: "press" },
        { ref: "Creature family", action: "setValue", args: ["glider"] },
        { ref: "Biome", action: "setValue", args: ["reef"] },
        { ref: "Colour range", action: "setValue", args: ["Natural"] },
        { ref: "Create creature", action: "press" },
      ],
      1,
    );
    launch.unmount();
  } finally {
    core.session.dispose();
    cleanup();
  }
}, 12_000);

test("Part controls and the Tree route selection and edits through the session", async () => {
  const doc = character("arched-glider");
  const core = await coreFixture(doc);
  try {
    const part = doc.parts.find(({ parent }) => parent !== null);
    assert.ok(part);
    const outliner = core.render(<Outliner />);
    await core.drive("Parts", "setValue", [part.id]);
    expect(core.store.read().selection).toBe(part.id);
    await core.drive("Outliner branch actions", "press");
    await core.drive("Outliner branch actions", "press", ["Keep shape in AI edits"]);
    expect(core.editor.isProtected(part.id)).toBe(true);
    const row = screen.getByRole("treeitem", { name: part.label });
    expect(row.getAttribute("aria-selected")).toBe("true");
    expect(row.querySelector("button")?.tabIndex).toBe(-1);
    outliner.unmount();

    const chip = core.render(<SelectionActions />);
    await core.drive("Open nudge controls", "press");
    expect(
      screen.getByRole("button", { name: "Keep shape" }).hasAttribute("data-agent-hidden"),
    ).toBe(true);
    for (const [label, requests] of [
      ["Add a part", 0],
      ["Mirror branch", 1],
      ["Duplicate branch", 1],
      ["Remove branch", 1],
      ["Seat or release", 0],
      ["Choose a graft source", 0],
      ["Pin selection", 0],
    ] as const) {
      await core.driveAct(
        [
          { ref: "Selected part actions", action: "setOpen", args: [true] },
          { ref: "Selected part actions", action: "press", args: [label] },
        ],
        requests,
      );
    }
    expect(core.store.read().viewportPins[0]?.author.kind).toBe("agent");
    chip.unmount();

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
    await core.drive("Apply transform", "press", undefined, 1);
  } finally {
    core.session.dispose();
    cleanup();
  }
}, 14_000);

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
    await core.drive("Shared skin", "setOpen", [true]);
    await core.drive("Skin tint", "setValue", ["#946755"]);
    await core.drive("Blend softness (mm)", "setValue", [22]);
    await core.drive("Skin texture", "setValue", ["scales"]);
    await core.drive("Join body surfaces", "press", undefined, 1);
    await core.drive("Join shared skin", "press", undefined, 1);
  } finally {
    core.session.dispose();
    cleanup();
  }
}, 12_000);

test("deck and selection commands draft on a generated creature", async () => {
  const doc = generatedCharacter(
    character("creature-42").id,
    creatureGenerator,
    randomCreature(42, "glider", "Natural", "reef"),
  );
  const core = await coreFixture(doc);
  try {
    core.store.switchStage("draft");
    core.render(
      <>
        {core.registry
          .read()
          .flatMap((command) =>
            ["start-new", "shuffle", "generate-coat"].includes(command.id)
              ? [<PartCommandButton key={command.id} command={command} />]
              : [],
          )}
        <SelectionActions />
      </>,
    );
    await core.drive("Shuffle body", "press", undefined, 1);
    await core.drive("Generate coat", "press", undefined, 1);
    await core.drive("Selected part actions", "press");
    await core.drive("Selected part actions", "press", ["Shuffle selected region"], 1);
    await core.drive("New character", "press");
    expect(core.store.read().stage).toBe("start");
  } finally {
    core.session.dispose();
    cleanup();
  }
});

test("the Start shelf opens examples and studies only from person input", async () => {
  const core = await coreFixture(character("figure-42"));
  const start = vi.spyOn(core.editor.start, "start").mockResolvedValue(true);
  vi.spyOn(core.editor.start, "getShelf").mockReturnValue({
    starters: [
      {
        id: "shore-figure",
        label: "Shore Figure",
        kind: "form",
        generator: null,
        description: "A geometric figure for editing.",
        reference: false,
        seeded: false,
        features: [],
        presets: [],
      },
    ],
    studies: [{ id: "marsh-study", starter: "marsh-study", title: "Marsh Study", angle: "Front" }],
    rig: false,
  });
  try {
    core.render(<Launchpad />);
    expect(
      createAgent()
        .snapshot()
        .some(({ label }) => label === "Open example form" || label === "Open study"),
    ).toBe(false);
    for (const label of ["Open example form", "Open study"]) {
      const button = screen.getByRole("button", { name: label });
      expect(button.querySelector("[data-workshop-lock]")).toBeNull();
      button.click();
      act(() => {
        button.dispatchEvent(core.personEvent("click"));
      });
    }
    expect(start.mock.calls).toEqual([
      ["shore-figure", undefined, undefined, undefined],
      ["marsh-study"],
    ]);
  } finally {
    core.session.dispose();
    cleanup();
  }
});

test("agent form values stay available to Apply during the act and clear before a person edit", async () => {
  const core = await coreFixture(character("figure-42"));
  try {
    core.render(<SurfacePanel group="surface" />);
    await core.drive("Surface markings", "setOpen", [true]);
    const input = screen.getByLabelText<HTMLInputElement>("Mark spacing");
    const committed = input.value;
    const requests = await core.driveAct(
      [
        { ref: "Mark spacing", action: "setValue", args: [0.37] },
        { ref: "Apply markings", action: "press" },
      ],
      1,
    );
    expect(JSON.stringify(requests)).toContain('"spacing":0.37');
    expect(input.value).toBe(committed);
    act(() => {
      screen
        .getByRole("button", { name: "Apply markings" })
        .dispatchEvent(core.personEvent("click"));
    });
    await waitFor(() => expect(core.humanCommit).toHaveBeenCalledOnce());
    expect(JSON.stringify(core.humanCommit.mock.calls)).not.toContain('"spacing":0.37');
  } finally {
    core.session.dispose();
    cleanup();
  }
});

test("fitted eyes, groom, attachments, hand and seat are agent-editable", async () => {
  const figure = character("figure-42");
  const head = figure.parts.find(({ id }) => id === "p-head");
  assert.ok(head && figurePiece.read(head.features) && figureGroom.read(head.features));
  const accessory = addDetail(head, "ellipsoid");
  const plates = character("moraine-highcrest");
  const doc = { ...figure, parts: [...figure.parts, accessory] };
  const eyes = figureEyes.read(head.features);
  assert.ok(eyes);
  const viewport = viewportFixture();
  Object.assign(viewport, { fitEyes: () => eyes, accessoryAnchor: () => [0.1, 0.2, 0.3] });
  const core = await coreFixture(doc, viewport);
  const fields = (values: ReadonlyArray<readonly [string, string | number]>) =>
    values.map(([ref, value]) => ({ ref, action: "setValue", args: [value] }));
  const press = (ref: string) => ({ ref, action: "press" });
  try {
    act(() => core.store.set({ selection: head.id }));
    const face = core.render(<SurfacePanel group="face" />);
    await core.drive("Movable eyes", "setOpen", [true]);
    await core.driveAct(
      [
        ...fields([
          ["Iris colour", "#9b7254"],
          ["Opening", 1.02],
          ["Eye width", 1.12],
          ["Spacing", 1.12],
          ["Eye lift", 0.03],
          ["Iris size", 1.15],
          ["Left across", 0.02],
          ["Right across", -0.02],
          ["Left up", 0.01],
          ["Right up", 0.01],
        ]),
        press("Fit eyes"),
        press("Fit from face paint"),
        press("Remove eyes"),
      ],
      3,
    );
    face.unmount();
    const hair = core.render(<SurfacePanel group="hair" />);
    await core.drive("Hair groom", "setOpen", [true]);
    await core.driveAct(
      [
        ...fields([
          ["Hair pattern", "Coils"],
          ["Hair colour", "#41332a"],
          ["Hair length", 0.32],
          ["Hair curl", 0.3],
          ["Gather", 0.31],
          ["Sweep", 0.2],
          ["Volume", 0.2],
          ["Parting", -0.2],
          ["Nape", 0.2],
        ]),
        press("Apply groom"),
        press("Reroll groom"),
        press("Remove groom"),
      ],
      3,
    );
    hair.unmount();
    core.render(<SurfacePanel group="fit" />);
    await core.drive("Rigid accessories", "setOpen", [true]);
    await core.driveAct(
      [
        ...fields([
          ["Pivot piece", accessory.id],
          ["Face clearance (mm)", 4],
        ]),
        { ref: `Attach ${accessory.label}`, action: "setChecked", args: [true] },
        press("Fit accessory"),
        press("Release accessory"),
      ],
      2,
    );
    const hand = figure.parts.find((part) => figureHand.read(part.features));
    assert.ok(hand);
    act(() => core.store.set({ selection: hand.id }));
    await core.drive("Hand", "setOpen", [true]);
    await core.driveAct(
      [
        ...fields([
          ["Fingers", 5],
          ["Finger curl", 0.44],
          ["Finger spread", 0.32],
        ]),
        press("Shape hand"),
      ],
      1,
    );
    const sweep = addDetail(head, "sweep");
    const palm = {
      ...sweep,
      features: { ...sweep.features, [outfitWear.id]: outfitWear.json({ role: "hand" }) },
    };
    Object.assign(viewport, {
      fitHand: () => [
        {
          op: "feature.set",
          part: palm.id,
          feature: figureHand.id,
          value: figureHand.json({ fingers: 4 }),
        },
      ],
    });
    act(() =>
      core.store.set({ document: { ...doc, parts: [...doc.parts, palm] }, selection: palm.id }),
    );
    await core.drive("Hand", "setOpen", [true]);
    await core.drive("Fit palm and fingers", "press", undefined, 1);
    const plate = plates.parts.find(({ id }) => id === "p-breast-keel-plate-1-1");
    assert.ok(plate);
    act(() => core.store.set({ document: { ...doc, parts: plates.parts }, selection: plate.id }));
    await core.drive("Seat on parent", "setOpen", [true]);
    await core.driveAct(
      [
        ...fields([
          ["Seat depth (mm)", 10],
          ["Cage face", 2],
        ]),
        press("Seat surface"),
        press("Release surface"),
      ],
      2,
    );
    const chip = core.render(<SelectionActions />);
    for (const label of ["Reroll this tip", "Release seated surface"]) {
      await core.driveAct(
        [
          { ref: "Selected part actions", action: "setOpen", args: [true] },
          { ref: "Selected part actions", action: "press", args: [label] },
        ],
        1,
      );
    }
    chip.unmount();
    const conductor = character("jointed-conductor");
    const guide = conductor.parts.find(({ id }) => id === "p-left-back-fringe");
    assert.ok(guide);
    act(() =>
      core.store.set({ document: { ...doc, parts: conductor.parts }, selection: guide.id }),
    );
    core.render(<SurfacePanel group="hair" />);
    await core.drive("Guide strands", "setOpen", [true]);
    await core.driveAct(
      [
        ...fields([
          ["Strand count", 43],
          ["Wave", 0.36],
          ["Fall", 0.35],
          ["Grey fraction", 0.18],
        ]),
        { ref: `Grow along ${guide.label}`, action: "setChecked", args: [true] },
        { ref: "Root strands", action: "setChecked", args: [false] },
        press("Grow strands"),
        press("Reroll strands"),
        press("Restore guide"),
      ],
      3,
    );
  } finally {
    core.session.dispose();
    cleanup();
  }
}, 12_000);

test("segmented arms commit carry and sleeve changes through named controls", async () => {
  const doc = character("jointed-conductor");
  const built = buildCharacter(doc, { materials: clayMaterials() });
  const arms = armChains(built);
  assert.ok(arms.length > 1);
  const viewport = viewportFixture();
  Object.assign(viewport, { arms: () => arms });
  const core = await coreFixture(doc, viewport);
  try {
    core.render(<PoseArms />);
    const arm = arms[1];
    assert.ok(arm);
    await core.driveAct(
      [
        { ref: "Segmented arm", action: "setValue", args: [arm.upper.part.id] },
        { ref: "Bend elbow", action: "press" },
        { ref: "Open elbow", action: "press" },
        { ref: "Hold carry pose", action: "setChecked", args: [!arm.upper.part.hold] },
        { ref: "Sleeve colour", action: "setValue", args: ["#617081"] },
        { ref: "Recut sleeves", action: "press" },
      ],
      4,
    );
  } finally {
    built.dispose();
    core.session.dispose();
    cleanup();
  }
}, 8_000);

test("Trace names each region technique and its contextual agent fields", async () => {
  const doc = character("feline-worker");
  const part = doc.parts.find(({ paint }) => !!paint);
  assert.ok(part?.paint);
  const core = await coreFixture(doc);
  const canvas = vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  const host = workshop({
    async call(method) {
      if (method === "recipient.list")
        return {
          ok: true,
          value: [{ agent: "atlas", name: "Atlas", availability: { state: "ready" } }],
        };
      throw new Error("This field fixture does not load an image or write files.");
    },
  });
  vi.spyOn(core.editor, "traceContext").mockReturnValue({ ...core.context, host });
  try {
    act(() => core.store.set({ selection: part.id }));
    core.render(<TraceTools />);
    await core.drive("Trace another region", "press");
    await core.driveAct(
      [
        { ref: "Registered turnaround", action: "setValue", args: [part.paint.atlas] },
        { ref: "Region name", action: "setValue", args: ["Harbour ruff"] },
        { ref: "Subject height (m)", action: "setValue", args: [1.94] },
        { ref: "Destination", action: "setValue", args: ["New character"] },
        ...["Solid hull", "Rounded loft", "Thin membrane"].map((name) => ({
          ref: "Region shape",
          action: "setValue",
          args: [name],
        })),
        { ref: "Matching edges", action: "setValue", args: ["Opposite direction"] },
        { ref: "Region shape", action: "setValue", args: ["Curved centreline"] },
        { ref: "Root radius as % of height", action: "setValue", args: [5.4] },
        { ref: "Undo point", action: "press" },
        { ref: "Clear outlines", action: "press" },
        ...[
          "Fit whole biped",
          "Build from part map",
          "Mark facial landmarks",
          "Match front and profile",
        ].map((name) => ({ ref: "Region shape", action: "setValue", args: [name] })),
        { ref: "Depth influence as % of height", action: "setValue", args: [16] },
        { ref: "Region shape", action: "setValue", args: ["Fit with agent"] },
        { ref: "Workshop agent", action: "setValue", args: ["Atlas"] },
        { ref: "Agent steering", action: "setValue", args: ["Trace the ruff with room to bend."] },
      ],
      0,
    );
    await core.drive("Close trace workbench", "press");
  } finally {
    canvas.mockRestore();
    core.session.dispose();
    cleanup();
  }
}, 9_000);

test("Display HUD changes shading, camera presets and focus through the session", async () => {
  const viewport = viewportFixture();
  let shading: DisplayMode = "studio";
  let angle: CameraAngle | null = null;
  let update = () => {};
  const setAngle = vi.fn((next: CameraAngle) => {
    angle = next;
    update();
  });
  const setDisplay = vi.fn((next: DisplayMode) => {
    shading = next;
    update();
  });
  const focus = vi.fn();
  Object.assign(viewport, {
    setAngle,
    setDisplay,
    focusSelection: focus,
    highlightPart: vi.fn(),
    setSelectionAuthor: vi.fn(),
    request: vi.fn(),
    subscribeFrame: () => () => {},
    cameraChoice: () => angle,
    sessionCamera: () => ({ shading }),
    subscribeHud: (sync: () => void) => {
      update = sync;
      return () => {};
    },
  });
  const core = await coreFixture(character("figure-42"), viewport);
  core.store.switchStage("refine");
  core.store.set({ selection: null });
  const mounted = vi.spyOn(desktopEditor, "mountEditor").mockReturnValue(core.editor);
  vi.spyOn(core.editor, "refreshDraftGhost").mockResolvedValue(undefined);
  try {
    core.render(
      <WorkshopViewport
        api={core.api}
        onEditor={() => {}}
        stageName="Refine"
        runtime={{
          editor: core.editor,
          registry: core.registry,
          session: core.session,
          state: core.store.read(),
          store: core.store,
        }}
        toolbar={null}
        overlay={null}
        commandButton={(id) => {
          const command = core.registry.read().find((entry) => entry.id === id);
          return command && <PartCommandButton command={command} key={id} />;
        }}
      />,
    );
    for (const [label, mode] of [
      ["Clay", "clay"],
      ["Silhouette", "silhouette"],
      ["Colour", "studio"],
    ] as const) {
      await core.drive("Shading", "press");
      await core.drive(label, "press");
      expect(setDisplay).toHaveBeenLastCalledWith(mode);
    }
    for (const preset of cameraPresets) {
      await core.drive("Camera angles", "press");
      await core.drive(`${preset.label} camera`, "press");
      expect(setAngle.mock.lastCall?.[0]).toBe(preset.angle);
    }
    await core.drive("Focus view", "press");
    expect(focus).toHaveBeenCalledOnce();
  } finally {
    mounted.mockRestore();
    core.session.dispose();
    cleanup();
  }
}, 12_000);

test("Shape and Scale drive the same edit operations as the workshop panels", async () => {
  const doc = character("figure-42");
  const donor = character("arched-glider");
  const viewport = viewportFixture();
  const canvas = document.createElement("canvas");
  const built = buildCharacter(doc, { materials: clayMaterials() });
  Object.assign(viewport, {
    renderer: { domElement: canvas },
    doc,
    built,
    setLocations: vi.fn(),
    request: vi.fn(),
    shows: () => true,
    height: () => 1.75,
    comparisonImage: () => "data:image/png;base64,",
    partPoint: () => [0, 0, 0],
    project: () => [5, 5],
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
        part: (id) => core.store.read().document?.parts.find((part) => part.id === id),
        api: { bundledImage: unused, openCharacter: unused },
        host: { call: unused },
        showBanner: (_kind, status) =>
          core.store.set({
            status: typeof status === "string" ? status : (status.textContent ?? ""),
          }),
        say: () => {},
        selectPart: (part) => core.store.set({ selection: part }),
      },
      viewport,
      async () => donor,
      () => createRegistry({ features: familyFeatures }),
      (shapeMode) => core.store.set({ shapeMode }),
      core.session,
      () => [{ documentId: donor.id, label: donor.label }],
      () => true,
    );
    Object.assign(core.editor, { shape });
    shape.render();
    ui.unmount();
    core.render(
      <>
        <ShapeSection name="Shape" />
        <ShapeSection name="World scale" />
        <ShapeSection name="Tool" />
        <ShapeSection name="Spine plates" />
        <ShapeSection name="Graft a saved part" />
      </>,
    );
    await core.drive("Shape mode", "setValue", ["Build"]);
    await core.drive("Build feature", "setValue", ["mass"]);
    await core.drive("Build multiplier", "setValue", [1.25]);
    await core.drive("Shape build", "press", undefined, 1);
    await core.drive("Target height (m)", "setValue", [2.1]);
    await core.drive("Set height", "press", undefined, 1);
    await core.drive("Pin height for comparison", "press");
    expect(screen.getByText(/current character 1.00 times as tall/i)).toBeTruthy();
    act(() => shape.setMode("Pull"));
    await core.drive("Reach (cm)", "setValue", [20]);
    await core.drive("Drag direction", "setValue", ["Normal"]);
    await core.drive("Mirror across this part", "setChecked", [true]);
    act(() => shape.setMode("Draw"));
    await core.drive("Radius (m)", "setValue", [0.085]);
    await core.drive("Mirror across the character", "setChecked", [true]);
    await core.drive("Appendage", "setValue", ["Fin"]);
    await core.drive("Branch colour", "setValue", ["#765132"]);
    act(() => shape.setMode("Mark"));
    await core.drive("Location name", "setValue", ["Wing guide"]);
    act(() => shape.setMode("Place branch"));
    await core.drive("Placement", "setValue", ["Move branch"]);
    await core.drive("Branch size (%)", "setValue", [80]);
    await core.drive("Turn around", "setValue", ["View axis"]);
    await core.drive("Turn (degrees)", "setValue", [40]);
    await core.drive("Seat inside surface (mm)", "setValue", [10]);
    await core.drive("Match destination height", "setChecked", [true]);
    const swept = doc.parts.find((part) => part.id === "p-body" && figureSweep.read(part.features));
    assert.ok(swept);
    act(() => {
      core.store.set({ selection: swept.id });
      shape.setMode("Cloth");
    });
    await core.drive("Fold count", "setValue", [12]);
    await core.drive("Fold depth", "setValue", [0.12]);
    await core.drive("Hem opening", "setValue", [0.11]);
    await core.drive("Slit height", "setValue", [0.6]);
    await core.drive("Drape cloth", "press", undefined, 1);
    for (const [label, value] of [
      ["Field rows", 4],
      ["Field columns", "5"],
      ["Field face", "Right"],
      ["Tips point toward", "first"],
      ["Field colour", "#484137"],
      ["Start along spine", 0.14],
      ["End along spine", 0.86],
      ["Wrap (degrees)", 90],
      ["Plate overlap", 0.14],
      ["Crest height", 0.3],
      ["Plate relief", 1.15],
      ["Plate rows", 4],
      ["Plate columns", 3],
      ["Plate face", "Left"],
      ["Repeated plate width (cm)", 9],
      ["Armour colour", "#837753"],
    ] as const) {
      await core.drive(label, "setValue", [value]);
    }
    await core.drive("Wear plates only with this outfit", "setChecked", [true]);
    await core.drive("Grow plate field", "press", undefined, 1);
    await core.drive("Repeat plates", "press", undefined, 1);
    await core.driveAct(
      [
        { ref: "Source character", action: "setValue", args: [donor.id] },
        { ref: "Source part", action: "setValue", args: [donor.parts[0]?.id ?? ""] },
        { ref: "Attachment", action: "setValue", args: ["Replace part, keep children"] },
        { ref: "Graft branch", action: "press" },
      ],
      1,
    );
    const conductor = character("jointed-conductor");
    const select = (id: string, mode: Parameters<typeof shape.setMode>[0]) =>
      act(() => {
        core.store.set({
          document: {
            ...doc,
            parts: conductor.parts,
            features: {
              ...doc.features,
              [humanCorrections.id]: humanCorrections.json({ controls: [[1, 0, 2, 0]] }),
            },
          },
          selection: id,
        });
        shape.setMode(mode);
      });
    select("p-head-and-neck", "Face");
    await core.driveAct(
      [
        { ref: "Face feature", action: "setValue", args: ["jaw"] },
        { ref: "Face multiplier", action: "setValue", args: [1.13] },
        { ref: "Shape face", action: "press" },
      ],
      1,
    );
    select("p-skirt", "Cloth");
    await core.driveAct(
      [
        { ref: "Fold count", action: "setValue", args: [6] },
        { ref: "Hem flare", action: "setValue", args: [1.45] },
        { ref: "Shape cloth", action: "press" },
      ],
      1,
    );
    select("p-festival-shoulder-cape", "Cage");
    await core.driveAct(
      [
        { ref: "Face number", action: "setValue", args: [1] },
        { ref: "Face operation", action: "setValue", args: ["Extrude"] },
        { ref: "Tunnel to face", action: "setValue", args: [2] },
        { ref: "Face amount", action: "setValue", args: [0.17] },
        { ref: "Edit cage face", action: "press" },
      ],
      1,
    );
    select("p-head-and-neck", "Sculpt skin");
    await core.driveAct(
      [
        { ref: "Reach (cm)", action: "setValue", args: [5] },
        { ref: "Drag direction", action: "setValue", args: ["Soften corrections"] },
        { ref: "Remove surface corrections", action: "press" },
      ],
      1,
    );
    const plates = character("moraine-highcrest");
    const tip = plates.parts.find((part) => figurePlateSite.read(part.features));
    assert.ok(tip);
    act(() => {
      core.store.set({ document: { ...doc, parts: plates.parts }, selection: tip.id });
      shape.setMode("Select");
    });
    await core.drive("Reroll this tip and pin it", "press", undefined, 1);
  } finally {
    built.dispose();
    originalFetch.mockRestore();
    core.session.dispose();
    cleanup();
  }
}, 15_000);

test("Test transport operates through the session without committing a person edit", async () => {
  const body = await adultBody();
  const doc = generatedCharacter(
    character("human-42").id,
    humanAdultGenerator(body),
    seededHumanAdult(body, 42),
  );
  const preview: unknown = Object.create(MotionPreview.prototype);
  assert.ok(preview instanceof MotionPreview);
  const pose: unknown = Object.create(PoseSession.prototype);
  assert.ok(pose instanceof PoseSession);
  const nudge = vi.fn();
  const relax = vi.fn();
  const poseUndo = vi.fn();
  const reguide = vi.fn();
  Object.defineProperty(pose, "undoable", { value: true });
  Object.assign(pose, {
    elbow: "original",
    roll: 0,
    scopeLabel: (scope: PoseChoice["scope"]) => (scope === "pair" ? "Left and right" : "One joint"),
    choose: (
      key: string,
      tool: PoseChoice["tool"],
      scope: PoseChoice["scope"],
      plant = false,
    ): PoseChoice => ({
      key,
      tool,
      scope,
      scopes: ["one", "pair"],
      canReach: true,
      canTip: true,
      canPlant: true,
      plant,
      guided: tool === "reach" || tool === "tip",
    }),
    nudge,
    relax,
    undo: poseUndo,
    reguide,
  });
  const seek = vi.fn((time: number) => {
    preview.time = time;
  });
  const setFace = vi.fn((expression: string, strength: number, x: number, y: number) => {
    Object.assign(preview, { expression, strength, gaze: [x, y] });
    viewport.onMotionFrame?.(preview.time);
  });
  Object.assign(preview, {
    clips: [{ name: "Walk" }],
    select: vi.fn(),
    playing: false,
    time: 0,
    loop: true,
    speed: 1,
    clip: { duration: 2 },
    expression: "Rest",
    strength: 1,
    gaze: [0, 0],
    morphs: new Map([
      ["Blink", 0],
      ["Smile", 1],
      ["BrowLift", 2],
      ["LookLeft", 3],
    ]),
    setFace,
    rig: {
      bindings: new Map([
        ["root", { address: { part: null, station: 0 } }],
        ["child", { address: { part: doc.parts[0]?.id, station: 0 } }],
      ]),
    },
    posing: () => pose,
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
    poseJoint: vi.fn(),
    setAngle: vi.fn(),
  });
  const core = await coreFixture(doc, viewport);
  core.editor.motion.sync(doc, true);
  try {
    core.render(
      <>
        <MotionClips />
        <MotionTransport />
        <MotionFace />
        <SavePose />
        <PoseJoints />
        <PostureFields />
        {core.registry
          .read()
          .flatMap((command) =>
            command.id === "generate-coat"
              ? [<PartCommandButton key={command.id} command={command} label="Try new look" />]
              : [],
          )}
      </>,
    );
    await core.drive("Pose or clip", "setValue", ["Walk"]);
    await core.drive("Show joints", "setChecked", [false]);
    await core.drive("Play motion", "press");
    expect(preview.playing).toBe(true);
    await core.drive("Pause motion", "press");
    expect(preview.playing).toBe(false);
    await core.drive("Clip time", "setValue", [0.25]);
    expect(seek).toHaveBeenCalledWith(0.25);
    expect(screen.getByText("0.50 s")).toBeTruthy();
    await core.driveAct(
      [
        { ref: "Playback settings", action: "setOpen", args: [true] },
        { ref: "Loop", action: "setChecked", args: [false] },
        { ref: "Playback speed", action: "setValue", args: ["1.5×"] },
        { ref: "Playback settings", action: "setOpen", args: [false] },
      ],
      0,
    );
    expect(preview.loop).toBe(false);
    expect(preview.speed).toBe(1.5);
    await core.drive("Pose name", "setValue", ["Lifted pose"]);
    await core.drive("Save pose", "press", undefined, 1);
    await core.drive("Expression", "setValue", ["Smile"]);
    await core.drive("Expression strength", "setValue", [0.6]);
    await core.drive("Horizontal gaze", "setValue", [-0.4]);
    await core.drive("Vertical gaze", "setValue", [0.2]);
    await core.drive("Centre gaze", "press");
    expect(setFace).toHaveBeenLastCalledWith("Smile", 0.6, 0, 0);
    const posture = postureStyleNames[0];
    assert.ok(posture);
    await core.drive("Standing posture", "setValue", [posture], 1);
    await core.drive("Posture control", "setValue", ["Forward lean"]);
    await core.drive("Forward lean", "setValue", [0.12], 1);
    await core.drive("New posture", "press", undefined, 1);
    await core.drive("Try new look", "press", undefined, 1);
    await core.drive("Joint", "setValue", ["child"]);
    await core.drive("Joint adjustment", "setValue", ["Guide limb tip"]);
    await core.drive("Joint adjustment", "setValue", ["Guide wrist"]);
    await core.drive("Front view", "press");
    await core.drive("Pose together", "setValue", ["Left and right"]);
    await core.drive("Keep the other feet planted", "setChecked", [true]);
    await core.drive("Choose a point on the model", "press");
    await core.drive("Point elbow", "setValue", ["Give other arms room"]);
    await core.drive("Elbow turn in degrees", "setValue", [25]);
    await core.drive("Joint axis", "setValue", ["Y"]);
    await core.drive("Joint step (degrees or metres)", "setValue", [0.05]);
    await core.drive("Increase joint", "press");
    await core.drive("Decrease joint", "press");
    expect(nudge.mock.calls).toEqual([
      ["y", 0.05],
      ["y", -0.05],
    ]);
    await core.drive("Relax joint", "press");
    await core.drive("Undo pose edit", "press");
    expect(pose.roll).toBe(25);
    expect(reguide).toHaveBeenCalledTimes(2);
    expect(relax).toHaveBeenCalledOnce();
    expect(poseUndo).toHaveBeenCalledOnce();
  } finally {
    core.session.dispose();
    cleanup();
  }
}, 15_000);
