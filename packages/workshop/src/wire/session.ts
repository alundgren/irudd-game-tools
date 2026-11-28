import { Schema } from "effect";
import { Actor, DocumentId, isJson, isJsonObject, ProposalId, RequestId } from "@irudd/document";
import type { ApplyResult } from "../contract/project.js";
import { SteerEvent } from "./steering.js";

export const sessionStepsBytes = 64 * 1024;
export const sessionWaitMs = 50_000;
export const sessionCaptureLongEdge = 1568;
export const sessionRequestMs = 45_000;
export const sessionPersonQuietMs = 1_500;
export const sessionAgentIdleMs = 30_000;
export const viewportLabel = "Viewport";

const NumberIndex = Schema.Int.check(
  Schema.isBetween({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
);
const Id = Schema.String.check(Schema.isPattern(/^[0-9a-f-]{36}$/));
const Cursor = Schema.String.check(Schema.isPattern(/^[0-9a-f]{32}:[0-9]{1,16}$/));
const Text = Schema.String.check(Schema.isMaxLength(500));
const JsonValue = Schema.declare(isJson);
const DocumentKey = Schema.String.check(
  Schema.makeFilter((value) => Schema.is(DocumentId)(value) || "Use a valid document ID."),
);
const ProposalKey = Schema.declare((value): value is string => Schema.is(ProposalId)(value));
const RequestKey = Schema.declare((value): value is string => Schema.is(RequestId)(value));
const RevisionStamp = Schema.Struct({ documentId: DocumentKey, revision: NumberIndex });
export type RevisionStamp = typeof RevisionStamp.Encoded;

export const SessionConfirm = Schema.Struct({ id: Id, actor: Actor, label: Text });
export type SessionConfirm = typeof SessionConfirm.Type;
const Presence = Schema.Struct({
  actor: Actor,
  status: Schema.Literals([
    "ready",
    "looking",
    "pointing",
    "drafting",
    "waiting",
    "idle",
    "offline",
  ]),
  focusPartId: Schema.NullOr(Text),
  lastActiveAt: Schema.Finite,
});
export type SessionPresence = typeof Presence.Type;
const Activity = Schema.Struct({
  actor: Actor,
  at: Schema.Finite,
  kind: Schema.Literals(["look", "draft", "edit", "refused", "takeover", "confirm"]),
  label: Text,
  targetPartId: Schema.NullOr(Text),
  proposalId: Schema.NullOr(ProposalKey),
  revision: Schema.NullOr(NumberIndex),
  camera: Schema.NullOr(JsonValue),
});
export type SessionActivity = typeof Activity.Type;

const PartIndex = Schema.Array(
  Schema.Struct({
    id: Text,
    label: Text,
    slot: Schema.optionalKey(Text),
    kind: Text,
  }),
);

export const SessionView = Schema.Struct({
  affectedParts: Schema.optionalKey(Schema.Array(Text)),
  operations: Schema.optionalKey(
    Schema.Array(Schema.Struct({ label: Text, cancellable: Schema.Boolean })),
  ),
  error: Schema.optionalKey(Text),
  stamp: Schema.NullOr(RevisionStamp),
  stage: Schema.NullOr(Schema.Literals(["start", "draft", "refine", "test", "export"])),
  selection: Schema.NullOr(JsonValue),
  highlight: Schema.NullOr(
    Schema.Struct({ partId: Text, author: Actor, createdAt: Schema.Finite }),
  ),
  camera: Schema.NullOr(JsonValue),
  tool: Schema.NullOr(Text),
  tab: Schema.NullOr(Text),
  control: Schema.Literals(["person", "agent", "idle"]),
  pendingConfirm: Schema.NullOr(SessionConfirm),
  preview: Schema.NullOr(
    Schema.Struct({
      owner: Actor,
      proposalId: Schema.NullOr(ProposalKey),
      version: Schema.optionalKey(NumberIndex),
      awaiting: Schema.NullOr(Schema.Literals(["person", "render"])),
      waiting: Schema.optionalKey(
        Schema.Struct({ owner: Actor, proposalId: ProposalKey, version: NumberIndex }),
      ),
    }),
  ),
  pins: Schema.Array(
    Schema.Struct({
      id: Text,
      partId: Text,
      point: Schema.Tuple([Schema.Finite, Schema.Finite, Schema.Finite]),
      text: Text,
      author: Actor,
      createdAt: Schema.Finite,
      messageId: Schema.optionalKey(Text),
    }),
  ),
});
export type SessionView = typeof SessionView.Encoded;

export const SessionState = Schema.Struct({
  ...SessionView.fields,
  parts: Schema.optionalKey(PartIndex),
  cursor: Cursor,
  windowId: Schema.NullOr(Id),
  participants: Schema.Array(Presence),
  driver: Schema.NullOr(Actor),
  controlSince: Schema.NullOr(Schema.Finite),
  quietUntil: Schema.NullOr(Schema.Finite),
  activity: Schema.Array(Activity),
});
export type SessionState = typeof SessionState.Encoded;

export const ActRequest = Schema.Struct({
  stamp: Schema.NullOr(
    Schema.Struct({ documentId: DocumentKey, revision: Schema.optionalKey(NumberIndex) }),
  ),
  steps: Schema.Array(JsonValue).check(
    Schema.makeFilter((steps) => {
      let size = 0;
      for (const character of JSON.stringify(steps)) {
        const code = character.charCodeAt(0);
        size += character.length === 2 ? 4 : code < 0x80 ? 1 : code < 0x800 ? 2 : 3;
        if (size > sessionStepsBytes)
          return `Use at most ${sessionStepsBytes} UTF-8 bytes of steps.`;
      }
      return undefined;
    }),
  ),
  newDraft: Schema.optionalKey(Schema.Boolean),
  intent: Schema.optionalKey(Schema.Literals(["look", "point", "draft"])),
});
export type ActRequest = typeof ActRequest.Encoded;

const CaptureMode = Schema.Union([Schema.Boolean, Schema.Literal("scene")]);
export const ReadSessionRequest = Schema.Struct({ capture: Schema.optionalKey(CaptureMode) });
export type ReadSessionRequest = typeof ReadSessionRequest.Encoded;

export const QueryRequest = Schema.Struct({ query: JsonValue });
export type QueryRequest = typeof QueryRequest.Encoded;

const ImageDetails = Schema.Struct({
  overlays: Schema.Literals(["included", "scene-only"]),
  reason: Schema.optionalKey(Text),
  caption: Schema.optionalKey(Text),
});
export type SessionImageDetails = typeof ImageDetails.Type;

const Image = Schema.Struct({
  id: Id,
  mediaType: Schema.Literal("image/png"),
  byteLength: NumberIndex,
  width: NumberIndex,
  height: NumberIndex,
  ...ImageDetails.fields,
});
export type SessionImage = typeof Image.Type;

const DocumentRequest = Schema.Struct({
  requestId: RequestKey,
  command: JsonValue,
});
export type SessionDocumentRequest = typeof DocumentRequest.Encoded;

const PreviewOutcome = Schema.Literals(["shown", "waiting"]);
export type PreviewOutcome = typeof PreviewOutcome.Type;

const ActFields = {
  preview: Schema.optionalKey(PreviewOutcome),
  status: Schema.Literals(["completed", "waiting-for-person"]),
  result: JsonValue,
  requests: Schema.Array(DocumentRequest),
  completedSteps: Schema.optionalKey(NumberIndex),
  targetPartId: Schema.optionalKey(Text),
} as const;

const Applied = Schema.declare(
  (value): value is ApplyResult =>
    isJson(value) &&
    isJsonObject(value) &&
    ((value["kind"] === "committed" && "receipt" in value && "entry" in value) ||
      (value["kind"] === "replayed" && "receipt" in value) ||
      (value["kind"] === "rejected" && Array.isArray(value["diagnostics"]))),
);
export const ActResult = Schema.Struct({
  preview: Schema.optionalKey(PreviewOutcome),
  actId: Id,
  status: Schema.Literals(["completed", "waiting-for-person", "canceled", "declined", "failed"]),
  result: JsonValue,
  requests: Schema.Array(DocumentRequest),
  applied: Schema.Array(Applied),
  image: Schema.optionalKey(Image),
  confirmId: Schema.optionalKey(Id),
  reason: Schema.optionalKey(Schema.Struct({ _tag: Schema.String, message: Schema.String })),
  completedSteps: NumberIndex,
  submitted: Schema.Boolean,
  cursor: Cursor,
  stamp: Schema.NullOr(RevisionStamp),
  draftId: Schema.NullOr(ProposalKey),
  replaced: Schema.Boolean,
});
export type ActResult = typeof ActResult.Type;

export type DraftOutcome = "shown" | "waiting" | "replaced" | "accepted" | "discarded";

export const SessionEvent = Schema.Struct({
  t: Schema.Literal("event"),
  event: Schema.Literal("session"),
  cursor: Cursor,
  change: Schema.Union([
    Schema.Struct({ kind: Schema.Literal("state"), state: SessionState }),
    Schema.Struct({ kind: Schema.Literal("steer"), steer: SteerEvent }),
    Schema.Struct({
      kind: Schema.Literal("draft"),
      actor: Actor,
      proposalId: ProposalKey,
      version: NumberIndex,
      outcome: Schema.Literals(["shown", "waiting", "replaced", "accepted", "discarded"]),
    }),
    Schema.Struct({ kind: Schema.Literal("takeover"), actor: Actor, quietUntil: Schema.Finite }),
    Schema.Struct({
      kind: Schema.Literal("confirm"),
      confirm: SessionConfirm,
      status: Schema.Literals(["pending", "confirmed", "declined", "canceled"]),
    }),
    Schema.Struct({ kind: Schema.Literal("act"), actor: Actor, act: ActResult }),
  ]),
});
export type SessionEvent = typeof SessionEvent.Type;

const WaitKind = Schema.Literals(["state", "steer", "takeover", "confirm", "act", "draft"]);
export type SessionWaitKind = typeof WaitKind.Type;
export const SessionWaitRequest = Schema.Struct({
  after: Cursor,
  for: Schema.optionalKey(
    Schema.Array(WaitKind).check(Schema.isMinLength(1), Schema.isMaxLength(6)),
  ),
  timeoutMs: Schema.optionalKey(
    Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: sessionWaitMs })),
  ),
  waitId: Schema.optionalKey(Id),
});
export type SessionWaitRequest = typeof SessionWaitRequest.Type;

