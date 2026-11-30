import {
  CharacterDocument,
  JsonValue,
  Label,
  Operation,
  Operations,
  PartId,
} from "@irudd/document";
import { Schema } from "effect";
import {
  ArtReply,
  artLimits,
  artReplyFormat,
  methodParams,
  ReviewShot,
  reviewSheets,
  traceMapFormat,
} from "../wire/index.js";
import { reviewViews, viewportSignatures, viewportViews } from "../wire/viewport.js";

export interface ActionDefinition<S extends Schema.Decoder<unknown> = Schema.Decoder<unknown>> {
  readonly name: string;
  readonly mcp?: true;
  readonly cli?: string;
  readonly cliArgs?: string;
  readonly cliDescription?: string;
  readonly cliAudience?: "agent";
  readonly summary: string;
  readonly title: string;
  readonly description: string;
  readonly input: S;
  readonly mcpInput?: Schema.Decoder<unknown>;
  readonly permission:
    | "read"
    | "render"
    | "create"
    | "proposal"
    | "refine"
    | "withdraw"
    | "direct-edit"
    | "decide"
    | "pairing"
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
const proposalId = methodParams.draft.fields.proposalId.annotate({
  description:
    "Choose an ID when drafting, such as prop-longer-tail. Use prop- followed by lowercase letters, digits or hyphens, and reuse the same ID for later actions on that draft.",
});
const messageId = methodParams["inbox.ack"].fields.messageId.annotate({
  description: "The steering message ID from the inbox, beginning with stm-.",
});
const artId = methodParams["art.get"].fields.artId.annotate({
  description: "The art request ID from the inbox or art brief list, beginning with art-.",
});
const revision = methodParams.changes.fields.since;
const pairedAgent = methodParams["pair.revoke"].fields.agent.annotate({
  description: "A short lowercase agent ID, such as codex.",
});
const baseRevision = revision.annotate({
  description: "The document revision you read and prepared this change against.",
});
const ops = Operations.annotate({
  description:
    'Document operations such as {"op":"part.rename","part":"p-head","label":"Skull"}. generation.steer.params is a merge patch.',
});
const operationNames = Operation.members.map((operation) => operation.fields.op.literal);
const keys = (fields: Schema.Struct.Fields) =>
  Object.keys(fields).map((key) => (fields[key]?.ast.context?.isOptional ? `${key}?` : key));
const operationKeys = Operation.members
  .map(({ fields: { op, ...fields } }) => `${op.literal}(${keys(fields).join(",")})`)
  .join(" ");
const compactOps = Schema.Array(
  Schema.StructWithRest(Schema.Struct({ op: Schema.Literals(operationNames) }), [
    Schema.Record(Schema.String, Schema.Unknown),
  ]),
)
  .check(Schema.isMinLength(1), Schema.isMaxLength(256))
  .annotate({
    description: "Operation objects with the keys listed in this tool's description.",
  });
const opDescription = `Operation keys (?: optional): ${operationKeys}. See ops_reference.`;
const summary = Schema.String.check(Schema.isMaxLength(500)).annotate({
  description: "What the change does and why.",
});
const proposalFields = {
  documentId,
  baseRevision,
  proposalId,
  summary,
  requestId,
};
const steer = Schema.Record(Schema.String, JsonValue).annotate({
  description:
    'A JSON merge patch for generator parameters, e.g. {"tail":{"length":1.2}}. Manual edits are kept.',
});
const proposalContent = {
  ops: Schema.optionalKey(ops),
  document: Schema.optionalKey(CharacterDocument).annotateKey({
    description: "The full replacement character document.",
  }),
  steer: Schema.optionalKey(steer),
};
const compactProposalContent = {
  ...proposalContent,
  ops: Schema.optionalKey(compactOps),
  document: Schema.optionalKey(Schema.Record(Schema.String, Schema.Unknown)).annotateKey({
    description: "Full replacement character document. See ops_reference with schema: document.",
  }),
};
const proposalChoice = "Provide exactly one of ops, document or steer.";

export const reviewPresetDefault = "clay";
export const reviewWidthDefault = 512;
export const reviewPixelRatioDefault = 2;

const reviewTarget = {
  documentId,
  revision: methodParams["review.export"].fields.revision.annotate({
    description: "A committed revision. Defaults to the head when the host receives the request.",
  }),
  preset: Schema.optionalKey(methodParams["review.export"].fields.preset).annotate({
    description: `Export preset. Defaults to ${reviewPresetDefault}.`,
  }),
};
const reviewInspect = methodParams["review.inspect"].fields;
export const reviewInlineDefault = 6;

const [variation, turnaround] = ArtReply.members;
const draftVersion = methodParams.draft.fields.version.schema.annotate({
  description: "The draft's current version from the proposal preview.",
});
const editFields = { documentId, baseRevision, summary: Schema.optionalKey(summary), requestId };
const sessionStep = Schema.Union([
  Schema.Struct({
    ref: Schema.String,
    action: Schema.Literal("setCameraPreset"),
    args: Schema.Tuple([Schema.Literals(viewportViews)]),
  }),
  Schema.Struct({
    ref: Schema.String,
    action: Schema.String.check(
      Schema.makeFilter((value) => value !== "setCameraPreset" || "Use a named camera preset."),
    ),
    args: Schema.optionalKey(Schema.Array(Schema.Unknown)),
  }),
]);
const artInput = Schema.Struct({
  artId,
  submissionId: Schema.optionalKey(methodParams["art.submit"].fields.submissionId).annotate({
    description: "Reuse the same key to retry.",
  }),
  summary: variation.fields.summary.annotate({ description: "Summary for the reviewer." }),
  attribution: variation.fields.attribution.annotate({ description: "Maker, licence and source." }),
  imageFile: Schema.optionalKey(Schema.String).annotate({
    description: "Absolute path to your PNG, JPEG or WebP.",
  }),
  imageBase64: Schema.optionalKey(Schema.String).annotate({
    description: "Base64 image instead of imageFile.",
  }),
  height: turnaround.fields.height.annotate({ description: "Standing height in metres." }),
  coverage: turnaround.fields.coverage.annotate({ description: "Wearable coverage." }),
  traceMap: turnaround.fields.traceMap.annotateKey({
    description: "Trace or fitted turnaround map.",
  }),
  operations: Schema.optionalKey(
    Operations.check(Schema.isMaxLength(artLimits.operations)),
  ).annotate({
    description: "Apply operations to the draft version named in brief.refinement.",
  }),
});

export const actions = {
  status: {
    name: "workshop_status",
    cli: "status",
    summary: "Show the project and your identity.",
    mcp: true,
    cliArgs: "",
    title: "Workshop status",
    description:
      "Show the open project, its host and your connection identity. Agents can read, create documents and draft proposals. Each document's agentDirectEdit policy controls whether a paired agent can commit edits directly. Read the document to check its current policy.",
    cliDescription:
      "Show the open project, host, connection identity and pairing information available to you.",
    input: methodParams["project.info"],
    permission: "read",
  },
  starters: {
    name: "list_starters",
    cli: "starters",
    summary: "List starting forms.",
    mcp: true,
    cliArgs: "",
    title: "List starters",
    description:
      "List the host's starting forms. Generator starters offer presets and, when seeded, deterministic seeds. Form starters are prepared family documents.",
    input: methodParams.starters,
    permission: "read",
  },
  documents: {
    name: "list_documents",
    cli: "list",
    summary: "List documents and their revisions.",
    mcp: true,
    cliArgs: "",
    title: "List documents",
    description: "List documents in the project with their head revision.",
    input: methodParams.documents,
    permission: "read",
  },
  create: {
    name: "create_document",
    cli: "new",
    summary: "Create a character from a starter.",
    mcp: true,
    cliArgs: "<doc-id>",
    title: "Create a document",
    description:
      "Create a document from a starter. Give at most one of preset and seed. A generator starter uses its default preset when neither is given.",
    input: methodParams.start.mapFields(({ params: _params, ...fields }) => ({
      ...fields,
      documentId,
      requestId,
      starter: fields.starter.annotate({
        description: "Starter ID from the starter list, for example frame-creature.",
      }),
      preset: fields.preset.annotate({
        description: "A named generator preset. Supply a preset or a seed.",
      }),
      seed: fields.seed.annotate({
        description: "An integer seed for a seeded generator. Supply a seed or a preset.",
      }),
      label: fields.label.annotate({
        description: "Optional display label for the new character.",
      }),
    })),
    permission: "create",
  },
  document: {
    name: "read_document",
    cli: "show",
    summary: "Read the current character.",
    mcp: true,
    cliArgs: "<doc-id>",
    cliDescription: "Read the current character, including sculpt and mesh data.",
    title: "Read a document",
    description:
      "Read the head revision, policy, parts tree and generator parameters. Use its revision as the base for changes. Pass partId for one part's complete data. Full character detail can exceed client output limits. Use partId to read only the part you need.",
    input: Schema.Struct({
      documentId,
      detail: Schema.optionalKey(Schema.Literals(["summary", "full"])).annotate({
        description:
          "Defaults to summary. Full returns the complete character. Pass partId to limit the response to one part.",
      }),
      partId: Schema.optionalKey(PartId).annotate({
        description: "Return full detail for this part only, with the head revision and policy.",
      }),
    }),
    permission: "read",
  },
  history: {
    name: "document_history",
    cli: "history",
    summary: "List revisions and proposals.",
    mcp: true,
    cliArgs: "<doc-id>",
    title: "Document history",
    description:
      "Show every revision with its author, kind, undo state and change count, and every proposal with its status.",
    input: Schema.Struct({ documentId }),
    permission: "read",
  },
  proposals: {
    name: "proposals",
    cli: "proposals",
    summary: "List proposals and their status.",
    cliArgs: "<doc-id>",
    title: "List proposals",
    description: "List a document's proposals with their status.",
    input: Schema.Struct({ documentId }),
    permission: "read",
  },
  changes: {
    name: "read_changes",
    cli: "changes",
    summary: "Show field changes since a revision.",
    mcp: true,
    cliArgs: "<doc-id>",
    title: "Read changes",
    description:
      'Read field changes after a revision. Set by to "human" to see the person\'s edits.',
    cliDescription:
      "Read field changes after a revision. Use --by human to see edits made by a person.",
    input: methodParams.changes.mapFields((fields) => ({
      documentId,
      since: fields.since.annotate({
        description: "Starting revision. Only later revisions are returned.",
      }),
      by: fields.by.annotate({ description: "Filter changes by human or agent author." }),
    })),
    permission: "read",
  },
  diff: {
    name: "diff",
    cli: "diff",
    summary: "Compare two revisions.",
    cliArgs: "<doc-id> <from> <to>",
    title: "Compare revisions",
    description: "Show the net field changes between two revisions.",
    input: methodParams.diff,
    permission: "read",
  },
  propose: {
    name: "propose_change",
    cli: "propose",
    summary: "Draft a change for review.",
    mcp: true,
    cliArgs: "<doc-id> <proposal-id>",
    title: "Propose a change",
    description: `Draft changes against a revision and use Viewport.showDraft with the returned proposal ID. ${proposalChoice} ${opDescription}`,
    cliDescription:
      "Draft a proposal for review. Provide document operations with --op or --ops-file.",
    input: Schema.Struct({ ...proposalFields, ...proposalContent }),
    mcpInput: Schema.Struct({ ...proposalFields, ...compactProposalContent }),
    permission: "proposal",
  },
  refine: {
    name: "refine_proposal",
    summary: "Revise a draft proposal.",
    mcp: true,
    title: "Refine a proposal",
    description: `Replace a draft proposal's content with a new version. ${proposalChoice} ${opDescription}`,
    input: Schema.Struct({
      ...proposalFields,
      ...proposalContent,
      version: draftVersion,
    }),
    mcpInput: Schema.Struct({
      ...proposalFields,
      ...compactProposalContent,
      version: draftVersion,
    }),
    permission: "refine",
  },
  preview: {
    name: "preview_proposal",
    cli: "preview",
    summary: "Preview a proposal and its changes.",
    mcp: true,
    cliArgs: "<doc-id> <proposal-id>",
    title: "Preview a proposal",
    description:
      "Show the proposal's status, changes and preview, whether it is stale, and how it rebases onto the head.",
    input: Schema.Struct({ documentId, proposalId }),
    permission: "read",
  },
  withdraw: {
    name: "withdraw_proposal",
    summary: "Discard a draft proposal.",
    mcp: true,
    title: "Discard a proposal",
    description:
      "Discard a draft proposal, yours or another author's. The character stays at its current revision.",
    input: Schema.Struct({ documentId, proposalId, requestId }),
    permission: "withdraw",
  },
  accept: {
    name: "accept_proposal",
    summary: "Accept a draft proposal as a new revision.",
    mcp: true,
    title: "Accept a proposal",
    description:
      "Accept the draft version you reviewed as one new revision. Read its current version with preview_proposal first.",
    input: Schema.Struct({
      documentId,
      baseRevision,
      proposalId,
      version: draftVersion.annotate({ description: "The proposal version you reviewed." }),
      requestId,
    }),
    permission: "decide",
  },
  undo: {
    name: "undo_revision",
    summary: "Reverse an earlier revision.",
    mcp: true,
    title: "Undo a revision",
    description:
      "Append a revision that reverses an earlier one and keeps later edits. Find revisions with document_history.",
    input: Schema.Struct({
      documentId,
      baseRevision,
      target: revision.annotate({ description: "The revision to reverse." }),
      requestId,
    }),
    permission: "decide",
  },
  policy: {
    name: "set_policy",
    summary: "Choose whether agent edits commit directly or arrive as drafts.",
    mcp: true,
    title: "Set the agent edit policy",
    description:
      "Set agentDirectEdit to true to let agents edit this character directly, or false so their edits arrive as drafts.",
    input: Schema.Struct({
      documentId,
      baseRevision,
      agentDirectEdit: Schema.Boolean.annotate({
        description: "true commits agent edits directly; false turns them into drafts.",
      }),
      requestId,
    }),
    permission: "decide",
  },
  pair: {
    name: "pair_agent",
    summary: "Pair another agent with this project.",
    mcp: true,
    title: "Pair an agent",
    description:
      "Pair an agent with this project and return its credential file for an MCP server command. Pairing again rotates the credential.",
    input: Schema.Struct({
      agent: pairedAgent,
      name: Schema.optionalKey(Schema.String).annotate({
        description: "Display name, such as Claude.",
      }),
    }),
    permission: "pairing",
  },
  pairs: {
    name: "list_pairs",
    summary: "List paired agents.",
    mcp: true,
    title: "List paired agents",
    description: "List the agents paired with this project.",
    input: methodParams["pair.list"],
    permission: "read",
  },
  unpair: {
    name: "unpair_agent",
    summary: "Revoke an agent's credential.",
    mcp: true,
    title: "Unpair an agent",
    description: "Revoke an agent's credential. Its next connection is refused.",
    input: Schema.Struct({ agent: pairedAgent }),
    permission: "pairing",
  },
  reject: {
    name: "reject",
    cli: "reject",
    summary: "Turn down an agent's proposal.",
    cliArgs: "<doc-id> <proposal-id>",
    title: "Reject a proposal",
    description:
      "Turn down an agent's draft proposal. The character stays at its current revision.",
    input: Schema.Struct({ documentId, proposalId, requestId }),
    permission: "write",
  },
  edit: {
    name: "edit_document",
    cli: "edit",
    summary: "Commit document operations.",
    mcp: true,
    cliArgs: "<doc-id>",
    title: "Edit a document directly",
    description: `Commit operations when direct edits are allowed. generation.steer.params accepts a merge patch. ${opDescription}`,
    input: Schema.Struct({ ...editFields, ops }),
    mcpInput: Schema.Struct({ ...editFields, ops: compactOps }),
    permission: "direct-edit",
  },
  opsReference: {
    name: "ops_reference",
    summary: "Read the full operation or document schema.",
    mcp: true,
    title: "Document schema reference",
    description:
      "Get the full JSON schema for operations or replacement documents. Pass op to look up one operation.",
    input: Schema.Struct({
      schema: Schema.optionalKey(Schema.Literals(["operations", "document"])).annotate({
        description: "Defaults to operations. Use document for replacement documents.",
      }),
      op: Schema.optionalKey(Schema.Literals(operationNames)).annotate({
        description: "Look up one operation rather than the entire operations schema.",
      }),
    }),
    permission: "read",
  },
  rename: {
    name: "rename",
    cli: "rename",
    summary: "Rename a part.",
    cliArgs: "<doc-id> <part-id> <label>",
    title: "Rename a part",
    description: "Rename a part as a direct edit.",
    input: Schema.Struct({ documentId, baseRevision, requestId, part: PartId, label: Label }),
    permission: "direct-edit",
  },
  steer: {
    name: "steer",
    cli: "steer",
    summary: "Change generator parameters.",
    cliArgs: "<doc-id>",
    title: "Steer a generator",
    description: "Commit a generator parameter patch as a direct edit, keeping manual edits.",
    input: Schema.Struct({ documentId, baseRevision, requestId, steer }),
    permission: "direct-edit",
  },
  upgrade: {
    name: "upgrade",
    cli: "upgrade",
    summary: "Upgrade an older character.",
    cliArgs: "<doc-id>",
    title: "Upgrade a document",
    description: "Upgrade an older character to this build's feature versions in one revision.",
    input: Schema.Struct({ documentId, baseRevision, requestId }),
    permission: "direct-edit",
  },
  receipt: {
    name: "check_request",
    cli: "receipt",
    summary: "Check whether a request committed.",
    mcp: true,
    cliArgs: "<doc-id> <request-id>",
    title: "Check a request",
    description:
      "Check whether a request committed on a document without sending it again. Use after a lost reply or host restart.",
    input: Schema.Struct({ documentId, requestId }),
    permission: "read",
  },
  watch: {
    name: "watch",
    cli: "watch",
    summary: "Watch commits as they happen.",
    cliArgs: "[doc-id]",
    title: "Watch commits",
    description:
      "Watch incoming commits, optionally for one document. Human connections also receive steering updates.",
    input: Schema.Struct({ documentId: Schema.optionalKey(documentId) }),
    permission: "read",
  },
  inbox: {
    name: "read_inbox",
    cli: "inbox",
    summary: "Read messages for this pairing.",
    mcp: true,
    cliArgs: "",
    cliAudience: "agent",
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
    summary: "Acknowledge a steering message.",
    mcp: true,
    cliArgs: "<message-id>",
    cliAudience: "agent",
    title: "Acknowledge a steering message",
    description:
      "Tell the person you read a message. Acknowledging advances your manual-change cursor for its document. You can acknowledge messages from your own pairing and safely retry.",
    input: Schema.Struct({ messageId }),
    permission: "write",
  },
  applied: {
    name: "report_applied",
    cli: "applied",
    summary: "Link a message to an edit or proposal.",
    mcp: true,
    cliArgs: "<message-id>",
    cliAudience: "agent",
    title: "Report what you applied",
    description:
      "Link a steering message to the request that you committed for it. A proposal leaves the message awaiting review until that version is accepted.",
    input: Schema.Struct({ messageId, documentId, requestId }),
    permission: "write",
  },
  reviewCapabilities: {
    name: "review_capabilities",
    cli: "review",
    summary: "Check available review renderers.",
    mcp: true,
    cliArgs: "",
    title: "Review capabilities",
    description:
      "Show whether a review renderer is available, its GPU, and the presets, sheets, views, surfaces, lights and pixel ratios it supports.",
    input: methodParams["review.capabilities"],
    permission: "read",
  },
  reviewExport: {
    name: "export_character",
    cli: "export",
    summary: "Export a committed revision as GLB.",
    mcp: true,
    cliArgs: "<doc-id>",
    title: "Export character",
    description:
      "Export a committed revision as a GLB with the desktop's exporter. The manifest records the exact revision and digest, GLB SHA-256 and size, provenance, credits, inventory and GPU. Wardrobe exports put each saved outfit in its own scene with its own rig and clips.",
    input: Schema.Struct({
      ...reviewTarget,
      wardrobe: methodParams["review.export"].fields.wardrobe.annotate({
        description: "Export each saved outfit as a scene with its own rig and clips.",
      }),
    }),
    permission: "render",
  },
  reviewInspect: {
    name: "inspect_character",
    cli: "inspect",
    summary: "Render a revision and show metrics.",
    mcp: true,
    cliArgs: "<doc-id>",
    title: "Inspect character",
    description: `Render a committed revision offscreen. Sheets include ${reviewSheets.join(", ")}. Defaults to body, portrait and silhouette. For a draft, use Viewport.showDraft then a live capture with session_read.`,
    input: Schema.Struct({
      ...reviewTarget,
      sheets: reviewInspect.sheets.annotate({
        description: "Image groups to render, such as body or silhouette.",
      }),
      shots: Schema.optionalKey(
        Schema.Array(
          ReviewShot.mapFields((fields) => ({
            ...fields,
            view: Schema.Literals(reviewViews),
          })),
        ).check(Schema.isMaxLength(24)),
      ).annotate({
        description: "Extra views in addition to sheets. Pass sheets: [] for shots only.",
      }),
      width: reviewInspect.width.annotate({
        description: `Image width in CSS pixels. Defaults to ${reviewWidthDefault}.`,
      }),
      height: reviewInspect.height.annotate({
        description: "Image height in CSS pixels. Defaults to the width.",
      }),
      pixelRatio: reviewInspect.pixelRatio.annotate({
        description: `Device pixels per CSS pixel. Defaults to ${reviewPixelRatioDefault}.`,
      }),
      light: reviewInspect.light.annotate({
        description: "Default light for shots. Use a light from the renderer's capabilities.",
      }),
      inline: Schema.optionalKey(
        Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 12 })),
      ).annotate({ description: `Images to return inline (default ${reviewInlineDefault}).` }),
    }),
    permission: "render",
  },
  reviewImage: {
    name: "review_image",
    summary: "Fetch an earlier review image.",
    mcp: true,
    title: "Review image",
    description: "Fetch an image from a project inspection by SHA-256.",
    input: Schema.Struct({
      sha256: methodParams["review.read"].fields.sha256.annotate({
        description: "The 64-digit lowercase SHA-256 from the inspection manifest.",
      }),
    }),
    permission: "read",
  },
  artList: {
    name: "art_requests",
    cli: "art list",
    summary: "List art briefs.",
    mcp: true,
    cliArgs: "",
    title: "Art requests",
    description: "List open art briefs and replies.",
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
    summary: "Read an art brief and its replies.",
    mcp: true,
    cliArgs: "<art-id>",
    title: "Art brief",
    description: "Read an art brief, views and replies. Refinements name the target draft version.",
    input: Schema.Struct({ artId }),
    permission: "read",
  },
  artSubmit: {
    name: "art_submit",
    cli: "art submit",
    summary: "Answer an art brief.",
    mcp: true,
    cliArgs: "<art-id>",
    title: "Submit artwork",
    description: `Submit an ${artReplyFormat} v1 reply on the brief's revision. Turnaround: 2×2 front, left-facing profile, rear, right-facing profile on #ff00ff. Depth: match the front view. Trace: ${traceMapFormat}. Variation: operations. ${opDescription}`,
    cliDescription:
      "Answer an art brief or import a reply made elsewhere. Reuse --submission-id when retrying the same reply.",
    input: artInput,
    mcpInput: artInput.mapFields((fields) => ({
      ...fields,
      operations: Schema.optionalKey(compactOps.check(Schema.isMaxLength(artLimits.operations))),
    })),
    permission: "proposal",
  },
  artCapabilities: {
    name: "art_capabilities",
    cli: "art capabilities",
    summary: "Check supported art replies.",
    mcp: true,
    cliArgs: "",
    title: "Art capabilities",
    description: "Show supported art replies and image limits.",
    input: methodParams["art.capabilities"],
    permission: "read",
  },
  sessionRead: {
    name: "session_read",
    cli: "session read",
    cliAudience: "agent",
    summary: "Read the live workshop.",
    mcp: true,
    cliArgs: "",
    title: "Read the live session",
    description:
      "Read live controls, selection, part IDs and cursor. state.operations lists current work. state.affectedParts names the latest edit's parts. Use session_wait for the person's next instruction.",
    input: methodParams["session.read"].mapFields(({ capture }) => ({
      capture: capture.annotateKey({
        description: 'True for the viewport with overlays, "scene" for the scene alone.',
      }),
    })),
    permission: "read",
  },
  sessionQuery: {
    name: "session_query",
    cli: "session query",
    cliAudience: "agent",
    summary: "Find live workshop controls.",
    mcp: true,
    cliArgs: "<query-json>",
    title: "Query the live session",
    description: "Query live controls.",
    input: methodParams["session.query"].mapFields(({ query }) => ({
      query: query.annotateKey({
        description:
          'Find live controls, for example {"text":"Camera angles"}. Get part IDs from session_read.state.parts.',
      }),
    })),
    permission: "read",
  },
  sessionAct: {
    name: "session_act",
    cli: "session act",
    cliAudience: "agent",
    summary: "Run live workshop actions.",
    mcp: true,
    cliArgs: "<steps-json>",
    title: "Act in the live session",
    description: `Run live UI steps using the current stamp. Use ref "Viewport" and positional args for ${viewportSignatures.join("; ")}. showDraft takes a proposalId from propose_change or a draftId from a live edit. Capture the shown draft with session_read. Edit receipts include affectedParts when the edit has a candidate. A no-op step reports unchanged: true.`,
    input: methodParams["session.act"].mapFields(({ stamp, steps, newDraft, intent }) => ({
      stamp: stamp.annotate({
        description: "Stamp from session_read, or null.",
      }),
      steps: steps.annotateKey({
        description: "UI steps with ref, action and optional args.",
      }),
      newDraft: newDraft.annotateKey({ description: "Replace your pending draft with this one." }),
      intent: intent.annotateKey({
        description: "Signal looking, pointing, or editing a live form control.",
      }),
    })),
    mcpInput: methodParams["session.act"].mapFields((fields) => ({
      ...fields,
      stamp: fields.stamp.annotate({ description: "Stamp from session_read, or null." }),
      steps: Schema.Array(sessionStep).annotate({
        description: "Live UI steps with ref, action and positional args.",
      }),
      newDraft: fields.newDraft.annotate({
        description: "Start a fresh draft when a form edit requires review.",
      }),
      intent: fields.intent.annotate({
        description: "Indicate looking, pointing or editing a live control.",
      }),
    })),
    permission: "session-act",
  },
  sessionWait: {
    name: "session_wait",
    cli: "session wait",
    cliAudience: "agent",
    summary: "Wait for a workshop event.",
    mcp: true,
    cliArgs: "<cursor>",
    title: "Wait for a session event",
    description:
      "Use this after reading an open workshop or finishing an action when you would otherwise wait in chat. Wait up to 50 seconds after the cursor from your latest result. On timeout, use the returned cursor and wait again. Codex wakes only while waiting inside a tool call.",
    cliDescription:
      "Wait for an event after the cursor from your latest result. Run in the background in Claude Code. Prints the event and exits 0, or returns a cursor and exits 2 at the optional timeout.",
    input: methodParams["session.wait"].mapFields(({ after, for: kinds, timeoutMs }) => ({
      after: after.annotate({ description: "Opaque cursor from your latest session result." }),
      for: kinds.annotateKey({
        description:
          "Optional filter. Defaults include steering, takeover, confirmation, window changes and acts from other connections.",
      }),
      timeoutMs: timeoutMs.annotateKey({ description: "Milliseconds to wait, up to 50000." }),
    })),
    permission: "read",
  },
  sessionImage: {
    name: "session_image",
    cli: "session image",
    cliAudience: "agent",
    summary: "Read a live viewport image.",
    cliArgs: "<capture-id>",
    title: "Read a session image",
    description: "Fetch a live viewport PNG by capture ID and save it to a file.",
    input: methodParams["session.image"].mapFields(({ id, offset }) => ({
      id: id.annotate({ description: "Capture ID returned by session_read or session_act." }),
      offset: offset.annotate({ description: "Byte offset within the PNG, starting at zero." }),
    })),
    permission: "read",
  },
} as const satisfies Record<string, ActionDefinition>;

export function exposedActions(surface: "mcp" | "cli"): ReadonlyArray<ActionDefinition> {
  const catalog: ReadonlyArray<ActionDefinition> = Object.values(actions);
  return catalog.filter((action) => action[surface] && !action.pending);
}

export function mcpDescription(action: ActionDefinition): string {
  const permission: Record<ActionDefinition["permission"], string> = {
    read: "Read-only.",
    render: "Requires a workshop renderer.",
    create: "Creates a document.",
    proposal: "Creates a proposal the person reviews.",
    refine: "Updates a proposal for the person to review.",
    withdraw: "Commits a revision that records the discard.",
    "direct-edit": `Needs direct-edit permission. Otherwise use ${actions.propose.name}.`,
    decide: "Commits a revision as you, the same as the person's own decision.",
    pairing: "Changes which agents can connect to this project.",
    write: "Updates this pairing's steering state.",
    "session-act": "The person can take control at any time.",
  };
  return `${action.description} ${permission[action.permission]}`;
}
