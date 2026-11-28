import { isJson, isJsonObject, type Json } from "@irudd/document";
import { createAgent } from "@ui-sdk/react/agent";
import type {
  RevisionStamp,
  SessionDocumentRequest,
  SessionJob,
  SessionRequest,
  SessionView,
  SessionWindowResult,
} from "@irudd/workshop/wire";
import type { DesktopApi } from "../shared/api.js";
import type { WindowStore } from "./window-state.js";

type Agent = ReturnType<typeof createAgent>;
type Step = Parameters<Agent["act"]>[0]["steps"][number];
type StepResult = Awaited<ReturnType<Agent["act"]>>;

export type DocumentCommit = (
  command: Record<string, unknown>,
  label: string,
  base?: RevisionStamp,
) => Promise<boolean>;

export type ActionSource = { source?: string; event?: Event | null | undefined };
type EditAction = (commit: DocumentCommit, agent: boolean) => void | Promise<unknown>;

interface Confirm {
  label: string;
  decide: (approved: boolean) => void;
}

interface RunningAct {
  job: Extract<SessionJob, { kind: "act" }>;
  signal: AbortSignal;
  requests: SessionDocumentRequest[];
  work: Set<Promise<unknown>>;
  errors: string[];
  steps: StepResult[];
  completedSteps: number;
  activity?: string;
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

export function createWindowSession(
  api: Pick<
    DesktopApi,
    "sessionReady" | "sessionPublish" | "sessionRespond" | "onSessionEvent" | "onSessionRequest"
  >,
  store: WindowStore,
) {
  const jobs = new Map<string, AbortController>();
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
  let capture: (() => Promise<Uint8Array>) | undefined;
  let personCommit: DocumentCommit | undefined;

  const agent = createAgent({
    allow(step) {
      const act = acting;
      if (!act || act.signal.aborted || step.label === "Workshop stages") return false;
      if (step.label) act.activity = step.label.slice(0, 500);
      if (!step.confirm) return true;
      if (act.confirm) return false;
      return new Promise<boolean>((decide) => {
        act.confirm = { label: step.confirm ?? "", decide };
        void reply(act.job, outcome(act, "waiting-for-person"))
          .then((accepted) => {
            if (!accepted) jobs.get(act.job.requestId)?.abort();
          })
          .catch((error: unknown) => jobs.get(act.job.requestId)?.abort(error));
      });
    },
  });

  function view(): SessionView {
    const state = store.read();
    const selected = state.inspect;
    const draft = selected?.proposals.find((proposal) => proposal.status === "draft");
    const editing = state.stage !== "start" && !state.libraryOpen;
    return {
      stamp:
        selected?.document && selected.documentId === state.documentId
          ? { documentId: selected.documentId, revision: selected.revision }
          : null,
      stage: state.stage,
      selection: editing && state.selection ? { partId: state.selection } : null,
      tool: editing ? (state.shapeMode === "Select" ? state.tool : state.shapeMode) : null,
      camera: editing ? state.camera : null,
      tab: state.libraryOpen ? "library" : editing && state.inspectorOpen ? state.tab : null,
      control: state.control,
      pendingConfirm: state.session?.pendingConfirm ?? null,
      preview: draft ? { owner: draft.author, proposalId: draft.id, awaiting: "person" } : null,
      pins: state.session?.pins ?? [],
    };
  }

  function schedulePublish() {
    if (publishScheduled || !windowId) return;
    publishScheduled = true;
    queueMicrotask(() => {
      publishScheduled = false;
      if (!windowId) return;
      const next = view();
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

  function decide(approved: boolean) {
    const act = active;
    if (!act?.confirm || act.closed || act.answered !== undefined || !act.readyToSettle) return;
    act.answered = approved;
    act.confirm.decide(approved);
  }

  function onPersonInput(event: Event) {
    if (
      !event.isTrusted ||
      (event.target instanceof Element && event.target.closest("[data-session-confirm]"))
    )
      return;
    takeover ||= active !== undefined && !active.signal.aborted;
    if (active && !active.confirm)
      jobs.get(active.job.requestId)?.abort(new Error("The person took control."));
    store.set({ control: "person" });
    schedulePublish();
    clearTimeout(quietTimer);
    quietTimer = setTimeout(() => store.set({ control: "idle" }), 1_500);
  }

  const unsubscribeStore = store.subscribe(schedulePublish);
  const unsubscribeEvents = api.onSessionEvent(({ change }) => {
    if (change.kind === "state" && change.state.windowId === windowId) {
      if (active?.job.actId === change.state.pendingConfirm?.id && active)
        active.readyToSettle = true;
      store.set({ session: change.state });
    }
    if (
      change.kind === "confirm" &&
      change.status === "canceled" &&
      active?.job.actId === change.confirm.id
    )
      jobs.get(active.job.requestId)?.abort(new Error("The workshop confirmation was canceled."));
  });
  const unsubscribeRequests = api.onSessionRequest(handle);
  const personEvents = ["pointerdown", "wheel", "keydown", "input"];
  for (const event of personEvents)
    document.addEventListener(event, onPersonInput, { capture: true, passive: true });

  function disconnect() {
    registration++;
    registering = undefined;
    windowId = null;
    latest = "";
    takeover = false;
    lateActivity = undefined;
    for (const controller of jobs.values())
      controller.abort(new Error("The workshop project changed."));
    store.set({ session: null, agentStage: null });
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
      schedulePublish();
    } finally {
      if (registering === requests) {
        registering = undefined;
        requests.forEach(handle);
      }
    }
  }

  function runEdit(
    action: EditAction,
    source?: ActionSource,
    editsDocument = true,
  ): Promise<unknown> {
    const isPerson = source?.source !== "agent" && source?.event?.isTrusted;
    const act = isPerson ? undefined : acting;
    if (!act) {
      const commit = personCommit;
      if (source?.source === "agent" || source?.event?.isTrusted === false || !commit)
        return Promise.reject(new Error("There is no active workshop act for this edit."));
      return (async () => action(commit, false))();
    }
    const base = view().stamp;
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
      act.requests.push({ requestId: `desk-${crypto.randomUUID()}`, command: json(command) });
      return true;
    };
    const work = (async () => action(commit, true))();
    act.work.add(work);
    void work
      .catch((error: unknown) => act.errors.push(message(error)))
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
        steps: act.steps.flatMap((result, step) => result.steps.map((item) => ({ ...item, step }))),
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
      completedSteps: act.completedSteps,
      ...(act.activity ? { activity: act.activity } : {}),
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
      readyToSettle: false,
      closed: false,
    };
    active = act;
    store.set({ control: "agent", agentStage: store.read().stage });
    try {
      for (const step of steps) {
        signal.throwIfAborted();
        if (agent.snapshot().some((entry) => entry.offPage && entry.ref === step.ref))
          throw new Error("That control is outside the visible workshop view.");
        acting = act;
        const result = await untilAborted(agent.act({ steps: [step] }, { signal }), signal);
        acting = undefined;
        act.steps.push(result);
        while (act.work.size) await untilAborted(Promise.allSettled(act.work), signal);
        if (!result.ok || act.errors.length) break;
        act.completedSteps++;
        if (!act.confirm)
          await api.sessionRespond({
            kind: "act-progress",
            actId: job.actId,
            windowId: job.windowId,
            completedSteps: act.completedSteps,
          });
      }
      act.closed = true;
      if (!act.confirm) await reply(job, outcome(act, "completed"));
      else if (act.readyToSettle) await settle(act, act.answered === true && !act.errors.length);
    } catch (error) {
      if (act.work.size) act.errors.push("Unfinished character edits were dropped.");
      if (!act.confirm)
        throw act.errors.length ? new Error(`${message(error)} ${act.errors.join(" ")}`) : error;
      if (act.readyToSettle) await settle(act, false);
    } finally {
      acting = undefined;
      act.closed = true;
      act.confirm?.decide(false);
      active = undefined;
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
    });
  }

