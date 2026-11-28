import { Schema } from "effect";
import { Actor, DocumentId, isJson, ProposalId, RequestId } from "@irudd/document";
import type { ApplyResult } from "../contract/project.js";
import { SteerEvent } from "./steering.js";

export const sessionStepsBytes = 64 * 1024;
export const sessionWaitMs = 50_000;
export const sessionRequestMs = 45_000;
export const viewportLabel = "Viewport";

const NumberIndex = Schema.Int.check(
  Schema.isBetween({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
);
const Id = Schema.String.check(Schema.isPattern(/^[0-9a-f-]{36}$/));
const Cursor = Schema.String.check(Schema.isPattern(/^[0-9a-f]{32}:[0-9]{1,16}$/));
const Text = Schema.String.check(Schema.isMaxLength(500));
const JsonValue = Schema.declare(isJson);
const DocumentKey = Schema.declare((value): value is string => Schema.is(DocumentId)(value));
const ProposalKey = Schema.declare((value): value is string => Schema.is(ProposalId)(value));
const RequestKey = Schema.declare((value): value is string => Schema.is(RequestId)(value));
const RevisionStamp = Schema.Struct({ documentId: DocumentKey, revision: NumberIndex });
export type RevisionStamp = typeof RevisionStamp.Encoded;

export const SessionView = Schema.Struct({
  stamp: Schema.NullOr(RevisionStamp),
  stage: Schema.NullOr(Schema.Literals(["start", "draft", "refine", "test", "export"])),
  selection: Schema.NullOr(JsonValue),
  camera: Schema.NullOr(JsonValue),
  tool: Schema.NullOr(Text),
  tab: Schema.NullOr(Text),
  control: Schema.Literals(["person", "agent", "idle"]),
  preview: Schema.NullOr(
    Schema.Struct({
      owner: Actor,
      proposalId: Schema.NullOr(ProposalKey),
      waiting: Schema.Boolean,
    }),
  ),
  pins: Schema.Array(
    Schema.Struct({
      id: Text,
      partId: Text,
      point: Schema.Tuple([Schema.Finite, Schema.Finite, Schema.Finite]),
      text: Text,
      messageId: Schema.optionalKey(Text),
    }),
  ),
});
export type SessionView = typeof SessionView.Encoded;

export const SessionState = Schema.Struct({
  ...SessionView.fields,
  cursor: Cursor,
  windowId: Schema.NullOr(Id),
  participants: Schema.Array(Actor),
  activity: Schema.Array(
    Schema.Struct({
      actor: Actor,
      at: Schema.Finite,
      label: Text,
      camera: Schema.NullOr(JsonValue),
    }),
  ),
});
export type SessionState = typeof SessionState.Encoded;

export const SessionEvent = Schema.Struct({
  t: Schema.Literal("event"),
  event: Schema.Literal("session"),
  cursor: Cursor,
  change: Schema.Union([
    Schema.Struct({ kind: Schema.Literal("state"), state: SessionState }),
    Schema.Struct({ kind: Schema.Literal("steer"), steer: SteerEvent }),
  ]),
});
export type SessionEvent = typeof SessionEvent.Type;

export const ActRequest = Schema.Struct({
  stamp: Schema.NullOr(RevisionStamp),
  steps: Schema.Array(JsonValue),
});
export type ActRequest = typeof ActRequest.Encoded;

export const QueryRequest = Schema.Struct({ query: JsonValue });
export type QueryRequest = typeof QueryRequest.Encoded;

const Image = Schema.Struct({
  id: Id,
  mediaType: Schema.Literal("image/png"),
  byteLength: NumberIndex,
});
export type SessionImage = typeof Image.Type;

const DocumentRequest = Schema.Struct({
  requestId: RequestKey,
  command: JsonValue,
});
export type SessionDocumentRequest = typeof DocumentRequest.Encoded;

const ActFields = {
  status: Schema.Literals(["completed", "waiting-for-person"]),
  result: JsonValue,
  requests: Schema.Array(DocumentRequest),
} as const;

export interface ActResult {
  readonly status: "completed" | "waiting-for-person";
  readonly result: typeof JsonValue.Type;
  readonly requests: ReadonlyArray<SessionDocumentRequest>;
  readonly applied: ReadonlyArray<ApplyResult>;
  readonly image?: SessionImage;
}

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
    Schema.Struct({ ...requestFields, kind: Schema.Literal("read") }),
    Schema.Struct({ ...requestFields, kind: Schema.Literal("query"), query: QueryRequest }),
    Schema.Struct({ ...requestFields, kind: Schema.Literal("act"), act: ActRequest }),
    Schema.Struct({ requestId: Id, windowId: Id, kind: Schema.Literal("cancel") }),
  ]),
});
export type SessionRequest = (typeof SessionRequest.Encoded)["job"];
export type SessionJob = Exclude<SessionRequest, { readonly kind: "cancel" }>;

export const SessionWindowResult = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("read"), view: SessionView, snapshot: JsonValue }),
  Schema.Struct({ kind: Schema.Literal("query"), result: JsonValue }),
  Schema.Struct({
    kind: Schema.Literal("act"),
    ...ActFields,
    activity: Schema.optionalKey(Text),
    imagePng: Schema.optionalKey(Schema.String),
  }),
]);
export type SessionWindowResult = typeof SessionWindowResult.Encoded;

export const SessionResponse = Schema.Struct({
  requestId: Id,
  windowId: Id,
  outcome: Schema.Union([
    Schema.Struct({ ok: Schema.Literal(true), value: SessionWindowResult }),
    Schema.Struct({ ok: Schema.Literal(false), message: Text }),
  ]),
});
export type SessionResponse = typeof SessionResponse.Encoded;

export const SessionUpdate = Schema.Struct({
  windowId: Id,
  view: SessionView,
  takeover: Schema.optionalKey(Schema.Boolean),
  activity: Schema.optionalKey(Text),
});
export type SessionUpdate = typeof SessionUpdate.Encoded;

export const sessionParams = {
  "session.read": Schema.Struct({}),
  "session.query": QueryRequest,
  "session.act": ActRequest,
  "session.wait": Schema.Struct({
    after: Cursor,
    timeoutMs: Schema.optionalKey(
      Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: sessionWaitMs })),
    ),
  }),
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
  "session.image",
] as const;

export interface SessionMethodResults {
  readonly "session.read": {
    readonly state: SessionState;
    readonly snapshot: typeof JsonValue.Type;
  };
  readonly "session.query": { readonly result: typeof JsonValue.Type };
  readonly "session.act": ActResult;
  readonly "session.wait": { readonly cursor: string; readonly event: SessionEvent | null };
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
