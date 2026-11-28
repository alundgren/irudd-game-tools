import { CharacterDocument, JsonValue, Label, Operations, PartId } from "@irudd/document";
import { Schema } from "effect";
import {
  ArtReply,
  artLimits,
  artReplyFormat,
  methodParams,
  reviewSheets,
  traceMapFormat,
} from "../wire/index.js";

export interface ActionDefinition<S extends Schema.Decoder<unknown> = Schema.Decoder<unknown>> {
  readonly name: string;
  readonly cli?: string;
  readonly title: string;
  readonly description: string;
  readonly input: S;
  readonly permission:
    | "read"
    | "render"
    | "create"
    | "proposal"
    | "direct-edit"
    | "write"
    | "session-act";
  readonly pending?: true;
}

const documentId = methodParams.current.fields.documentId.annotate({
  description: "Document ID, such as doc-marsh01.",
});
const requestId = methodParams.receipt.fields.requestId.annotate({
  description: "Idempotency key, 8–128 characters. Reuse it to retry the same change safely.",
});
const revision = methodParams.changes.fields.since;
const baseRevision = revision.annotate({
  description: "The document revision you read and prepared this change against.",
});
const ops = Operations.annotate({
  description: 'Document operations, e.g. {"op":"part.rename","part":"p-head","label":"Skull"}.',
});
const summary = Schema.String.check(Schema.isMaxLength(500)).annotate({
  description: "What the change does and why.",
});
const proposalFields = {
  documentId,
  baseRevision,
  proposalId: methodParams.draft.fields.proposalId,
  summary,
  requestId,
};
const steer = Schema.Record(Schema.String, JsonValue).annotate({
  description:
    'A JSON merge patch for generator parameters, e.g. {"tail":{"length":1.2}}. Manual edits are kept.',
});
const proposalContent = {
  ops: Schema.optionalKey(ops),
  document: Schema.optionalKey(CharacterDocument),
  steer: Schema.optionalKey(steer),
};

const reviewTarget = {
  documentId,
  revision: methodParams["review.export"].fields.revision.annotate({
    description: "A committed revision. Defaults to the head when the host receives the request.",
  }),
  preset: Schema.optionalKey(methodParams["review.export"].fields.preset).annotate({
    description: "Export preset. Defaults to clay.",
  }),
};
const reviewInspect = methodParams["review.inspect"].fields;
export const reviewInlineDefault = 6;

const [variation, turnaround] = ArtReply.members;

