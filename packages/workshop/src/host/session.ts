import { randomUUID } from "node:crypto";
import { canonicalJson, decodeWith, isJsonObject, type Actor } from "@irudd/document";
import {
  SessionResponse,
  SessionUpdate,
  sessionAgentIdleMs,
  sessionCaptureLongEdge,
  sessionPersonQuietMs,
  sessionRequestMs,
  sessionStepsBytes,
  sessionWaitMs,
} from "../wire/session.js";
import type {
  ActRequest,
  ActResult,
  DraftOutcome,
  PreviewOutcome,
  QueryRequest,
  ReadSessionRequest,
  SessionActivity,
  SessionActSettled,
  SessionConfirm,
  SessionEvent,
  SessionImage,
  SessionJob,
  SessionMethodResults,
  SessionPresence,
  SessionRequest,
  SessionState,
  SessionView,
  SessionWaitKind,
  SessionWaitRequest,
  SessionWindowReply,
  SessionWindowResult,
} from "../wire/session.js";
import type { HostEvent } from "../wire/protocol.js";
import type { SteerEvent } from "../wire/steering.js";
import type { SessionDocumentResult } from "./session-documents.js";
import { SessionError } from "./session-error.js";

const historyLimit = 64;
const activityLimit = 24;
const agentActivityLimit = 8;
const defaultWaitEvents: ReadonlyArray<SessionWaitKind> = [
  "steer",
  "draft",
  "takeover",
  "confirm",
  "act",
  "state",
];
const maxImageBytes = 16 * 1024 * 1024;
const imageChunkBytes = 1024 * 1024;
const imageLifetimeMs = 60_000;
const pngHeader = Buffer.from("89504e470d0a1a0a", "hex");
const windowHint = "Ask the person to open the workshop on this project.";

const emptyView: SessionView = {
  stamp: null,
  stage: null,
  selection: null,
  highlight: null,
  camera: null,
  tool: null,
  tab: null,
  control: "idle",
  preview: null,
  pendingConfirm: null,
  pins: [],
};

export interface SessionWindow {
  request(request: SessionRequest): boolean;
  event(event: SessionEvent): void;
}

export interface WindowRegistration {
  readonly windowId: string;
  readonly state: SessionState;
  publish(update: SessionUpdate): SessionState;
  respond(response: SessionResponse): boolean;
  close(): void;
}

interface Registration {
  readonly id: string;
  readonly owner: string;
  readonly actor: Actor;
  readonly window: SessionWindow;
  readonly inProcess: boolean;
  readonly registeredAt: number;
}

interface Participant {
  readonly actor: Actor;
  readonly send: (event: HostEvent) => boolean;
  status: SessionPresence["status"];
  lastActiveAt: number;
  focusPartId: string | null;
  idleTimer?: ReturnType<typeof setTimeout>;
}

interface Pending {
  readonly window: Registration;
  readonly owner: string;
  readonly job: SessionJob;
  finish(result: SessionWindowReply["outcome"] | SessionError): void;
}

interface WaitCriteria {
  readonly owner: string;
  readonly actor: Actor;
  readonly after: number;
  readonly kinds: ReadonlyArray<SessionWaitKind>;
  readonly defaults: boolean;
}

interface Waiter extends WaitCriteria {
  readonly id: string | undefined;
  finish(result: SessionEvent | SessionError | null): void;
}

interface Image {
  readonly ref: SessionImage;
  readonly owner: string;
  readonly bytes: Buffer;
  readonly expires: number;
}

type Job =
  | {
      readonly kind: "read";
      readonly capture: NonNullable<ReadSessionRequest["capture"]>;
      readonly captureLongEdge: typeof sessionCaptureLongEdge;
    }
  | { readonly kind: "query"; readonly query: QueryRequest }
  | {
      readonly kind: "act";
      readonly actId: string;
      readonly act: ActRequest;
      readonly captureLongEdge: typeof sessionCaptureLongEdge;
    };

type ApplyDocuments = (
  stamp: ActRequest["stamp"],
  requests: ActResult["requests"],
  isActive: () => boolean,
) => Promise<SessionDocumentResult>;

interface ActiveAct {
  readonly id: string;
  readonly owner: string;
  readonly actor: Actor;
  readonly window: Registration;
  readonly request: ActRequest;
  readonly apply: ApplyDocuments;
  canceled?: SessionError;
  confirmation?: SessionConfirm;
  preview?: PreviewOutcome;
  phase: "driving" | "confirming" | "settling";
  result: ActResult["result"];
  requests: ActResult["requests"];
  completedSteps: number;
  viewSteps: { labels: string[]; camera: SessionView["camera"] };
  targetPartId: string | null;
}

const byteLength = (value: unknown): number => Buffer.byteLength(JSON.stringify(value));
const changedWindow = () =>
  new SessionError("WindowLost", "The workshop window was replaced or closed.");
const lostConnection = () => new SessionError("ConnectionLost", "The session connection closed.");