const requestFields = {
  requestId: Id,
  windowId: Id,
  actor: Actor,
  deadline: Schema.Finite,
};
export const SessionRequest = Schema.Struct({
  t: Schema.Literal("event"),
  event: Schema.Literal("session-request"),
  job: Schema.Union([
    Schema.Struct({
      ...requestFields,
      kind: Schema.Literal("read"),
      capture: CaptureMode,
      captureLongEdge: Schema.Literal(sessionCaptureLongEdge),
    }),
    Schema.Struct({ ...requestFields, kind: Schema.Literal("query"), query: QueryRequest }),
    Schema.Struct({
      ...requestFields,
      kind: Schema.Literal("act"),
      actId: Id,
      act: ActRequest,
      captureLongEdge: Schema.Literal(sessionCaptureLongEdge),
    }),
    Schema.Struct({ requestId: Id, windowId: Id, kind: Schema.Literal("cancel") }),
  ]),
});
export type SessionRequest = (typeof SessionRequest.Encoded)["job"];
export type SessionJob = Exclude<SessionRequest, { readonly kind: "cancel" }>;

export const SessionWindowResult = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal("read"),
    view: SessionView,
    parts: Schema.optionalKey(PartIndex),
    snapshot: JsonValue,
    imagePng: Schema.optionalKey(Schema.String),
    imageDetails: Schema.optionalKey(ImageDetails),
    imageError: Schema.optionalKey(Text),
  }),
  Schema.Struct({ kind: Schema.Literal("query"), result: JsonValue }),
  Schema.Struct({
    kind: Schema.Literal("act"),
    ...ActFields,
    activity: Schema.optionalKey(Text),
    imagePng: Schema.optionalKey(Schema.String),
    imageDetails: Schema.optionalKey(ImageDetails),
    confirmLabel: Schema.optionalKey(Text),
  }),
]);
export type SessionWindowResult = typeof SessionWindowResult.Encoded;