  function visible(entries: ReturnType<Agent["snapshot"]>) {
    return entries.filter((entry) => !entry.offPage);
  }

  function handle(job: SessionRequest) {
    if (registering && job.windowId !== windowId) {
      registering.push(job);
      return;
    }
    if (job.kind === "cancel") {
      jobs.get(job.requestId)?.abort(new Error("The host canceled the workshop action."));
      return;
    }
    if (job.windowId !== windowId) return;
    const controller = new AbortController();
    jobs.set(job.requestId, controller);
    const timer = setTimeout(
      () => controller.abort(new Error("The workshop action reached its deadline.")),
      Math.max(0, job.deadline - Date.now()),
    );
    const run = async () => {
      switch (job.kind) {
        case "act":
          await drive(job, controller.signal);
          break;
        case "read": {
          const { stage, libraryOpen } = store.read();
          const image =
            job.capture && stage !== "start" && !libraryOpen && capture
              ? await untilAborted(capture(), controller.signal)
              : null;
          await reply(job, {
            kind: "read",
            view: view(),
            snapshot: json(visible(agent.snapshot())),
            ...(image ? { imagePng: pngBase64(image) } : {}),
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
            result: json(Array.isArray(result) ? visible(result) : result),
          });
          break;
        }
      }
    };
    void run()
      .catch((error: unknown) =>
        api
          .sessionRespond({
            windowId: job.windowId,
            requestId: job.requestId,
            outcome: { ok: false, message: message(error) },
          })
          .catch(() => false),
      )
      .finally(() => {
        clearTimeout(timer);
        jobs.delete(job.requestId);
      });
  }

  return {
    connect,
    disconnect,
    decide,
    runEdit,
    setCapture: (value: typeof capture) => {
      capture = value;
    },
    setPersonCommit: (value: DocumentCommit) => {
      personCommit = value;
    },
    dispose() {
      unsubscribeStore();
      unsubscribeEvents();
      unsubscribeRequests();
      for (const event of personEvents) document.removeEventListener(event, onPersonInput, true);
      clearTimeout(quietTimer);
      disconnect();
    },
  };
}

export type WindowSession = ReturnType<typeof createWindowSession>;
