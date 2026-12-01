import {
  isJson,
  isJsonObject,
  mergeDiff,
  mergePatch,
  rebaseJson,
  type Json,
} from "@irudd/document";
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
} from "@irudd/workshop/wire";
import type { DesktopApi } from "../shared/api.js";
import { captureCaption } from "./capture-caption.js";
import {
  captureUiPosition,
  compactAppeared,
  compactValues,
  matchVisibleEntry,
  prepareStep,
  recoverSnappedStep,
  type AgentStep,
  type AgentStepResult,
} from "./session-steps.js";
import type { SessionViewportFrame, ViewportFrame } from "./viewport-capture.js";
import { personActor, type WindowStore } from "./window-state.js";

type Agent = ReturnType<typeof createAgent>;
type Step = AgentStep;
type StepResult = AgentStepResult;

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
  viewportStepLabel?: string;
  steps: StepResult[];
  completedSteps: number;
  unchangedSteps: Set<number>;
  params?: Json;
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

const handsOffMessage = "The person turned on Hands off.";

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
  let lateActivity: string | undefined;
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
  let isProtected: ((partId: string) => boolean) | undefined;
  let readCamera: (() => Json) | undefined;
  let openCharacter: ((documentId: string, signal: AbortSignal) => Promise<void>) | undefined;
  let publishedCamera: Json = null;
  let cameraTimer: ReturnType<typeof setTimeout> | undefined;
  let sessionUi = "";
  const withAgentFrames = createAgentFrames();

  const agent = createAgent({
    allow(step) {
      const act = acting;
      if (!act || act.signal.aborted) return false;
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
      handsOff: state.handsOff,
      pendingConfirm: state.session?.pendingConfirm ?? null,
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
      if (encoded === latest && !lateActivity) return;
      latest = encoded;
      const id = windowId;
      const update = {
        windowId: id,
        view: next,
        ...(lateActivity ? { activity: lateActivity } : {}),
      };
      lateActivity = undefined;
      void api.sessionPublish(update).catch((error: unknown) => {
        if (id === windowId) console.warn("Could not publish workshop state:", error);
      });
    });
  }

  function isTrusted(event: Event | null | undefined): boolean {
    return !!event && trusted(event);
  }

  function allows(event: Event | null | undefined): boolean {
    return isTrusted(event) || (!!event && !!acting && !acting.signal.aborted);
  }

  function decide(approved: boolean, event: Event | null | undefined) {
    if (!isTrusted(event)) return;
    const act = active;
    if (!act?.confirm || act.closed || act.answered !== undefined || !act.readyToSettle) return;
    act.answered = approved;
    act.confirm.decide(approved);
  }

  const unsubscribeStore = store.subscribe(schedulePublish);
  const unsubscribeEvents = api.onSessionEvent(({ change }) => {
    if (change.kind === "state" && change.state.windowId === windowId) {
      if (active?.job.actId === change.state.pendingConfirm?.id && active)
        active.readyToSettle = true;
      const { participants, pendingConfirm, activity, pins, highlight, handsOff } = change.state;
      const ui = JSON.stringify({
        participants,
        pendingConfirm,
        activity,
        pins,
        highlight,
        handsOff,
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

  function disconnect() {
    registration++;
    const buffered = registering;
    registering = undefined;
    windowId = null;
    latest = "";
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
      if (isUnchanged?.(command)) {
        act.unchangedSteps.add(act.completedSteps);
        return false;
      }
      const lockedPart = protectedPartIn(command);
      if (lockedPart) {
        const partLabel =
          store.read().document?.parts.find(({ id }) => id === lockedPart)?.label ?? lockedPart;
        throw new Error(
          `${partLabel} is protected. Ask the person to release protection before editing it.`,
        );
      }
      const edit = steerChanges(act, command);
      act.requests.push({
        requestId: `desk-${crypto.randomUUID()}`,
        command: json(
          edit["type"] === "edit" && !edit["summary"] ? { ...edit, summary: label } : edit,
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

  function protectedPartIn(command: Record<string, unknown>): string | undefined {
    if (!isProtected || command["type"] !== "edit" || !Array.isArray(command["ops"]))
      return undefined;
    const parts = store.read().document?.parts ?? [];
    for (const op of command["ops"]) {
      if (!isJson(op) || !isJsonObject(op) || typeof op["op"] !== "string") continue;
      const kind = op["op"];
      if (
        kind === "part.replace" &&
        isJsonObject(op["part"]) &&
        typeof op["part"]["id"] === "string"
      ) {
        if (isProtected(op["part"]["id"])) return op["part"]["id"];
        continue;
      }
      if (kind === "part.remove" && typeof op["part"] === "string") {
        const target = op["part"];
        if (isProtected(target)) return target;
        if (op["cascade"] === true) {
          const stack = [target];
          const seen = new Set(stack);
          while (stack.length) {
            const parent = stack.pop();
            for (const part of parts) {
              if (part.parent !== parent || seen.has(part.id)) continue;
              if (isProtected(part.id)) return part.id;
              seen.add(part.id);
              stack.push(part.id);
            }
          }
        }
        continue;
      }
      if (
        [
          "part.set",
          "part.rename",
          "part.transform",
          "sculpt.set",
          "sculpt.remove",
          "sculpt.at",
          "feature.set",
        ].includes(kind) &&
        typeof op["part"] === "string" &&
        isProtected(op["part"])
      )
        return op["part"];
    }
    return undefined;
  }

  function steerChanges(
    act: RunningAct,
    command: Record<string, unknown>,
  ): Record<string, unknown> {
    const base = store.read().document?.generation?.params;
    const ops = command["ops"];
    if (command["type"] !== "edit" || base === undefined || !Array.isArray(ops)) return command;
    return {
      ...command,
      ops: ops.map((op: unknown) => {
        if (!isJson(op) || !isJsonObject(op) || op["op"] !== "generation.steer") return op;
        const current = act.params ?? base;
        const next = op["params"] ?? null;
        if (op["merge"]) {
          act.params = mergePatch(current, next);
          return op;
        }
        const params = rebaseJson(base, current, next);
        act.params = params;
        const patch = mergeDiff(current, params);
        return patch === undefined ? { ...op, params } : { ...op, params: patch, merge: true };
      }),
    };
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
    const liveEntries = visible(agent.snapshot(), act.job.actor);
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
        values: compactValues(act.steps, liveEntries),
        appeared: compactAppeared(act.steps, liveEntries),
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
      completedSteps: act.completedSteps,
      ...(act.activity ? { activity: act.activity } : {}),
      ...(act.image && status === "completed" ? captureReply(act.image) : {}),
      ...(act.confirm ? { confirmLabel: act.confirm.label.slice(0, 500) } : {}),
      ...(store.read().selection ? { targetPartId: store.read().selection ?? "" } : {}),
    };
  }

  async function drive(job: RunningAct["job"], signal: AbortSignal) {
    if (active) throw new Error("Another workshop action is in progress.");
    if (store.read().handsOff) throw new Error(handsOffMessage);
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
      agentStage: store.read().stage,
      agentCue: hasViewportStep ? { actor: job.actor, text: "is using the viewport" } : null,
    });
    let stepUi: ReturnType<typeof captureUiPosition> | undefined;
    try {
      for (const step of steps) {
        signal.throwIfAborted();
        const rawSnapshot = agent.snapshot();
        if (rawSnapshot.some((entry) => entry.offPage && entry.ref === step.ref))
          throw new Error("That control is outside the visible workshop view.");
        stepUi = captureUiPosition(store.read());
        const prepared = prepareStep(step, visible(rawSnapshot, job.actor));
        acting = act;
        delete act.viewportActivity;
        delete act.viewportStepLabel;
        const previousConfirm = act.confirm;
        const runStep = () =>
          untilAborted(
            withAgentFrames(() => agent.act({ steps: [prepared.step] }, { signal })),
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
        if (!result.ok && !act.errors.length) {
          const recovered = recoverSnappedStep(
            prepared.step,
            result,
            visible(agent.snapshot(), job.actor),
          );
          if (recovered) {
            result = recovered.result;
            if (recovered.unchanged) act.unchangedSteps.add(act.completedSteps);
          }
        }
        if (!result.ok) store.set(stepUi);
        stepUi = undefined;
        let stepOutput: unknown = act.viewportStepLabel;
        if (stepOutput === undefined && result.ok && prepared.snapped)
          stepOutput = prepared.snapped;
        if (stepOutput === undefined && result.ok && prepared.step.action === "setQuery") {
          const targetRef = result.steps[0]?.ref ?? prepared.step.ref;
          const queryText =
            typeof prepared.step.args?.[0] === "string" ? prepared.step.args[0] : "";
          const matched = await untilAborted(
            agent.query({
              within: targetRef,
              ...(queryText ? { text: queryText } : {}),
            }),
            signal,
          );
          const first = Array.isArray(matched) ? matched[0] : undefined;
          if (first && Array.isArray(first.items))
            stepOutput = {
              items: first.items,
              ...(typeof first.more === "number" ? { more: first.more } : {}),
            };
        }
        act.steps.push(
          stepOutput !== undefined
            ? {
                ...result,
                steps: result.steps.map((item) => ({ ...item, result: stepOutput })),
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
      if (stepUi) store.set(stepUi);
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
        case "open": {
          if (!openCharacter) throw new Error("The workshop cannot open characters yet.");
          await untilAborted(openCharacter(job.documentId, controller.signal), controller.signal);
          await reply(job, { kind: "open", view: view() });
          break;
        }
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
          const resolvedWithin =
            typeof within === "string"
              ? (matchVisibleEntry(within, "setValue", visible(agent.snapshot(), job.actor))?.ref ??
                within)
              : undefined;
          const result = await untilAborted(
            agent.query({
              ...(typeof text === "string" ? { text } : {}),
              ...(resolvedWithin !== undefined ? { within: resolvedWithin } : {}),
              ...(typeof kind === "string" ? { kind } : {}),
              ...(typeof from === "number" ? { from } : {}),
            }),
            controller.signal,
          );
          const shown = Array.isArray(result) ? visible(result, job.actor) : undefined;
          let payload: unknown = shown ?? result;
          if (
            shown &&
            resolvedWithin === undefined &&
            typeof text === "string" &&
            shown.length <= 10
          ) {
            const expanded = [];
            for (const entry of shown) {
              if (
                typeof entry.more === "number" &&
                !entry.items?.length &&
                entry.component !== "more"
              ) {
                const listed = await untilAborted(
                  agent.query({ within: entry.ref }),
                  controller.signal,
                );
                expanded.push(Array.isArray(listed) && listed[0] ? listed[0] : entry);
              } else {
                expanded.push(entry);
              }
            }
            payload = expanded;
          }
          await reply(job, {
            kind: "query",
            result: json(payload),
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
    runAgentValue(action: EditAction, source: ActionSource) {
      if (source.source !== "agent")
        return Promise.reject(new Error("An agent field change needs an agent step."));
      return runEdit(action, source);
    },
    resetFieldAfterAct(reset: () => void) {
      if (!acting || acting.signal.aborted) reset();
      else acting.fieldResets.add(reset);
    },
    isTrusted,
    allows,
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
      }) => string | Promise<string>,
    ) {
      const act = acting;
      if (!act || act.closed || act.signal.aborted) throw new Error("No agent step is running.");
      if (store.read().handsOff) throw new Error(handsOffMessage);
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
          const label = output;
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
    setHandsOff(on: boolean, event: Event | null | undefined) {
      if (!isTrusted(event) || store.read().handsOff === on) return;
      store.set({ handsOff: on });
      if (on && active) {
        jobs.get(active.job.requestId)?.controller.abort(new Error(handsOffMessage));
        active.fieldResets.forEach((reset) => reset());
        active.fieldResets.clear();
      }
    },
    setOpener: (open: typeof openCharacter) => {
      openCharacter = open;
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
    setProtectedCheck: (check: ((partId: string) => boolean) | undefined) => {
      isProtected = check;
    },
    dispose() {
      unsubscribeStore();
      unsubscribeEvents();
      unsubscribeRequests();
      disconnect();
    },
  };
}

export type WindowSession = ReturnType<typeof createWindowSession>;