export class LiveSession {
  private readonly instance: string;
  private readonly requestMs: number;
  private readonly now: () => number;
  private sequence = 0;
  private currentWindow: Registration | undefined;
  private view = emptyView;
  private activity: SessionState["activity"] = [];
  private readonly agents = new Map<string, Participant>();
  private readonly history = new Map<SessionWaitKind, SessionEvent[]>();
  private readonly evicted = new Map<SessionWaitKind, Map<string, number>>();
  private readonly waiters = new Map<string, Waiter>();
  private readonly actOwners = new WeakMap<SessionEvent, string>();
  private latestWaitState: SessionEvent | undefined;
  private readonly pending = new Map<string, Pending>();
  private readonly images = new Map<string, Image>();
  private activeAct: ActiveAct | undefined;
  private lastPersonInput: number | null = null;
  private controlReadyTimer: ReturnType<typeof setTimeout> | undefined;
  private controlSince: number | null = null;
  private lastDriver: Actor | null = null;
  private stopped = false;

  constructor(
    instance: string,
    timing: { readonly requestMs?: number; readonly now?: () => number } = {},
  ) {
    this.instance = instance;
    this.requestMs = timing.requestMs ?? sessionRequestMs;
    this.now = timing.now ?? Date.now;
  }

  register(
    owner: string,
    actor: Actor,
    window: SessionWindow,
    inProcess = false,
  ): WindowRegistration {
    if (this.stopped) throw lostConnection();
    if (this.currentWindow?.inProcess && !inProcess)
      throw new SessionError(
        "WindowAlreadyRegistered",
        "The workshop's local window is already registered.",
      );
    const registration: Registration = {
      id: randomUUID(),
      owner,
      actor,
      window,
      inProcess,
      registeredAt: this.now(),
    };
    this.resetWindow();
    this.currentWindow = registration;
    const state = this.changed(true);
    return {
      windowId: registration.id,
      state,
      publish: (update) => this.publish(owner, update),
      respond: (response) => this.respond(owner, response),
      close: () => void this.unregister(owner, registration.id),
    };
  }

  unregister(owner: string, windowId: string): boolean {
    if (this.currentWindow?.owner !== owner || this.currentWindow.id !== windowId) return false;
    this.resetWindow();
    this.changed(true);
    return true;
  }

  connected(owner: string, participant: Pick<Participant, "actor" | "send">): void {
    if (this.stopped) return;
    this.agents.set(owner, {
      ...participant,
      status: "ready",
      focusPartId: null,
      lastActiveAt: this.now(),
    });
    this.touch(owner, "ready");
    this.changed();
  }

  hasAgent(owner: string | undefined): boolean {
    return owner !== undefined && this.agents.has(owner);
  }

  revoke(agentId: string): void {
    for (const [owner, { actor }] of this.agents)
      if (actor.id === agentId) this.disconnected(owner);
  }

  disconnected(owner: string): void {
    if (this.activeAct?.owner === owner) this.cancelAct(lostConnection());
    for (const pending of this.pending.values())
      if (pending.owner === owner) pending.finish(lostConnection());
    this.waiters.get(owner)?.finish(lostConnection());

    if (this.currentWindow?.owner === owner) this.unregister(owner, this.currentWindow.id);
    const agent = this.agents.get(owner);
    clearTimeout(agent?.idleTimer);
    if (this.agents.delete(owner)) this.changed();
  }

  stop(): void {
    this.stopped = true;
    this.resetWindow();
    for (const waiter of this.waiters.values()) waiter.finish(lostConnection());
    for (const agent of this.agents.values()) clearTimeout(agent.idleTimer);
    this.agents.clear();
    this.history.clear();
    this.evicted.clear();
  }

  steer(steer: SteerEvent): void {
    if (this.stopped) return;
    const history = this.history.get("steer") ?? [];
    const existing = (event: SessionEvent) =>
      event.change.kind === "steer" && event.change.steer.messageId === steer.messageId;
    if (
      [
        "acknowledged",
        "proposed",
        "proposal-discarded",
        "proposal-superseded",
        "applied",
        "revoked",
        "cancelled",
      ].includes(steer.status)
    ) {
      this.history.set(
        "steer",
        history.filter((event) => !existing(event)),
      );
    } else if (!history.some(existing)) {
      this.emit({ kind: "steer", steer });
    }
  }

  draft(actor: Actor, proposalId: string, version: number, outcome: DraftOutcome): void {
    if (!this.stopped && actor.kind === "agent")
      this.emit({ kind: "draft", actor, proposalId, version, outcome });
  }

  publish(owner: string, raw: SessionUpdate): SessionState {
    const update = decodeWith(SessionUpdate, raw);
    if (!update.ok) throw new SessionError("InvalidArgument", "Invalid workshop session update.");
    const { windowId, view, takeover, activity } = update.value;
    const window = this.currentWindow;
    if (window?.owner !== owner || window.id !== windowId)
      throw new SessionError("Forbidden", "Only the registered window may publish session state.");
    return this.updateView(window, view, takeover ?? false, activity);
  }