export const actions = {
  status: {
    name: "workshop_status",
    cli: "status",
    title: "Workshop status",
    description:
      "Show the open project, the host serving it and who you are. You can read documents, create new ones and propose changes for review. Direct edits require the person's permission.",
    input: methodParams["project.info"],
    permission: "read",
  },
  starters: {
    name: "list_starters",
    cli: "starters",
    title: "List starters",
    description:
      "List the host's starting forms. Generator starters offer presets and, when seeded, deterministic seeds. Form starters are prepared family documents.",
    input: methodParams.starters,
    permission: "read",
  },
  documents: {
    name: "list_documents",
    cli: "list",
    title: "List documents",
    description: "List documents in the project with their head revision.",
    input: methodParams.documents,
    permission: "read",
  },
  create: {
    name: "create_document",
    cli: "new",
    title: "Create a document",
    description:
      "Create a document from a starter. Give at most one of preset and seed. A generator starter uses its default preset when neither is given.",
    input: methodParams.start.mapFields(({ params: _params, ...fields }) => ({
      ...fields,
      documentId,
      requestId,
    })),
    permission: "create",
  },
  document: {
    name: "read_document",
    cli: "show",
    title: "Read a document",
    description:
      "Read the head of a document, including its revision, digest, access, agent policy and full character JSON. Use its revision as the base for changes.",
    input: Schema.Struct({ documentId }),
    permission: "read",
  },
  history: {
    name: "document_history",
    cli: "history",
    title: "Document history",
    description:
      "Show every revision with its author, kind, undo state and change count, and every proposal with its status.",
    input: Schema.Struct({ documentId }),
    permission: "read",
  },
  proposals: {
    name: "proposals",
    cli: "proposals",
    title: "List proposals",
    description: "List a document's proposals with their status.",
    input: Schema.Struct({ documentId }),
    permission: "read",
  },
  changes: {
    name: "read_changes",
    cli: "changes",
    title: "Read changes",
    description:
      'Read field changes after a revision. Use by: "human" to see a person\'s changes since you last read and build on them.',
    input: methodParams.changes.mapFields((fields) => ({ ...fields, documentId })),
    permission: "read",
  },
  diff: {
    name: "diff",
    cli: "diff",
    title: "Compare revisions",
    description: "Show the net field changes between two revisions.",
    input: methodParams.diff,
    permission: "read",
  },
  propose: {
    name: "propose_change",
    cli: "propose",
    title: "Propose a change",
    description:
      "Draft a proposal for a person to review and accept. The review shows whether an older base can rebase onto the head.",
    input: Schema.Struct({ ...proposalFields, ...proposalContent }).annotate({
      description: "Provide exactly one of ops, document and steer.",
    }),
    permission: "proposal",
  },
  refine: {
    name: "refine_proposal",
    title: "Refine a proposal",
    description:
      "Replace a draft proposal's content with a new version, for example after rebasing onto the current head. Supply the draft's current version from its preview.",
    input: Schema.Struct({
      ...proposalFields,
      ...proposalContent,
      version: methodParams.draft.fields.version.schema,
    }),
    permission: "proposal",
  },
  preview: {
    name: "preview_proposal",
    cli: "preview",
    title: "Preview a proposal",
    description:
      "Show the proposal's status, changes and preview, whether it is stale, and how it rebases onto the head.",
    input: Schema.Struct({ documentId, proposalId: proposalFields.proposalId }),
    permission: "read",
  },
  withdraw: {
    name: "withdraw_proposal",
    cli: "reject",
    title: "Withdraw a proposal",
    description:
      "Discard a draft proposal without changing the character. Paired agents can discard their own drafts.",
    input: Schema.Struct({ documentId, proposalId: proposalFields.proposalId, requestId }),
    permission: "proposal",
  },
  edit: {
    name: "edit_document",
    cli: "edit",
    title: "Edit a document directly",
    description:
      "Commit document operations as a new revision. A paired agent can edit directly only when the person enabled direct edits. If the host answers proposal-required, submit a proposal.",
    input: Schema.Struct({
      documentId,
      baseRevision,
      ops,
      summary: Schema.optionalKey(summary),
      requestId,
    }),
    permission: "direct-edit",
  },
  rename: {
    name: "rename",
    cli: "rename",
    title: "Rename a part",
    description: "Rename a part as a direct edit.",
    input: Schema.Struct({ documentId, baseRevision, requestId, part: PartId, label: Label }),
    permission: "direct-edit",
  },
  steer: {
    name: "steer",
    cli: "steer",
    title: "Steer a generator",
    description: "Commit a generator parameter patch as a direct edit, keeping manual edits.",
    input: Schema.Struct({ documentId, baseRevision, requestId, steer }),
    permission: "direct-edit",
  },
  upgrade: {
    name: "upgrade",
    cli: "upgrade",
    title: "Upgrade a document",
    description: "Upgrade an older character to this build's feature versions in one revision.",
    input: Schema.Struct({ documentId, baseRevision, requestId }),
    permission: "direct-edit",
  },
  receipt: {
    name: "check_request",
    cli: "receipt",
    title: "Check a request",
    description:
      "Check whether a request committed on a document without sending it again. Use after a lost reply or host restart.",
    input: Schema.Struct({ documentId, requestId }),
    permission: "read",
  },
  watch: {
    name: "watch",
    cli: "watch",
    title: "Watch commits",
    description:
      "Watch incoming commits, optionally for one document. Human connections also receive steering updates.",
    input: Schema.Struct({ documentId: Schema.optionalKey(documentId) }),
    permission: "read",
  },
  inbox: {
    name: "read_inbox",
    cli: "inbox",
    title: "Read steering inbox",
    description:
      "Read messages from the person for this pairing, oldest first. Each cursor identifies the manual changes the message refers to. Acknowledge each message once you read it.",
    input: methodParams["inbox.read"].mapFields(({ all }) => ({
      all: all.annotate({ description: "Include messages you already acknowledged." }),
    })),
    permission: "read",
  },
  acknowledge: {
    name: "ack_steering",
    cli: "ack",
    title: "Acknowledge a steering message",
    description:
      "Tell the person you read a message. Acknowledging advances your manual-change cursor for its document. You can acknowledge messages from your own pairing and safely retry.",
    input: methodParams["inbox.ack"],
    permission: "write",
  },
  applied: {
    name: "report_applied",
    cli: "applied",
    title: "Report what you applied",
    description:
      "Link a steering message to the request that you committed for it. A proposal leaves the message awaiting review until the person accepts that version.",
    input: methodParams["inbox.applied"],
    permission: "write",
  },
  reviewCapabilities: {
    name: "review_capabilities",
    cli: "review",
    title: "Review capabilities",
    description:
      "Show whether a review renderer is available, its GPU, and the presets, sheets, views, surfaces, lights and pixel ratios it supports.",
    input: methodParams["review.capabilities"],
    permission: "read",
  },
  reviewExport: {
    name: "export_character",
    cli: "export",
    title: "Export character",
    description:
      "Export a committed revision as a GLB with the desktop's exporter. The manifest records the exact revision and digest, GLB SHA-256 and size, provenance, credits, inventory and GPU. Wardrobe exports put each saved outfit in its own scene with its own rig and clips.",
    input: Schema.Struct({
      ...reviewTarget,
      wardrobe: methodParams["review.export"].fields.wardrobe,
    }),
    permission: "render",
  },
  reviewInspect: {
    name: "inspect_character",
    cli: "inspect",
    title: "Inspect character",
    description: `Export a committed revision and render the actual GLB offscreen. Sheets include ${reviewSheets.join(", ")}. The default is body, portrait (when there is a face) and silhouette. The manifest records the revision, GLB SHA-256, metrics, clips, expressions, readiness, notes and GPU.`,
    input: Schema.Struct({
      ...reviewTarget,
      sheets: reviewInspect.sheets,
      shots: reviewInspect.shots,
      width: reviewInspect.width,
      height: reviewInspect.height,
      pixelRatio: reviewInspect.pixelRatio,
      light: reviewInspect.light,
      inline: Schema.optionalKey(
        Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 12 })),
      ).annotate({ description: `Images to return inline (default ${reviewInlineDefault}).` }),
    }),
    permission: "render",
  },
  reviewImage: {
    name: "review_image",
    title: "Review image",
    description:
      "Fetch an image from an earlier character inspection by its SHA-256. The host serves images issued by this project.",
    input: Schema.Struct({ sha256: methodParams["review.read"].fields.sha256 }),
    permission: "read",
  },
  artList: {
    name: "art_requests",
    cli: "art list",
    title: "Art requests",
    description:
      "List open art briefs, including their document, revision, direction, attachments and replies.",
    input: Schema.Struct({
      all: methodParams["art.list"].fields.all.annotate({
        description: "Include cancelled requests.",
      }),
    }),
    permission: "read",
  },
  artBrief: {
    name: "art_brief",
    cli: "art show",
    title: "Art brief",
    description:
      "Read one art brief, its attached editor views, what the host can apply, and any earlier replies. Make the artwork in this conversation, or tell the person if they need to import a file.",
    input: methodParams["art.get"],
    permission: "read",
  },
  artSubmit: {
    name: "art_submit",
    cli: "art submit",
    title: "Submit artwork",
    description: `Answer a brief with an ${artReplyFormat} v1 reply. Turnaround uses a square 2×2 sheet (front, profile facing left, rear, profile facing right on #ff00ff). Depth uses a depth image framed like the front view. Trace uses an ${traceMapFormat}. Variation uses document operations. The host checks the reply and drafts a proposal on the brief's revision. Reuse submissionId to retry.`,
    input: Schema.Struct({
      ...methodParams["art.get"].fields,
      submissionId: Schema.optionalKey(methodParams["art.submit"].fields.submissionId),
      summary: variation.fields.summary,
      attribution: variation.fields.attribution.annotate({
        description:
          "Credit the maker, licence and source. The credits carry through to the character and its exports.",
      }),
      imageFile: Schema.optionalKey(Schema.String).annotate({
        description: "Absolute path to your PNG, JPEG or WebP.",
      }),
      imageBase64: Schema.optionalKey(Schema.String).annotate({
        description: "Picture bytes in base64, instead of imageFile.",
      }),
      height: turnaround.fields.height,
      coverage: turnaround.fields.coverage,
      traceMap: turnaround.fields.traceMap,
      operations: Schema.optionalKey(Operations.check(Schema.isMaxLength(artLimits.operations))),
    }),
    permission: "proposal",
  },
  artCapabilities: {
    name: "art_capabilities",
    cli: "art capabilities",
    title: "Art capabilities",
    description:
      "Show which art replies the host can turn into proposals, why it only records others, and the picture limits.",
    input: methodParams["art.capabilities"],
    permission: "read",
  },
  sessionRead: {
    name: "session_read",
    cli: "session read",
    title: "Read the live session",
    description:
      "Read the workshop's session state and live controls, with an optional viewport image.",
    input: methodParams["session.read"],
    permission: "read",
    pending: true,
  },
  sessionQuery: {
    name: "session_query",
    cli: "session query",
    title: "Query the live session",
    description: "Query the workshop's live controls using the query format of its UI snapshot.",
    input: methodParams["session.query"].mapFields(({ query }) => ({
      query: query.annotate({
        description: 'A ui-sdk query, for example {"within":"Part","text":"wing"}.',
      }),
    })),
    permission: "read",
    pending: true,
  },
  sessionAct: {
    name: "session_act",
    cli: "session act",
    title: "Act in the live session",
    description:
      "Run ordered UI steps against the workshop's current document stamp. Use the live snapshot for control names, actions and step arguments. Character edits become proposals unless direct edits are allowed. The person can take control at any time.",
    input: methodParams["session.act"].mapFields(({ steps, ...fields }) => ({
      ...fields,
      steps: steps.annotate({
        description:
          "An array of ui-sdk steps. Each step has a ref and action, and can include an args array. Get the refs and actions from the live snapshot.",
      }),
    })),
    permission: "session-act",
    pending: true,
  },
  sessionWait: {
    name: "session_wait",
    cli: "session wait",
    title: "Wait for a session event",
    description:
      "Wait for a live session event after the given cursor, optionally filtering event kinds.",
    input: methodParams["session.wait"],
    permission: "read",
    pending: true,
  },
  sessionImage: {
    name: "session_image",
    cli: "session image",
    title: "Read a session image",
    description: "Fetch a live viewport image by its capture ID and byte offset.",
    input: methodParams["session.image"],
    permission: "read",
    pending: true,
  },
} as const satisfies Record<string, ActionDefinition>;
