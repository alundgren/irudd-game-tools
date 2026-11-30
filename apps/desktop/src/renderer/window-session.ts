import { isJson, isJsonObject, type Json } from "@irudd/document";
import {
  actionObserver,
  runOperation,
  type Operation,
  type OperationProgress,
} from "./action-feedback.js";
import { elementOf } from "@ui-sdk/core/observe";
import { createAgent } from "@ui-sdk/react/agent";
import { viewportSignatures } from "@irudd/workshop/viewport";
import { createAgentFrames } from "./agent-frames.js";
import type {
  RevisionStamp,
  SessionDocumentRequest,
  SessionJob,
  SessionRequest,
  SessionView,
  SessionWindowResult,
  PreviewOutcome,
} from "@irudd/workshop/wire";
import type { DesktopApi } from "../shared/api.js";
import { captureCaption } from "./capture-caption.js";
import type { SessionViewportFrame, ViewportFrame } from "./viewport-capture.js";
import { personActor, sessionPreview, type WindowStore } from "./window-state.js";

type Agent = ReturnType<typeof createAgent>;
type Step = Parameters<Agent["act"]>[0]["steps"][number];
type StepResult = Awaited<ReturnType<Agent["act"]>>;

export type DocumentCommit = (
  command: Record<string, unknown>,
  label: string,
  base?: RevisionStamp,
  operation?: Operation,
) => Promise<boolean>;

export type ActionSource = {
  source?: string;
  event?: Event | null | undefined;
  busyLabel?: string;
  onProgress?: (progress: OperationProgress) => void;
};
type EditAction = (
  commit: DocumentCommit,
  agent: boolean,
  operation: Operation,
) => void | Promise<unknown>;

interface Confirm {
  label: string;
  key: string;
  decide: (approved: boolean) => void;
  decision: Promise<boolean>;
}

interface RunningAct {
  job: Extract<SessionJob, { kind: "act" }>;
  signal: AbortSignal;
  requests: SessionDocumentRequest[];
  work: Set<Promise<unknown>>;
  errors: string[];
  preview?: PreviewOutcome;
  viewportStepLabel?: string;
  steps: StepResult[];
  completedSteps: number;
  unchangedSteps: Set<number>;
  fieldResets: Set<() => void>;
  activity?: string;
  image?: ViewportFrame;
  highlightChanged?: boolean;
  viewportActivity?: NonNullable<
    Extract<Parameters<DesktopApi["sessionRespond"]>[0], { kind: "act-progress" }>["activity"]
  >;
  confirm?: Confirm;
  answered?: boolean;
  readyToSettle: boolean;
  closed: boolean;
}

function json(value: unknown): Json {
  const copy: unknown = JSON.parse(JSON.stringify(value ?? null));
  if (!isJson(copy)) throw new Error("The workshop action did not return JSON.");
  return copy;
}

function message(error: unknown): string {
  return (error instanceof Error ? error.message : String(error)).slice(0, 500);
}

function readSteps(values: readonly Json[]): Step[] {
  return values.map((value) => {
    if (!isJsonObject(value)) throw new Error("Each workshop step needs an object.");
    const { ref, action, args } = value;
    if (
      typeof ref !== "string" ||
      typeof action !== "string" ||
      (args !== undefined && !Array.isArray(args))
    )
      throw new Error("Each workshop step needs a ref, an action and optional arguments.");
    return { ref, action, ...(Array.isArray(args) ? { args: Array.from(args) } : {}) };
  });
}

function untilAborted<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener("abort", abort, { once: true });
    void work.then(resolve, reject).finally(() => signal.removeEventListener("abort", abort));
  });
}

function pngBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let at = 0; at < bytes.length; at += 16_384)
    binary += String.fromCharCode(...bytes.subarray(at, at + 16_384));
  return btoa(binary);
}

function captureReply({ bytes, ...imageDetails }: ViewportFrame) {
  return { imagePng: pngBase64(bytes), imageDetails };
}