  respond(owner: string, raw: SessionResponse): boolean {
    const response = decodeWith(SessionResponse, raw);
    if (!response.ok)
      throw new SessionError("InvalidArgument", "Invalid workshop session response.");
    const { windowId } = response.value;
    if ("kind" in response.value) {
      const active = this.activeAct;
      if (
        !active ||
        active.id !== response.value.actId ||
        this.currentWindow?.owner !== owner ||
        this.currentWindow.id !== windowId ||
        active.window !== this.currentWindow ||
        active.canceled
      )
        return false;
      if (response.value.kind === "act-progress") {
        if (active.phase !== "driving") return false;
        const previous = active.completedSteps;
        this.progress(active, response.value.completedSteps, response.value.result);
        const activity = response.value.activity;
        if (activity && active.completedSteps > previous) {
          const labels = active.viewSteps.labels;
          if (labels.length < 8 && labels.at(-1) !== activity.label) labels.push(activity.label);
          active.viewSteps.camera = activity.camera;
          active.targetPartId = activity.targetPartId;
        }
        return true;
      }
      if (active.phase !== "confirming" || !active.confirmation) return false;
      void this.settle(active, active.confirmation, response.value);
      return true;
    }
    const { requestId, outcome } = response.value;
    const pending = this.pending.get(requestId);
    if (!pending || pending.window.owner !== owner || pending.window.id !== windowId) return false;
    if (outcome.ok && outcome.value.kind !== pending.job.kind)
      throw new SessionError(
        "InvalidArgument",
        "The response must match the session request kind.",
      );
    pending.finish(outcome);
    return true;
  }

  async read(
    owner: string,
    actor: Actor,
    input: ReadSessionRequest,
    imageOwner: string,
  ): Promise<SessionMethodResults["session.read"]> {
    const window = this.currentWindow;
    if (!window) {
      this.touch(owner, "ready");
      return {
        state: this.forActor(this.state(), actor),
        snapshot: null,
        window: "closed",
        hint: windowHint,
        ...(input.capture ? { imageError: "No viewport: workshop window closed" } : {}),
      };
    }
    const previous = this.view;
    this.mark(owner, "looking");
    try {
      const response = await this.request(window, owner, actor, {
        kind: "read",
        capture: input.capture ?? false,
        captureLongEdge: sessionCaptureLongEdge,
      });
      if (window !== this.currentWindow) throw changedWindow();
      this.checkViewSize(response.view);
      if (previous === this.view) this.updateView(window, response.view, false);
      if (this.activeAct?.owner !== owner) this.touch(owner, "ready", focusPart(response.view));
      const image =
        input.capture && response.imagePng
          ? this.keepImage(imageOwner, this.imageBytes(response.imagePng), response.imageDetails)
          : undefined;
      if (image && actor.kind === "agent") this.recordCapture(actor, response.view);
      const state = this.forActor(this.changed(), actor);
      const sameStamp =
        state.stamp?.documentId === response.view.stamp?.documentId &&
        state.stamp?.revision === response.view.stamp?.revision;
      return {
        state: {
          ...state,
          ...(sameStamp && response.parts ? { parts: response.parts } : {}),
        },
        snapshot: response.snapshot,
        ...(image ? { image } : {}),
        ...(!image && input.capture
          ? { imageError: response.imageError ?? "No viewport: capture unavailable" }
          : {}),
      };
    } finally {
      if (this.agents.get(owner)?.status === "looking") this.mark(owner, "ready");
    }
  }

  async query(
    owner: string,
    actor: Actor,
    query: QueryRequest,
  ): Promise<SessionMethodResults["session.query"]> {
    if (byteLength(query.query) > sessionStepsBytes) throw this.tooLarge();
    this.mark(owner, "looking");
    try {
      const response = await this.request(this.requireWindow(), owner, actor, {
        kind: "query",
        query,
      });
      return { result: response.result };
    } finally {
      if (this.agents.get(owner)?.status === "looking") this.mark(owner, "ready");
    }
  }

  async act(
    owner: string,
    actor: Actor,
    act: ActRequest,
    imageOwner: string,
    apply: ApplyDocuments,
  ): Promise<ActResult> {
    const window = this.requireWindow();
    if (this.view.control === "person" || this.personCoolingDown())
      throw new SessionError(
        "PersonDriving",
        "The person is driving the workshop. Wait until they stop interacting, then read the workshop before trying again.",
      );
    if (this.activeAct)
      throw new SessionError(
        "SessionBusy",
        `${this.activeAct.actor.name ?? this.activeAct.actor.id} has an action in progress in the workshop.`,
      );
    if (this.view !== emptyView && !this.sameDocument(act.stamp))
      throw new SessionError(
        "SessionStale",
        act.stamp === null && this.view.stamp !== null
          ? "A document is open. Pass state.stamp from your latest session_read."
          : "The active document changed. Read the workshop again.",
        this.view.stamp,
      );
    const active: ActiveAct = {
      id: randomUUID(),
      owner,
      actor,
      window,
      request: act,
      apply,
      phase: "driving",
      result: null,
      requests: [],
      completedSteps: 0,
      viewSteps: { labels: [], camera: null },
      targetPartId: focusPart(this.view),
    };
    this.activeAct = active;
    this.touch(
      owner,
      act.intent === "draft" ? "drafting" : act.intent === "look" ? "looking" : "pointing",
      active.targetPartId,
    );
    this.changed();
    try {
      const response = await this.request(window, owner, actor, {
        kind: "act",
        actId: active.id,
        act,
        captureLongEdge: sessionCaptureLongEdge,
      });
      this.progress(
        active,
        response.completedSteps ?? (response.status === "completed" ? act.steps.length : 0),
        response.result,
      );
      if (response.preview) active.preview = response.preview;
      active.requests = response.requests;
      active.targetPartId = response.targetPartId ?? active.targetPartId;
      if (active.canceled) return this.endAct(active, "canceled", undefined, active.canceled);
      const bytes =
        response.imagePng === undefined ? undefined : this.imageBytes(response.imagePng);
      if (response.status === "waiting-for-person") {
        const confirm = {
          id: active.id,
          actor,
          label: response.confirmLabel ?? "Confirm the workshop action",
        };
        active.phase = "confirming";
        active.confirmation = confirm;
        this.touch(owner, "waiting", active.targetPartId);
        this.changed();
        this.emit({ kind: "confirm", confirm, status: "pending" }, active.owner);
        return {
          ...this.outcome(active, "waiting-for-person"),
          confirmId: confirm.id,
          ...(bytes ? { image: this.keepImage(imageOwner, bytes, response.imageDetails) } : {}),
        };
      }
      const applied = await this.applyAct(active);
      const image =
        bytes && !active.canceled
          ? this.keepImage(imageOwner, bytes, response.imageDetails)
          : undefined;
      return this.endAct(
        active,
        active.canceled ? "canceled" : "completed",
        applied,
        active.canceled,
        response.activity,
        image,
      );
    } catch (error) {
      const failure = active.canceled ?? (error instanceof SessionError ? error : undefined);
      if (
        failure &&
        (active.canceled || failure._tag === "WindowLost" || failure._tag === "SessionTimeout")
      )
        return this.endAct(active, "canceled", undefined, failure);
      this.endAct(
        active,
        "failed",
        undefined,
        failure ?? new SessionError("HostFailed", String(error)),
      );
      throw error;
    }
  }