const WindowReply = Schema.Struct({
  requestId: Id,
  windowId: Id,
  outcome: Schema.Union([
    Schema.Struct({ ok: Schema.Literal(true), value: SessionWindowResult }),
    Schema.Struct({ ok: Schema.Literal(false), message: Text }),
  ]),
});
const ActSettled = Schema.Struct({
  preview: Schema.optionalKey(PreviewOutcome),
  kind: Schema.Literal("act-settled"),
  windowId: Id,
  actId: Id,
  decision: Schema.Literals(["confirmed", "declined"]),
  result: Schema.optionalKey(JsonValue),
  requests: Schema.optionalKey(Schema.Array(DocumentRequest)),
  completedSteps: Schema.optionalKey(NumberIndex),
});
const ActProgress = Schema.Struct({
  kind: Schema.Literal("act-progress"),
  windowId: Id,
  actId: Id,
  completedSteps: NumberIndex,
  result: Schema.optionalKey(JsonValue),
  activity: Schema.optionalKey(
    Schema.Struct({
      label: Text,
      targetPartId: Schema.NullOr(Text),
      camera: Schema.NullOr(JsonValue),
    }),
  ),
});
export const SessionResponse = Schema.Union([WindowReply, ActSettled, ActProgress]);
export type SessionResponse = typeof SessionResponse.Encoded;
export type SessionWindowReply = typeof WindowReply.Encoded;
export type SessionActSettled = typeof ActSettled.Encoded;