export function createWindowSession(
  api: Pick<
    DesktopApi,
    "sessionReady" | "sessionPublish" | "sessionRespond" | "onSessionEvent" | "onSessionRequest"
  >,
  store: WindowStore,
  trusted = (event: Event) => event.isTrusted,
) {
  const jobs = new Map<string, { controller: AbortController; stopDeadline: () => void }>();
  let active: RunningAct | undefined;
  let acting: RunningAct | undefined;
  let windowId: string | null = null;
  let registration = 0;
  let registering: SessionRequest[] | undefined;
  let latest = "";
  let publishScheduled = false;
  let takeover = false;
  let lateActivity: string | undefined;
  let quietTimer: ReturnType<typeof setTimeout> | undefined;
  let cueTimer: ReturnType<typeof setTimeout> | undefined;
  let capture:
    | ((
        longEdge: number,
        signal: AbortSignal,
        requestId: string,
        sceneOnly: boolean,
      ) => Promise<SessionViewportFrame>)
    | undefined;
  let personCommit: DocumentCommit | undefined;
  let isUnchanged: ((command: Record<string, unknown>) => boolean) | undefined;
  let readCamera: (() => Json) | undefined;
  let publishedCamera: Json = null;
  let cameraTimer: ReturnType<typeof setTimeout> | undefined;
  let sessionUi = "";
  const withAgentFrames = createAgentFrames();

  const agent = createAgent({
    allow(step) {
      const act = acting;
      if (!act || act.signal.aborted || step.label === "Workshop stages") return false;
      if (step.label) act.activity = step.label.slice(0, 500);
      if (!step.confirm) return true;
      const key = JSON.stringify([step.ref, step.action, step.args, step.confirm]);
      if (act.confirm) return act.answered === true && act.confirm.key === key;
      let decide: Confirm["decide"] = () => {};
      const decision = new Promise<boolean>((resolve) => {
        decide = resolve;
      });
      act.confirm = { label: step.confirm, key, decide, decision };
      void reply(act.job, outcome(act, "waiting-for-person"))
        .then((accepted) => {
          const job = jobs.get(act.job.requestId);
          if (accepted) job?.stopDeadline();
          else job?.controller.abort();
        })
        .catch((error: unknown) => jobs.get(act.job.requestId)?.controller.abort(error));
      return false;
    },
  });

  function view(camera = readCamera?.() ?? null): SessionView {
    const state = store.read();
    const selected = state.inspect;
    const editing = state.stage !== "start" && !state.checkFileOpen;
    return {
      ...(state.banner?.kind === "error"
        ? { error: [state.banner.message, ...state.banner.details].join("\n").slice(0, 2000) }
        : {}),
      stamp:
        selected?.document && selected.documentId === state.documentId
          ? { documentId: selected.documentId, revision: selected.revision }
          : null,
      stage: state.stage,
      selection:
        editing && state.selection
          ? {
              partId: state.selection,
              ...(state.selectionAuthor ? { author: state.selectionAuthor } : {}),
            }
          : null,
      ...(selected &&
      state.lastEdit?.documentId === selected.documentId &&
      state.lastEdit.revision === selected.revision
        ? { affectedParts: state.lastEdit.affectedParts }
        : {}),
      ...(state.operations.length
        ? {
            operations: state.operations.map(({ label, cancel }) => ({
              label,
              cancellable: !!cancel,
            })),
          }
        : {}),
      highlight: editing ? state.viewportHighlight : null,
      tool: editing ? (state.shapeMode === "Select" ? state.tool : state.shapeMode) : null,
      camera: editing ? camera : null,
      tab: state.checkFileOpen ? "check-file" : editing && state.inspectorOpen ? state.tab : null,
      control: state.control,
      pendingConfirm: state.session?.pendingConfirm ?? null,
      preview: editing ? sessionPreview(state) : null,
      pins: editing ? state.viewportPins : [],
    };
  }

  function caption(frame: SessionViewportFrame): ViewportFrame {
    const { bytes, reason, overlays } = frame;
    return {
      bytes,
      overlays,
      ...(reason ? { reason } : {}),
      caption: captureCaption(frame, store.read()),
    };
  }

  function schedulePublish() {
    if (publishScheduled || !windowId) return;
    publishScheduled = true;
    queueMicrotask(() => {
      publishScheduled = false;
      if (!windowId) return;
      const next = view(publishedCamera);
      const encoded = JSON.stringify(next);
      if (encoded === latest && !takeover && !lateActivity) return;
      latest = encoded;
      const id = windowId;
      const update = {
        windowId: id,
        view: next,
        ...(takeover ? { takeover: true } : {}),
        ...(lateActivity ? { activity: lateActivity } : {}),
      };
      takeover = false;
      lateActivity = undefined;
      void api.sessionPublish(update).catch((error: unknown) => {
        if (id === windowId) console.warn("Could not publish workshop state:", error);
      });
    });
  }

  function isTrusted(event: Event | null | undefined): boolean {
    return !!event && trusted(event);
  }

  function decide(approved: boolean, event: Event | null | undefined) {
    if (!isTrusted(event)) return;
    const act = active;
    if (!act?.confirm || act.closed || act.answered !== undefined || !act.readyToSettle) return;
    act.answered = approved;
    act.confirm.decide(approved);
  }

  function onPersonInput(event: Event, claimsControl = true) {
    if (
      !isTrusted(event) ||
      (event.target instanceof Element && event.target.closest("[data-session-confirm]"))
    )
      return;
    if (!claimsControl && !store.read().agentCue) return;
    if (active && (!active.confirm || active.answered === true)) {
      takeover ||= !active.signal.aborted;
      jobs.get(active.job.requestId)?.controller.abort(new Error("The person took control."));
      active.fieldResets.forEach((reset) => reset());
      active.fieldResets.clear();
    }
    clearTimeout(cueTimer);
    store.set({
      control: "person",
      agentCue: null,
      viewportHighlight: null,
      selectionAuthor: null,
    });
    holdPersonControl();
  }

  const heldPointers = new Set<number>();
  function holdPersonControl() {
    schedulePublish();
    clearTimeout(quietTimer);
    if (!heldPointers.size) quietTimer = setTimeout(() => store.set({ control: "idle" }), 1_500);
  }

  function startPointer(event: PointerEvent) {
    if (isTrusted(event) && event.target instanceof Element && event.target.closest("#viewport"))
      heldPointers.add(event.pointerId);
    onPersonInput(event);
  }

  function movePointer(event: PointerEvent) {
    onPersonInput(event, false);
  }

  function endPointer(event: PointerEvent) {
    if (isTrusted(event) && heldPointers.delete(event.pointerId)) holdPersonControl();
  }

  function releasePointers() {
    if (!heldPointers.size) return;
    heldPointers.clear();
    holdPersonControl();
  }

  const unsubscribeStore = store.subscribe(schedulePublish);
  const unsubscribeEvents = api.onSessionEvent(({ change }) => {
    if (change.kind === "state" && change.state.windowId === windowId) {
      if (active?.job.actId === change.state.pendingConfirm?.id && active)
        active.readyToSettle = true;
      const { participants, pendingConfirm, driver, activity, pins, preview, highlight } =
        change.state;
      const ui = JSON.stringify({
        participants,
        pendingConfirm,
        driver,
        activity,
        pins,
        preview,
        highlight,
      });
      if (sessionUi !== ui) {
        sessionUi = ui;
        const { viewportPins, viewportHighlight } = store.read();
        const connected = new Set(
          participants.filter(({ status }) => status !== "offline").map(({ actor }) => actor.id),
        );
        const pins = viewportPins.filter(
          ({ author }) => author.kind === "human" || connected.has(author.id),
        );
        store.set({
          session: change.state,
          ...(pins.length !== viewportPins.length ? { viewportPins: pins } : {}),
          ...(viewportHighlight && !connected.has(viewportHighlight.author.id)
            ? { viewportHighlight: null }
            : {}),
        });
      }
    }
    if (
      change.kind === "confirm" &&
      change.status === "canceled" &&
      active?.job.actId === change.confirm.id
    )
      jobs
        .get(active.job.requestId)
        ?.controller.abort(new Error("The workshop confirmation was canceled."));
  });
  const unsubscribeRequests = api.onSessionRequest(handle);
  const personEvents = ["wheel", "keydown", "input"];
  const trustedInput = (event: Event) => onPersonInput(event);
  for (const event of personEvents)
    document.addEventListener(event, trustedInput, { capture: true, passive: true });
  document.addEventListener("pointerdown", startPointer, true);
  document.addEventListener("pointermove", movePointer, { capture: true, passive: true });
  document.addEventListener("pointerup", endPointer, true);
  document.addEventListener("pointercancel", endPointer, true);
  window.addEventListener("blur", releasePointers);

  function disconnect() {
    registration++;
    const buffered = registering;
    registering = undefined;
    windowId = null;
    latest = "";
    takeover = false;
    lateActivity = undefined;
    publishedCamera = null;
    sessionUi = "";
    clearTimeout(cameraTimer);
    cameraTimer = undefined;
    for (const { controller } of jobs.values())
      controller.abort(new Error("The workshop project changed."));
    for (const job of buffered?.splice(0) ?? [])
      if (job.kind !== "cancel")
        void fail(job, "The workshop project changed before this request could run.");
    clearTimeout(cueTimer);
    store.set({
      session: null,
      agentStage: null,
      viewportPins: [],
      viewportHighlight: null,
      agentCue: null,
      selectionAuthor: null,
    });
  }

  async function connect() {
    const generation = ++registration;
    const requests: SessionRequest[] = [];
    registering = requests;
    try {
      const state = await api.sessionReady();
      if (generation !== registration) return;
      windowId = state?.windowId ?? null;
      store.set({ session: state });
      publishedCamera = readCamera?.() ?? null;
      schedulePublish();
    } finally {
      if (registering === requests) {
        registering = undefined;
        requests.forEach(handle);
      } else {
        for (const job of requests)
          if (job.kind !== "cancel")
            void fail(job, "The workshop window changed before this request could run.");
      }
    }
  }

  function runEdit(
    action: EditAction,
    source?: ActionSource,
    editsDocument = true,
  ): Promise<unknown> {
    const agentOrigin = source?.source === "agent" || (!!source?.event && !isTrusted(source.event));
    const act = agentOrigin ? acting : undefined;
    const base = view().stamp;
    if (!act) {
      const commit = personCommit;
      if (agentOrigin || !isTrusted(source?.event) || (editsDocument && !commit))
        return Promise.reject(
          new Error("This workshop edit needs a trusted person event or an active agent step."),
        );
      let result: boolean | undefined;
      const work = perform(
        source?.busyLabel ?? (editsDocument ? "Applying\u2026" : "Working\u2026"),
        async (operation) => {
          const value = await action(
            async (command, label, expected) => {
              if (!editsDocument || !commit)
                throw new Error("This workshop action cannot change the character.");
              operation.step(label + "\u2026");
              result = await commit(command, label, expected ?? base ?? undefined, operation);
              return result;
            },
            false,
            operation,
          );
          return result ?? value ?? (editsDocument ? false : undefined);
        },
        source?.onProgress,
      );
      actionObserver(source?.event)?.(work);
      return work;
    }
    const commit: DocumentCommit = async (command, label, expected = base ?? undefined) => {
      if (act.closed || act.signal.aborted) {
        const warning = `Dropped a late workshop edit: ${label}`;
        act.errors.push(warning);
        store.set({ status: warning });
        if (act.job.windowId === windowId) {
          lateActivity = warning.slice(0, 500);
          schedulePublish();
        }
        console.warn(warning);
        return false;
      }
      if (!editsDocument) throw new Error("This workshop action cannot change the character.");
      const stamp = act.job.act.stamp;
      const current = view().stamp;
      if (
        !stamp ||
        !expected ||
        !current ||
        stamp.documentId !== expected.documentId ||
        stamp.documentId !== current.documentId ||
        (stamp.revision ?? base?.revision) !== expected.revision ||
        expected.revision !== current.revision
      )
        throw new Error("The character changed while the workshop action was running.");
      if (!["edit", "proposal.create", "proposal.refine"].includes(String(command["type"])))
        throw new Error(`Only you can run ${label}.`);
      if (isUnchanged?.(command)) {
        act.unchangedSteps.add(act.completedSteps);
        return false;
      }
      act.requests.push({
        requestId: `desk-${crypto.randomUUID()}`,
        command: json(
          command["type"] === "edit" && !command["summary"]
            ? { ...command, summary: label }
            : command,
        ),
      });
      return true;
    };
    const work = perform(
      source?.busyLabel ?? (editsDocument ? "Applying\u2026" : "Working\u2026"),
      (operation) => action(commit, true, operation),
      source?.onProgress,
    );
    actionObserver(source?.event)?.(work);
    return track(act, work);
  }

  function perform<T>(
    label: string,
    work: (operation: Operation) => T | PromiseLike<T>,
    onProgress?: ActionSource["onProgress"],
  ) {
    return runOperation(
      label,
      (progress, visible) => {
        const operations = store.read().operations.filter(({ id }) => id !== progress.id);
        store.set({ operations: visible ? [...operations, progress] : operations });
        if (visible) onProgress?.(progress);
      },
      work,
    );
  }

  function track<T>(act: RunningAct, work: Promise<T>) {
    act.work.add(work);
    void work
      .catch((error: unknown) => {
        if (!act.signal.aborted) act.errors.push(message(error));
      })
      .finally(() => act.work.delete(work));
    return work;
  }

  function reply(job: SessionJob, value: SessionWindowResult) {
    return api.sessionRespond({
      windowId: job.windowId,
      requestId: job.requestId,
      outcome: { ok: true, value },
    });
  }

  function outcome(act: RunningAct, status: "completed" | "waiting-for-person") {
    const failedStep = act.steps.findIndex(({ ok }) => !ok);
    const errors = act.errors.slice();
    const lastError =
      errors[0] ?? (failedStep >= 0 ? act.steps[failedStep]?.error?.message : undefined);
    return {
      kind: "act" as const,
      status,
      result: json({
        ok: !lastError && status === "completed",
        ...(act.unchangedSteps.size && !act.requests.length ? { unchanged: true } : {}),
        steps: act.steps.flatMap((result, step) =>
          result.steps.map((item) => ({
            ...item,
            step,
            ...(act.unchangedSteps.has(step) ? { result: { unchanged: true } } : {}),
          })),
        ),
        values: Object.fromEntries(act.steps.flatMap(({ values }) => Object.entries(values))),
        appeared: act.steps.flatMap((result) => result.appeared),
        ...(lastError
          ? {
              error: {
                step: failedStep >= 0 ? failedStep : act.completedSteps,
                message: lastError,
              },
            }
          : {}),
        errors,
      }),
      requests: act.requests.slice(),
      ...(act.preview ? { preview: act.preview } : {}),
      completedSteps: act.completedSteps,
      ...(act.activity ? { activity: act.activity } : {}),
      ...(act.image && status === "completed" ? captureReply(act.image) : {}),
      ...(act.confirm ? { confirmLabel: act.confirm.label.slice(0, 500) } : {}),
      ...(store.read().selection ? { targetPartId: store.read().selection ?? "" } : {}),
    };
  }

  async function drive(job: RunningAct["job"], signal: AbortSignal) {
    if (active) throw new Error("Another workshop action is in progress.");
    if (store.read().control === "person") throw new Error("The person is driving the workshop.");
    const steps = readSteps(job.act.steps);
    const act: RunningAct = {
      job,
      signal,
      requests: [],
      work: new Set(),
      errors: [],
      steps: [],
      completedSteps: 0,
      unchangedSteps: new Set(),
      fieldResets: new Set(),
      readyToSettle: false,
      closed: false,
    };
    active = act;
    clearTimeout(cueTimer);
    const hasViewportStep = steps.some(({ action }) =>
      ["setCameraPreset", "setCameraPose", "focus", "selectPart", "highlight", "pin"].includes(
        action,
      ),
    );
    store.set({
      control: "agent",
      agentStage: store.read().stage,
      agentCue: hasViewportStep ? { actor: job.actor, text: "is using the viewport" } : null,
    });
    try {
      for (const step of steps) {
        signal.throwIfAborted();
        if (elementOf(step.ref)?.closest("[data-agent-hidden], [aria-description='Only you']")) {
          act.errors.push("That control is reserved for the person.");
          break;
        }
        if (agent.snapshot().some((entry) => entry.offPage && entry.ref === step.ref))
          throw new Error("That control is outside the visible workshop view.");
        acting = act;
        delete act.viewportActivity;
        delete act.viewportStepLabel;
        const previousConfirm = act.confirm;
        const runStep = () =>
          untilAborted(
            withAgentFrames(() => agent.act({ steps: [step] }, { signal })),
            signal,
          );
        let result = await runStep();
        if (act.confirm && act.confirm !== previousConfirm) {
          acting = undefined;
          if (!(await untilAborted(act.confirm.decision, signal))) break;
          acting = act;
          result = await runStep();
        }
        while (act.work.size) await untilAborted(Promise.allSettled(act.work), signal);
        acting = undefined;
        act.steps.push(
          act.viewportStepLabel
            ? {
                ...result,
                steps: result.steps.map((item) => ({ ...item, result: act.viewportStepLabel })),
              }
            : result,
        );
        if (!result.ok || act.errors.length) break;
        act.completedSteps++;
        if (!act.confirm) {
          const activity = act.viewportActivity;
          await api.sessionRespond({
            kind: "act-progress",
            actId: job.actId,
            windowId: job.windowId,
            completedSteps: act.completedSteps,
            ...(activity ? { activity } : {}),
          });
        }
      }
      act.closed = true;
      if (!act.confirm) await reply(job, outcome(act, "completed"));
      else if (act.readyToSettle) await settle(act, act.answered === true && !act.errors.length);
    } catch (error) {
      if (act.work.size) act.errors.push("Unfinished character edits were dropped.");
      if (!act.confirm)
        throw act.errors.length ? new Error(`${message(error)} ${act.errors.join(" ")}`) : error;
      if (act.readyToSettle && !signal.aborted) await settle(act, false);
    } finally {
      acting = undefined;
      act.closed = true;
      act.confirm?.decide(false);
      active = undefined;
      act.fieldResets.forEach((reset) => reset());
      if (!act.highlightChanged) store.set({ viewportHighlight: null });
      if (store.read().agentCue) cueTimer = setTimeout(() => store.set({ agentCue: null }), 1_500);
      if (store.read().control === "agent") store.set({ control: "idle" });
    }
  }

  function settle(act: RunningAct, approved: boolean) {
    const result = outcome(act, "completed");
    return api.sessionRespond({
      kind: "act-settled",
      windowId: act.job.windowId,
      actId: act.job.actId,
      decision: approved ? "confirmed" : "declined",
      result: result.result,
      requests: approved ? result.requests : [],
      completedSteps: result.completedSteps,
      ...(result.preview ? { preview: result.preview } : {}),
    });
  }

  function visible(entries: ReturnType<Agent["snapshot"]>, actor: SessionJob["actor"]) {
    return entries
      .filter(
        (entry) =>
          !entry.offPage &&
          elementOf(entry.ref)?.getAttribute("data-session-activity-actor") !== actor.id,
      )
      .map((entry) =>
        entry.label === "Viewport" ? { ...entry, arguments: viewportSignatures } : entry,
      );
  }

  function handle(job: SessionRequest) {
    if (registering && job.windowId !== windowId) {
      registering.push(job);
      return;
    }
    if (job.kind === "cancel") {
      if (job.windowId === windowId)
        jobs
          .get(job.requestId)
          ?.controller.abort(new Error("The host canceled the workshop action."));
      return;
    }
    if (job.windowId !== windowId) {
      void fail(job, "The workshop window changed before this request could run.");
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(
      () => controller.abort(new Error("The workshop action reached its deadline.")),
      Math.max(0, job.deadline - Date.now()),
    );
    jobs.set(job.requestId, { controller, stopDeadline: () => clearTimeout(timer) });
    const run = async () => {
      switch (job.kind) {
        case "act":
          await drive(job, controller.signal);
          break;
        case "read": {
          const { stage, checkFileOpen } = store.read();
          let image: ViewportFrame | undefined;
          let imageError: string | undefined;
          if (job.capture) {
            if (stage === "start") imageError = "No viewport: Start stage";
            else if (checkFileOpen) imageError = "No character viewport: file check open";
            else if (!capture) imageError = "No viewport: capture unavailable";
            else {
              try {
                controller.signal.throwIfAborted();
                const frame = await untilAborted(
                  capture(
                    job.captureLongEdge,
                    controller.signal,
                    job.requestId,
                    job.capture === "scene",
                  ),
                  controller.signal,
                );
                image = caption(frame);
              } catch (error) {
                controller.signal.throwIfAborted();
                imageError = message(error) || "No viewport: capture unavailable";
              }
            }
          }
          const current = store.read();
          const document =
            current.stage !== "start" && !current.checkFileOpen ? current.document : undefined;
          await reply(job, {
            kind: "read",
            view: view(),
            ...(document
              ? {
                  parts: document.parts.map(({ id, label, slot, shape }) => ({
                    id,
                    label,
                    ...(slot ? { slot } : {}),
                    kind: shape,
                  })),
                }
              : {}),
            snapshot: json(visible(agent.snapshot(), job.actor)),
            ...(image ? captureReply(image) : {}),
            ...(imageError ? { imageError } : {}),
          });
          break;
        }
        case "query": {
          const input = job.query.query;
          if (!isJsonObject(input)) throw new Error("A workshop query needs an object.");
          const { text, within, kind, from } = input;
          const result = await untilAborted(
            agent.query({
              ...(typeof text === "string" ? { text } : {}),
              ...(typeof within === "string" ? { within } : {}),
              ...(typeof kind === "string" ? { kind } : {}),
              ...(typeof from === "number" ? { from } : {}),
            }),
            controller.signal,
          );
          await reply(job, {
            kind: "query",
            result: json(Array.isArray(result) ? visible(result, job.actor) : result),
          });
          break;
        }
      }
    };
    void run()
      .catch((error: unknown) => fail(job, message(error)))
      .finally(() => {
        clearTimeout(timer);
        jobs.delete(job.requestId);
      });
  }

  function fail(job: SessionJob, message: string) {
    return api
      .sessionRespond({
        windowId: job.windowId,
        requestId: job.requestId,
        outcome: { ok: false, message },
      })
      .catch(() => false);
  }

  return {
    connect,
    disconnect,
    decide,
    runEdit,
    perform,
    runDraftValue(action: EditAction, source: ActionSource) {
      if (source.source !== "agent")
        return Promise.reject(new Error("A draft field change needs an agent step."));
      return runEdit(action, source);
    },
    resetFieldAfterAct(reset: () => void) {
      if (!acting || acting.signal.aborted) reset();
      else acting.fieldResets.add(reset);
    },
    isTrusted,
    isAgentExecuting: () => !!acting && !acting.signal.aborted,
    actionActor: (event: Event) =>
      isTrusted(event) ? personActor(store.read()) : acting?.job.actor,
    beginCameraCommand(text: string) {
      const act = acting;
      if (!act || act.signal.aborted) return;
      const partId = store.read().selection;
      store.set({ agentCue: { actor: act.job.actor, text, ...(partId ? { partId } : {}) } });
      return act.signal;
    },
    async runViewportAction(
      action: (context: {
        actor: Extract<SessionJob, { kind: "act" }>["actor"];
        signal: AbortSignal;
        captureLongEdge: number;
        setImage: (bytes: Uint8Array) => void;
        cue: (text: string, partId?: string) => void;
        setHighlight: (partId: string | null) => void;
        captureViewportImage: () => Promise<void>;
      }) =>
        | string
        | { label: string; preview?: PreviewOutcome }
        | Promise<string | { label: string; preview?: PreviewOutcome }>,
    ) {
      const act = acting;
      if (!act || act.closed || act.signal.aborted || store.read().control === "person")
        throw new Error("The person is driving the workshop.");
      const work = track(
        act,
        (async () => {
          const output = await action({
            actor: act.job.actor,
            signal: act.signal,
            captureLongEdge: act.job.captureLongEdge,
            setImage: (bytes) => {
              if (!act.signal.aborted) act.image = caption({ bytes, overlays: "scene-only" });
            },
            cue: (text, partId) =>
              store.set({
                agentCue: { actor: act.job.actor, text, ...(partId ? { partId } : {}) },
              }),
            setHighlight: (partId) => {
              act.highlightChanged = true;
              store.set({
                viewportHighlight: partId
                  ? { partId, author: act.job.actor, createdAt: Date.now() }
                  : null,
              });
            },
            captureViewportImage: async () => {
              if (!capture) throw new Error("The viewport is unavailable.");
              const frame = await capture(
                act.job.captureLongEdge,
                act.signal,
                act.job.requestId,
                false,
              );
              if (!act.signal.aborted) act.image = caption(frame);
            },
          });
          act.signal.throwIfAborted();
          const label = typeof output === "string" ? output : output.label;
          if (typeof output !== "string" && output.preview) act.preview = output.preview;
          act.viewportStepLabel = label;
          const { camera } = view();
          const { agentCue, selection } = store.read();
          act.viewportActivity = {
            label: label.slice(0, 500),
            targetPartId: agentCue?.partId ?? selection,
            camera,
          };
        })(),
      );
      await work.catch(() => undefined);
    },
    setCamera: (read: typeof readCamera) => {
      readCamera = read;
    },
    notifyCamera() {
      if (cameraTimer !== undefined) return;
      cameraTimer = setTimeout(() => {
        cameraTimer = undefined;
        publishedCamera = readCamera?.() ?? null;
        schedulePublish();
      }, 200);
    },
    setCapture: (value: typeof capture) => {
      capture = value;
    },
    setPersonCommit: (value: DocumentCommit | undefined, predictsNoChange?: typeof isUnchanged) => {
      personCommit = value;
      isUnchanged = predictsNoChange;
    },
    dispose() {
      unsubscribeStore();
      unsubscribeEvents();
      unsubscribeRequests();
      for (const event of personEvents) document.removeEventListener(event, trustedInput, true);
      document.removeEventListener("pointerdown", startPointer, true);
      document.removeEventListener("pointermove", movePointer, true);
      document.removeEventListener("pointerup", endPointer, true);
      document.removeEventListener("pointercancel", endPointer, true);
      window.removeEventListener("blur", releasePointers);
      clearTimeout(quietTimer);
      disconnect();
    },
  };
}

export type WindowSession = ReturnType<typeof createWindowSession>;