  wait(
    owner: string,
    actor: Actor,
    input: SessionWaitRequest,
  ): Promise<SessionMethodResults["session.wait"]> {
    const { after, for: kinds = defaultWaitEvents, timeoutMs = sessionWaitMs } = input;
    const sequence = eventSequence(after);
    if (
      !after.startsWith(this.instance + ":") ||
      sequence > this.sequence ||
      kinds.some((kind) => sequence < this.evictedFor(kind, actor))
    )
      throw new SessionError(
        "SessionCursorExpired",
        "The cursor may be stale after a host restart. Call session_read for a current cursor.",
      );
    this.waiters.get(owner)?.finish(null);
    const criteria = { owner, actor, kinds, after: sequence, defaults: input.for === undefined };
    const event = kinds
      .map((kind) => {
        const history =
          kind === "state" && criteria.defaults && this.latestWaitState
            ? [this.latestWaitState]
            : this.history.get(kind);
        return history?.find((entry) => this.matchesWait(entry, criteria));
      })
      .filter((entry) => entry !== undefined)
      .sort((a, b) => eventSequence(a.cursor) - eventSequence(b.cursor))[0];
    if (event || timeoutMs === 0)
      return Promise.resolve({
        cursor: event?.cursor ?? this.cursor(),
        event: event ? this.eventFor(event, actor) : null,
      });
    return new Promise((resolve, reject) => {
      const waiter: Waiter = {
        ...criteria,
        id: input.waitId,
        finish: (next) => {
          clearTimeout(timer);
          this.waiters.delete(owner);
          if (next instanceof SessionError) reject(next);
          else
            resolve({
              cursor: next?.cursor ?? this.cursor(),
              event: next ? this.eventFor(next, actor) : null,
            });
        },
      };
      const timer = setTimeout(() => waiter.finish(null), timeoutMs);
      this.waiters.set(owner, waiter);
    });
  }

  cancelWait(owner: string, waitId: string): boolean {
    const waiter = this.waiters.get(owner);
    if (waiter?.id !== waitId) return false;
    waiter.finish(null);
    return true;
  }

  private matchesWait(event: SessionEvent, wait: WaitCriteria): boolean {
    const kind = event.change.kind;
    if (
      wait.after >= eventSequence(event.cursor) ||
      !wait.kinds.includes(kind) ||
      !this.visible(event, wait.actor)
    )
      return false;
    if (!wait.defaults) return true;
    if (kind === "state") return event === this.latestWaitState;
    return this.actOwners.get(event) !== wait.owner;
  }

  image(owner: string, id: string, offset: number): SessionMethodResults["session.image"] {
    const image = this.images.get(id);
    if (!image || image.owner !== owner || image.expires <= this.now())
      throw new SessionError(
        "SessionImageMissing",
        "The viewport image expired or is unavailable.",
      );
    if (offset >= image.bytes.length)
      throw new SessionError("InvalidArgument", "The offset is outside the viewport image.");
    const end = Math.min(offset + imageChunkBytes, image.bytes.length);
    return {
      ...image.ref,
      offset,
      base64: image.bytes.toString("base64", offset, end),
      done: end === image.bytes.length,
    };
  }

