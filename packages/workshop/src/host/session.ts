import { randomUUID } from "node:crypto";
import { decodeWith, type Actor } from "@irudd/document";
import {
  SessionResponse,
  SessionUpdate,
  sessionRequestMs,
  sessionStepsBytes,
  sessionWaitMs,
} from "../wire/session.js";
import type {
  ActRequest,
  ActResult,
  QueryRequest,
  SessionEvent,
  SessionImage,
  SessionJob,
  SessionMethodResults,
  SessionRequest,
  SessionState,
  SessionView,
  SessionWindowResult,
} from "../wire/session.js";
import type { HostEvent } from "../wire/protocol.js";
import type { SteerEvent } from "../wire/steering.js";
import type { ApplyResult } from "../contract/project.js";

const historyLimit = 64;
const activityLimit = 24;
const maxImageBytes = 16 * 1024 * 1024;
const imageChunkBytes = 1024 * 1024;
const imageLifetimeMs = 60_000;
const pngHeader = Buffer.from("89504e470d0a1a0a", "hex");

const emptyView: SessionView = {
  stamp: null,
  stage: null,
  selection: null,
  camera: null,
  tool: null,
  tab: null,
  control: "idle",
  preview: null,
  pins: [],
};

export class SessionError extends Error {
  readonly _tag: string;
  constructor(tag: string, message: string) {
    super(message);
    this._tag = tag;
  }
}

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
}

interface Participant {
  readonly actor: Actor;
  readonly send: (event: HostEvent) => boolean;
}

interface Pending {
  readonly window: Registration;
  readonly owner: string;
  readonly job: SessionJob;
  finish(result: SessionResponse["outcome"] | SessionError): void;
}

interface Waiter {
  readonly owner: string;
  readonly actor: Actor;
  readonly after: number;
  finish(result: SessionEvent | SessionError | null): void;
}

interface Image {
  readonly ref: SessionImage;
  readonly owner: string;
  readonly bytes: Buffer;
  readonly expires: number;
}

type Job =
  | { readonly kind: "read" }
  | { readonly kind: "query"; readonly query: QueryRequest }
  | { readonly kind: "act"; readonly act: ActRequest };

const byteLength = (value: unknown): number => Buffer.byteLength(JSON.stringify(value));
const changedWindow = () =>
  new SessionError("WindowLost", "The workshop window was replaced or closed.");
const lostConnection = () => new SessionError("ConnectionLost", "The session connection closed.");

export class LiveSession {
  private readonly instance: string;
  private sequence = 0;
  private currentWindow: Registration | undefined;
  private view = emptyView;
  private activity: SessionState["activity"] = [];
  private readonly agents = new Map<string, Participant>();
  private readonly history: SessionEvent[] = [];
  private readonly waiters = new Set<Waiter>();
  private readonly pending = new Map<string, Pending>();
  private readonly images = new Map<string, Image>();
  private activeAct: { readonly owner: string; canceled?: SessionError } | undefined;
  private stopped = false;

  constructor(instance: string) {
    this.instance = instance;
  }

  register(owner: string, actor: Actor, window: SessionWindow): WindowRegistration {
    if (this.stopped) throw lostConnection();
    const registration: Registration = { id: randomUUID(), owner, actor, window };
    this.resetWindow();
    this.currentWindow = registration;
    const state = this.changed();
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
    this.changed();
    return true;
  }

  connected(owner: string, participant: Participant): void {
    if (this.stopped) return;
    this.agents.set(owner, participant);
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
    for (const waiter of this.waiters) if (waiter.owner === owner) waiter.finish(lostConnection());
    for (const [id, image] of this.images) if (image.owner === owner) this.images.delete(id);

    if (this.currentWindow?.owner === owner) this.unregister(owner, this.currentWindow.id);
    if (this.agents.delete(owner)) this.changed();
  }

  stop(): void {
    this.stopped = true;
    this.resetWindow();
    for (const waiter of this.waiters) waiter.finish(lostConnection());
    this.agents.clear();
    this.history.length = 0;
  }

  steer(steer: SteerEvent): void {
    if (this.stopped) return;
    this.emit({
      t: "event",
      event: "session",
      cursor: this.nextCursor(),
      change: { kind: "steer", steer },
    });
    for (const agent of this.agents.values()) if (agent.actor.id === steer.agent) agent.send(steer);
  }