export const SessionUpdate = Schema.Struct({
  windowId: Id,
  view: SessionView,
  takeover: Schema.optionalKey(Schema.Boolean),
  activity: Schema.optionalKey(Text),
});
export type SessionUpdate = typeof SessionUpdate.Encoded;

export const sessionParams = {
  "session.read": ReadSessionRequest,
  "session.query": QueryRequest,
  "session.act": ActRequest,
  "session.wait": SessionWaitRequest,
  "session.cancelWait": Schema.Struct({ waitId: Id }),
  "session.image": Schema.Struct({ id: Id, offset: NumberIndex }),
  "session.serve": Schema.Struct({}),
  "session.unserve": Schema.Struct({ windowId: Id }),
  "session.publish": SessionUpdate,
  "session.respond": SessionResponse,
} as const;

export const sessionAgentMethods = [
  "session.read",
  "session.query",
  "session.act",
  "session.wait",
  "session.cancelWait",
  "session.image",
] as const;

export interface SessionMethodResults {
  readonly "session.read": {
    readonly state: SessionState;
    readonly snapshot: typeof JsonValue.Type;
    readonly image?: SessionImage;
    readonly steering?: { readonly messageId: string; readonly text: string };
    readonly imageError?: string;
    readonly window?: "closed";
    readonly hint?: string;
  };
  readonly "session.query": { readonly result: typeof JsonValue.Type };
  readonly "session.act": ActResult;
  readonly "session.wait": { readonly cursor: string; readonly event: SessionEvent | null };
  readonly "session.cancelWait": { readonly canceled: boolean };
  readonly "session.image": SessionImage & {
    readonly offset: number;
    readonly base64: string;
    readonly done: boolean;
  };
  readonly "session.serve": { readonly windowId: string; readonly state: SessionState };
  readonly "session.unserve": { readonly removed: boolean };
  readonly "session.publish": { readonly state: SessionState };
  readonly "session.respond": { readonly accepted: boolean };
}