  private async settle(
    active: ActiveAct,
    confirm: SessionConfirm,
    response: SessionActSettled,
  ): Promise<void> {
    active.phase = "settling";
    this.progress(active, response.completedSteps ?? active.completedSteps, response.result);
    if (response.decision === "declined") {
      this.emit({ kind: "confirm", confirm, status: "declined" });
      this.endAct(active, "declined", undefined, undefined, "Declined the workshop action");
      return;
    }
    this.touch(active.owner, "drafting", active.targetPartId);
    this.changed();
    this.emit({ kind: "confirm", confirm, status: "confirmed" });
    const before = new Map(
      active.requests.map((request) => [request.requestId, canonicalJson(request.command)]),
    );
    const after = (response.requests ?? []).filter(
      (request) => canonicalJson(request.command) !== before.get(request.requestId),
    );
    if (response.preview) active.preview = response.preview;
    active.requests = [...active.requests, ...after];
    try {
      const applied = await this.applyAct(active);
      this.endAct(
        active,
        active.canceled ? "canceled" : "completed",
        applied,
        active.canceled,
        "Confirmed the workshop action",
      );
    } catch (error) {
      const failure =
        error instanceof SessionError ? error : new SessionError("HostFailed", String(error));
      this.endAct(
        active,
        active.canceled ? "canceled" : "failed",
        undefined,
        active.canceled ?? failure,
      );
    }
  }

  private applyAct(active: ActiveAct): Promise<SessionDocumentResult> {
    if (
      active.requests.length &&
      this.view !== emptyView &&
      !this.sameDocument(active.request.stamp)
    )
      throw new SessionError(
        "SessionStale",
        "The active document changed. Read the workshop again.",
        this.view.stamp,
      );
    if (active.requests.length) {
      if (active.request.intent !== "draft")
        throw new SessionError("Forbidden", 'Use intent "draft" to submit character edits.');
      this.touch(active.owner, "drafting", active.targetPartId);
      this.changed();
    }
    return active.apply(active.request.stamp, active.requests, () => active.canceled === undefined);
  }

  private progress(
    active: ActiveAct,
    completedSteps: number,
    result: ActResult["result"] | undefined,
  ): void {
    active.completedSteps = Math.max(
      active.completedSteps,
      Math.min(active.request.steps.length, completedSteps),
    );
    if (result !== undefined) active.result = result;
  }

  private outcome(
    active: ActiveAct,
    status: ActResult["status"],
    applied?: SessionDocumentResult,
    reason?: SessionError,
  ): ActResult {
    return {
      actId: active.id,
      status,
      result: active.result,
      requests: active.requests,
      applied: applied?.applied ?? [],
      submitted: applied?.applied.some((value) => value.kind !== "rejected") ?? false,
      completedSteps: active.completedSteps,
      cursor: this.cursor(),
      stamp: applied ? applied.stamp : reason?.stamp === undefined ? this.view.stamp : reason.stamp,
      draftId: applied?.draftId ?? null,
      replaced: applied?.replaced ?? false,
      ...(active.preview ? { preview: active.preview } : {}),
      ...(active.confirmation ? { confirmId: active.confirmation.id } : {}),
      ...(reason ? { reason: { _tag: reason._tag, message: reason.message } } : {}),
    };
  }

  private endAct(
    active: ActiveAct,
    status: ActResult["status"],
    applied?: SessionDocumentResult,
    reason?: SessionError,
    label?: string,
    image?: SessionImage,
  ): ActResult {
    const rejected = applied?.applied.find(
      (value) =>
        value.kind === "rejected" &&
        (!value.diagnostics.length || value.diagnostics.some(({ code }) => code !== "no-change")),
    );
    if (
      applied?.applied.length &&
      !rejected &&
      applied.applied.every((item) => item.kind === "rejected")
    ) {
      const result = isJsonObject(active.result) ? active.result : {};
      active.result = { ...result, unchanged: true };
    }
    if (rejected?.kind === "rejected" && status === "completed") {
      status = "failed";
      const message = (
        rejected.diagnostics.map((diagnostic) => diagnostic.message).join(" ") ||
        "The document refused the edit."
      ).slice(0, 400);
      reason = new SessionError("SessionEditRefused", message);
      const result = isJsonObject(active.result) ? active.result : {};
      active.result = {
        ...result,
        ok: false,
        error: { step: Math.max(0, active.completedSteps - 1), message },
      };
    }
    if (applied?.replaced && applied.draftId) {
      const latest = applied.applied.findLast((item) => item.kind !== "rejected");
      const proposal = latest?.receipt.proposal;
      if (proposal) this.draft(active.actor, proposal.id, proposal.version, "replaced");
    }
    if (this.activeAct === active) this.activeAct = undefined;
    const presenceChanged = this.touch(active.owner, "ready", active.targetPartId);
    const stamp = applied?.stamp;
    if (this.currentWindow === active.window) {
      if (stamp && this.sameDocument(stamp) && stamp.revision > (this.view.stamp?.revision ?? 0)) {
        const result = applied?.applied.findLast(
          (item) =>
            item.kind !== "rejected" &&
            item.receipt.appended &&
            item.receipt.revision === stamp.revision,
        );
        const parts = result?.kind !== "rejected" ? result?.receipt.affectedParts : undefined;
        const { affectedParts: _previousParts, ...view } = this.view;
        this.view = { ...view, stamp, ...(parts ? { affectedParts: parts } : {}) };
      }
      const kind =
        reason?._tag === "PersonTookControl" || reason?._tag === "PersonDriving"
          ? "takeover"
          : active.confirmation
            ? "confirm"
            : status !== "completed" || rejected
              ? "refused"
              : applied?.draftId
                ? "draft"
                : applied?.applied.some((value) => value.kind !== "rejected")
                  ? "edit"
                  : "look";
      const steps = active.viewSteps.labels.join(" · ");
      this.record(
        active.actor,
        kind,
        rejected && reason
          ? `${label ?? "Edit"} was refused: ${reason.message}`.slice(0, 500)
          : (reason?.message ??
              (kind === "look" && steps ? steps : (label ?? "Acted in the workshop"))),
        active.targetPartId,
        applied?.draftId ?? null,
        kind === "look" && steps ? active.viewSteps.camera : this.view.camera,
      );
      this.changed();
    } else if (presenceChanged) this.changed();
    const result = {
      ...this.outcome(active, status, applied, reason),
      cursor: this.nextCursor(),
      ...(image ? { image } : {}),
    };
    const event: SessionEvent = {
      t: "event",
      event: "session",
      cursor: result.cursor,
      change: { kind: "act", actor: active.actor, act: result },
    };
    this.actOwners.set(event, active.owner);
    this.publishEvent(event);
    return result;
  }