  publish(owner: string, raw: SessionUpdate): SessionState {
    const update = decodeWith(SessionUpdate, raw);
    if (!update.ok) throw new SessionError("InvalidArgument", "Invalid workshop session update.");
    const { windowId, view, takeover, activity } = update.value;
    const window = this.currentWindow;
    if (window?.owner !== owner || window.id !== windowId)
      throw new SessionError("Forbidden", "Only the registered window may publish session state.");
    this.checkViewSize(view);
    if (takeover || (view.control === "person" && this.view.control !== "person"))
      this.cancelAct(
        new SessionError("PersonTookControl", "The person took control of the workshop."),
      );
    const same = JSON.stringify(this.view) === JSON.stringify(view);
    this.view = view;
    if (activity !== undefined) this.record(window.actor, activity);
    return same && activity === undefined && !takeover ? this.state() : this.changed();
  }

  respond(owner: string, raw: SessionResponse): boolean {
    const response = decodeWith(SessionResponse, raw);
    if (!response.ok)
      throw new SessionError("InvalidArgument", "Invalid workshop session response.");
    const { windowId, requestId, outcome } = response.value;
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

  async read(owner: string, actor: Actor): Promise<SessionMethodResults["session.read"]> {
    const window = this.currentWindow;
    if (!window) return { state: this.state(), snapshot: null };
    const response = await this.request(window, owner, actor, { kind: "read" });
    this.checkViewSize(response.view);
    return { state: this.state(response.view), snapshot: response.snapshot };
  }

  async query(
    owner: string,
    actor: Actor,
    query: QueryRequest,
  ): Promise<SessionMethodResults["session.query"]> {
    if (byteLength(query.query) > sessionStepsBytes) throw this.tooLarge();
    const response = await this.request(this.requireWindow(), owner, actor, {
      kind: "query",
      query,
    });
    return { result: response.result };
  }

  async act(
    owner: string,
    actor: Actor,
    act: ActRequest,
    apply: (
      requests: ActResult["requests"],
      isActive: () => boolean,
    ) => Promise<ReadonlyArray<ApplyResult>>,
  ): Promise<ActResult> {
    if (byteLength(act.steps) > sessionStepsBytes) throw this.tooLarge();
    const window = this.requireWindow();
    if (this.activeAct)
      throw new SessionError("SessionBusy", "Another action is in progress in the workshop.");
    if (this.view !== emptyView && !sameStamp(this.view.stamp, act.stamp))
      throw new SessionError(
        "SessionStale",
        "The active document or revision changed. Read the workshop again.",
      );
    const active: NonNullable<LiveSession["activeAct"]> = { owner };
    this.activeAct = active;
    const assertActive = () => {
      if (active.canceled) throw active.canceled;
    };
    try {
      const response = await this.request(window, owner, actor, { kind: "act", act });
      assertActive();
      const { status, result } = response;
      const requests = status === "completed" ? response.requests : [];
      const bytes =
        response.imagePng === undefined ? undefined : this.imageBytes(response.imagePng);
      const applied = requests.length === 0 ? [] : await apply(requests, () => !active.canceled);
      assertActive();
      const image = bytes ? this.keepImage(owner, bytes) : undefined;
      this.record(
        actor,
        response.activity ??
          (status === "completed" ? "Acted in the workshop" : "Waiting for the person"),
      );
      this.changed();
      return { status, result, requests, applied, ...(image ? { image } : {}) };
    } finally {
      if (this.activeAct === active) this.activeAct = undefined;
    }
  }

  wait(
    owner: string,
    actor: Actor,
    after: string,
    timeoutMs = sessionWaitMs,
  ): Promise<SessionMethodResults["session.wait"]> {
    const sequence = Number(after.slice(this.instance.length + 1));
    const first = this.history[0];
    if (
      !after.startsWith(this.instance + ":") ||
      sequence > this.sequence ||
      (first && sequence < Number(first.cursor.split(":")[1]) - 1)
    )
      throw new SessionError(
        "SessionCursorExpired",
        "Read the workshop again to get a current cursor.",
      );
    const event = this.history.find(
      (entry) => Number(entry.cursor.split(":")[1]) > sequence && this.visible(entry, actor),
    );
    if (event || timeoutMs === 0)
      return Promise.resolve({ cursor: event?.cursor ?? this.cursor(), event: event ?? null });
    if ([...this.waiters].some((waiter) => waiter.owner === owner))
      throw new SessionError("SessionBusy", "This connection already has a session wait.");
    return new Promise((resolve, reject) => {
      const waiter: Waiter = {
        owner,
        actor,
        after: sequence,
        finish: (next) => {
          clearTimeout(timer);
          this.waiters.delete(waiter);
          if (next instanceof SessionError) reject(next);
          else resolve({ cursor: next?.cursor ?? this.cursor(), event: next });
        },
      };
      const timer = setTimeout(() => waiter.finish(null), timeoutMs);
      this.waiters.add(waiter);
    });
  }

  image(owner: string, id: string, offset: number): SessionMethodResults["session.image"] {
    const image = this.images.get(id);
    if (!image || image.owner !== owner || image.expires <= Date.now())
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
    const requestId = randomUUID();
    const windowId = window.id;
    const request: SessionJob = {
      ...job,
      requestId,
      windowId,
      actor,
      deadline: Date.now() + sessionRequestMs,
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
            new SessionError("SessionTimeout", "The workshop window did not answer in time."),
          ),
        sessionRequestMs,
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
    if (!this.currentWindow)
      throw new SessionError("WindowUnavailable", "Open a workshop window on this project.");
    return this.currentWindow;
  }

  private resetWindow(): void {
    this.currentWindow = undefined;
    this.view = emptyView;
    this.activity = [];
    this.images.clear();
    this.cancelAct(changedWindow());
    for (const pending of this.pending.values()) pending.finish(changedWindow());
  }

  private cancelAct(error: SessionError): void {
    if (!this.activeAct) return;
    this.activeAct.canceled = error;
    for (const pending of this.pending.values())
      if (pending.job.kind === "act") pending.finish(error);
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
    if (bytes.length > maxImageBytes || !bytes.subarray(0, pngHeader.length).equals(pngHeader))
      throw new SessionError(
        "InvalidArgument",
        "The viewport image must be a PNG of at most 16 MiB.",
      );
    return bytes;
  }

  private keepImage(owner: string, bytes: Buffer): SessionImage {
    const now = Date.now();
    for (const [id, image] of this.images)
      if (image.owner === owner || image.expires <= now) this.images.delete(id);
    const oldest = this.images.keys().next();
    if (this.images.size >= 4 && !oldest.done) this.images.delete(oldest.value);
    const ref = { id: randomUUID(), mediaType: "image/png", byteLength: bytes.length } as const;
    this.images.set(ref.id, { ref, owner, bytes, expires: now + imageLifetimeMs });
    return ref;
  }

  private record(actor: Actor, label: string): void {
    this.activity = [
      ...this.activity.slice(1 - activityLimit),
      { actor, at: Date.now(), label, camera: this.view.camera },
    ];
  }

  private cursor(): string {
    return `${this.instance}:${this.sequence}`;
  }

  private nextCursor(): string {
    this.sequence++;
    return this.cursor();
  }

  private state(view = this.view): SessionState {
    const actor = this.currentWindow?.actor;
    const agents = new Map([...this.agents.values()].map(({ actor }) => [actor.id, actor]));
    return {
      ...view,
      cursor: this.cursor(),
      windowId: this.currentWindow?.id ?? null,
      participants: [...(actor ? [actor] : []), ...agents.values()],
      activity: this.activity,
    };
  }

  private changed(): SessionState {
    const cursor = this.nextCursor();
    const state = this.state();
    this.emit({ t: "event", event: "session", cursor, change: { kind: "state", state } });
    return state;
  }

  private visible(event: SessionEvent, actor: Actor): boolean {
    return (
      event.change.kind !== "steer" ||
      actor.kind === "human" ||
      actor.id === event.change.steer.agent
    );
  }

  private emit(event: SessionEvent): void {
    this.history.push(event);
    if (this.history.length > historyLimit) this.history.shift();
    for (const waiter of this.waiters)
      if (waiter.after < this.sequence && this.visible(event, waiter.actor)) waiter.finish(event);
    try {
      this.currentWindow?.window.event(event);
    } catch {}
    for (const agent of this.agents.values())
      if (this.visible(event, agent.actor)) agent.send(event);
  }
}

function sameStamp(a: ActRequest["stamp"], b: ActRequest["stamp"]): boolean {
  return a?.documentId === b?.documentId && a?.revision === b?.revision;
}