  private request<J extends Job>(
    window: Registration,
    owner: string,
    actor: Actor,
    job: J,
  ): Promise<Extract<SessionWindowResult, { kind: J["kind"] }>>;
  private request(
    window: Registration,
    owner: string,
    actor: Actor,
    job: Job,
  ): Promise<SessionWindowResult> {
    if (this.pending.size >= 32)
      throw new SessionError("SessionBusy", "The workshop has too many pending requests.");
    const requestId = job.kind === "act" ? job.actId : randomUUID();
    const windowId = window.id;
    const request: SessionJob = {
      ...job,
      requestId,
      windowId,
      actor,
      deadline: this.now() + this.requestMs,
    };
    return new Promise((resolve, reject) => {
      const pending: Pending = {
        window,
        owner,
        job: request,
        finish: (outcome) => {
          if (!this.pending.delete(requestId)) return;
          clearTimeout(timer);
          if (outcome instanceof SessionError) {
            reject(outcome);
            this.sendRequest(window, { kind: "cancel", requestId, windowId });
          } else if (outcome.ok) resolve(outcome.value);
          else reject(new SessionError("WindowFailed", outcome.message));
        },
      };
      const timer = setTimeout(
        () =>
          pending.finish(
            new SessionError(
              "SessionTimeout",
              job.kind === "act"
                ? "The workshop window did not answer before the deadline. No document requests were submitted. Read the workshop before retrying."
                : "The workshop window did not answer before the deadline. Read the workshop before retrying.",
            ),
          ),
        this.requestMs,
      );
      this.pending.set(requestId, pending);
      if (!this.sendRequest(window, request)) pending.finish(changedWindow());
    });
  }

  private sendRequest(window: Registration, request: SessionRequest): boolean {
    try {
      return window.window.request(request);
    } catch {
      return false;
    }
  }

  private requireWindow(): Registration {
    if (!this.currentWindow) throw new SessionError("WindowUnavailable", windowHint);
    return this.currentWindow;
  }

  private resetWindow(): void {
    this.currentWindow = undefined;
    this.view = emptyView;
    this.activity = [];
    this.images.clear();
    this.lastPersonInput = null;
    clearTimeout(this.controlReadyTimer);
    this.cancelAct(changedWindow());
    for (const pending of this.pending.values()) pending.finish(changedWindow());
  }

  private cancelAct(error: SessionError): void {
    const active = this.activeAct;
    if (!active || active.canceled) return;
    active.canceled = error;
    this.pending.get(active.id)?.finish(error);
    if (active.phase !== "confirming" || !active.confirmation) return;
    this.sendRequest(active.window, {
      kind: "cancel",
      requestId: active.id,
      windowId: active.window.id,
    });
    this.emit({ kind: "confirm", confirm: active.confirmation, status: "canceled" });
    this.endAct(active, "canceled", undefined, error);
  }

  private checkViewSize(view: SessionView): void {
    if (byteLength(view) > sessionStepsBytes || byteLength(view.camera) > 2048)
      throw new SessionError("InvalidArgument", "The session view exceeds its size limit.");
  }

  private tooLarge(): SessionError {
    return new SessionError(
      "InvalidArgument",
      `Session steps or query exceed ${sessionStepsBytes} UTF-8 bytes.`,
    );
  }

  private imageBytes(base64: string): Buffer {
    if (base64.length > Math.ceil(maxImageBytes / 3) * 4)
      throw new SessionError("InvalidArgument", "The viewport image exceeds 16 MiB.");
    const bytes = Buffer.from(base64, "base64");
    if (
      bytes.length < 33 ||
      bytes.length > maxImageBytes ||
      !bytes.subarray(0, pngHeader.length).equals(pngHeader) ||
      bytes.toString("ascii", 12, 16) !== "IHDR"
    )
      throw new SessionError(
        "InvalidArgument",
        "The viewport image must be a PNG of at most 16 MiB.",
      );
    const width = bytes.readUInt32BE(16);
    const height = bytes.readUInt32BE(20);
    if (!width || !height || Math.max(width, height) > sessionCaptureLongEdge)
      throw new SessionError(
        "InvalidArgument",
        `Keep the viewport PNG's long edge at or below ${sessionCaptureLongEdge} pixels.`,
      );
    return bytes;
  }

  private keepImage(
    owner: string,
    bytes: Buffer,
    details: Pick<SessionImage, "overlays" | "reason" | "caption"> = { overlays: "scene-only" },
  ): SessionImage {
    const now = this.now();
    for (const [id, image] of this.images)
      if (image.owner === owner || image.expires <= now) this.images.delete(id);
    const oldest = this.images.keys().next();
    if (this.images.size >= 4 && !oldest.done) this.images.delete(oldest.value);
    const ref = {
      id: randomUUID(),
      mediaType: "image/png",
      byteLength: bytes.length,
      width: bytes.readUInt32BE(16),
      height: bytes.readUInt32BE(20),
      ...details,
    } as const;
    this.images.set(ref.id, { ref, owner, bytes, expires: now + imageLifetimeMs });
    return ref;
  }

  private recordCapture(actor: Actor, view: SessionView): void {
    const label = "Looked at your view";
    const now = this.now();
    this.activity = this.activity.filter(
      (entry) =>
        entry.actor.kind !== actor.kind ||
        entry.actor.id !== actor.id ||
        entry.label !== label ||
        now - entry.at >= 3_000,
    );
    this.record(actor, "look", label, focusPart(view), null, view.camera);
  }

  private record(
    actor: Actor,
    kind: SessionActivity["kind"],
    label: string,
    targetPartId = focusPart(this.view),
    proposalId: string | null = null,
    camera = this.view.camera,
  ): void {
    this.activity = [
      ...this.activity.slice(1 - activityLimit),
      {
        actor,
        at: this.now(),
        kind,
        label: label.slice(0, 500),
        targetPartId,
        proposalId,
        revision: this.view.stamp?.revision ?? null,
        camera,
      },
    ];
  }

  private cursor(): string {
    return `${this.instance}:${this.sequence}`;
  }

  private nextCursor(): string {
    this.sequence++;
    return this.cursor();
  }

  private state(): SessionState {
    const window = this.currentWindow;
    const agents = new Map<string, SessionPresence>();
    for (const { actor, status, lastActiveAt, focusPartId } of this.agents.values()) {
      const prior = agents.get(actor.id);
      if (!prior || lastActiveAt >= prior.lastActiveAt)
        agents.set(actor.id, { actor, status, lastActiveAt, focusPartId });
    }
    const driver = this.driver();
    return {
      ...this.view,
      cursor: this.cursor(),
      windowId: window?.id ?? null,
      control: driver?.kind === "human" ? "person" : driver ? "agent" : "idle",
      pendingConfirm:
        this.activeAct?.phase === "confirming" ? (this.activeAct.confirmation ?? null) : null,
      driver,
      controlSince: this.controlSince,
      quietUntil: this.quietUntil(),
      participants: [
        ...(window
          ? [
              {
                actor: window.actor,
                status: "ready" as const,
                focusPartId: focusPart(this.view),
                lastActiveAt: this.lastPersonInput ?? window.registeredAt,
              },
            ]
          : []),
        ...agents.values(),
      ],
      activity: this.activity,
    };
  }

  private driver(): Actor | null {
    if (!this.currentWindow) return null;
    if (this.view.control === "person") return this.currentWindow.actor;
    return this.activeAct?.phase === "driving" && !this.activeAct.canceled
      ? this.activeAct.actor
      : null;
  }

  private changed(wakeWaiters = false): SessionState {
    const driver = this.driver();
    if (driver?.kind !== this.lastDriver?.kind || driver?.id !== this.lastDriver?.id) {
      this.lastDriver = driver;
      this.controlSince = this.now();
    }
    const cursor = this.nextCursor();
    const state = this.state();
    const event: SessionEvent = {
      t: "event",
      event: "session",
      cursor,
      change: { kind: "state", state },
    };
    if (wakeWaiters) this.latestWaitState = event;
    this.publishEvent(event);
    return state;
  }

  private forActor(state: SessionState, actor: Actor): SessionState {
    return actor.kind === "human"
      ? state
      : {
          ...state,
          activity: state.activity
            .filter(({ actor: author }) => author.kind !== actor.kind || author.id !== actor.id)
            .slice(-agentActivityLimit),
        };
  }

  private eventFor(event: SessionEvent, actor: Actor): SessionEvent {
    return event.change.kind === "state"
      ? { ...event, change: { kind: "state", state: this.forActor(event.change.state, actor) } }
      : event;
  }

  private audience(event: SessionEvent): string {
    const { change } = event;
    if (change.kind === "steer") return change.steer.agent;
    if (change.kind === "confirm") return change.confirm.actor.id;
    if (change.kind === "act" || change.kind === "draft") return change.actor.id;
    return "";
  }

  private visible(event: SessionEvent, actor: Actor): boolean {
    if (actor.kind === "human") return event.change.kind !== "act";
    const target = this.audience(event);
    return target === "" || target === actor.id;
  }

  private evictedFor(kind: SessionWaitKind, actor: Actor): number {
    if (kind === "state" || (kind === "act" && actor.kind === "human")) return 0;
    const evicted = this.evicted.get(kind);
    if (!evicted) return 0;
    return Math.max(
      evicted.get("") ?? 0,
      evicted.get(actor.kind === "human" ? "*" : actor.id) ?? 0,
    );
  }

  private emit(change: SessionEvent["change"], actOwner?: string): void {
    const event: SessionEvent = { t: "event", event: "session", cursor: this.nextCursor(), change };
    if (actOwner !== undefined) this.actOwners.set(event, actOwner);
    this.publishEvent(event);
  }

  private publishEvent(event: SessionEvent): void {
    if (this.stopped) return;
    const kind = event.change.kind;
    const history = this.history.get(kind) ?? [];
    history.push(event);
    this.history.set(kind, history);
    if (history.length > (kind === "state" ? 1 : historyLimit)) {
      const removed = history.shift();
      if (removed && kind !== "state") {
        const evicted = this.evicted.get(kind) ?? new Map<string, number>();
        const sequence = eventSequence(removed.cursor);
        evicted.set(this.audience(removed), sequence);
        evicted.set("*", sequence);
        this.evicted.set(kind, evicted);
      }
    }
    for (const waiter of this.waiters.values())
      if (this.matchesWait(event, waiter)) waiter.finish(event);
    try {
      if (kind !== "act") this.currentWindow?.window.event(event);
    } catch {}
    for (const agent of this.agents.values())
      if (this.visible(event, agent.actor)) agent.send(this.eventFor(event, agent.actor));
  }

  private updateView(
    window: Registration,
    view: SessionView,
    takeover: boolean,
    activity?: string,
  ): SessionState {
    if (
      view.affectedParts === undefined &&
      this.view.affectedParts &&
      view.stamp?.documentId === this.view.stamp?.documentId &&
      view.stamp?.revision === this.view.stamp?.revision
    )
      view = { ...view, affectedParts: this.view.affectedParts };
    this.checkViewSize(view);
    const same = JSON.stringify(this.view) === JSON.stringify(view);
    const wasPerson = this.view.control === "person";
    const isPerson = view.control === "person";
    const personInput = takeover || wasPerson !== isPerson || (isPerson && !same);
    const wasDriving = wasPerson || this.personCoolingDown();
    const prior = this.view.preview;
    this.view = view;
    const preview = view.preview;
    if (preview?.waiting && JSON.stringify(preview.waiting) !== JSON.stringify(prior?.waiting)) {
      const waiting = preview.waiting;
      this.draft(waiting.owner, waiting.proposalId, waiting.version, "waiting");
    }
    if (
      preview?.proposalId &&
      preview.version !== undefined &&
      (preview.proposalId !== prior?.proposalId ||
        preview.version !== prior.version ||
        preview.owner.id !== prior.owner.id)
    )
      this.draft(preview.owner, preview.proposalId, preview.version, "shown");
    if (personInput) {
      this.lastPersonInput = this.now();
      clearTimeout(this.controlReadyTimer);
      if (!isPerson) {
        this.controlReadyTimer = setTimeout(() => {
          if (this.currentWindow === window && !this.personCoolingDown()) this.changed(true);
        }, sessionPersonQuietMs);
        this.controlReadyTimer.unref();
      }
      if (!wasDriving || this.activeAct?.phase === "driving") {
        this.record(window.actor, "takeover", "The person took control");
        this.emit({
          kind: "takeover",
          actor: window.actor,
          quietUntil: this.lastPersonInput + sessionPersonQuietMs,
        });
      }
      if (this.activeAct?.phase === "driving")
        this.cancelAct(
          new SessionError(
            "PersonTookControl",
            "The person is driving the workshop. Read the workshop again before retrying.",
          ),
        );
    }
    if (activity !== undefined) this.record(window.actor, "look", activity);
    return same && activity === undefined && !personInput ? this.state() : this.changed();
  }

  private quietUntil(): number | null {
    return this.lastPersonInput === null ? null : this.lastPersonInput + sessionPersonQuietMs;
  }

  private personCoolingDown(): boolean {
    return this.now() < (this.quietUntil() ?? 0);
  }

  private sameDocument(stamp: ActRequest["stamp"]): boolean {
    return this.view.stamp?.documentId === stamp?.documentId;
  }

  private mark(owner: string, status: SessionPresence["status"]): void {
    if (this.activeAct?.owner !== owner && this.touch(owner, status)) this.changed();
  }

  private touch(
    owner: string,
    status: SessionPresence["status"],
    focusPartId?: string | null,
  ): boolean {
    const agent = this.agents.get(owner);
    if (!agent) return false;
    agent.status = status;
    agent.lastActiveAt = this.now();
    if (focusPartId !== undefined) agent.focusPartId = focusPartId;
    clearTimeout(agent.idleTimer);
    agent.idleTimer = setTimeout(() => {
      if (this.activeAct?.owner === owner || !this.agents.has(owner)) return;
      agent.status = "idle";
      this.changed();
    }, sessionAgentIdleMs);
    agent.idleTimer.unref();
    return true;
  }
}

function focusPart(view: SessionView): string | null {
  if (typeof view.selection !== "object" || view.selection === null) return null;
  const partId: unknown = Reflect.get(view.selection, "partId");
  return typeof partId === "string" ? partId.slice(0, 500) : null;
}

function eventSequence(cursor: string): number {
  return Number(cursor.slice(cursor.indexOf(":") + 1));
}
