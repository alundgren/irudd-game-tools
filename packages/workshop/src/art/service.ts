import { Effect } from "effect";
import { createHash } from "node:crypto";
import { actions } from "../actions/catalog.js";
import { steeringCli, steeringMcp, type SteeringPromptTransport } from "../actions/guide.js";
import {
  assetCreditsNamespace,
  AssetCredit,
  canonicalJson,
  decodeWith,
  diagnostic,
  isJson,
  isJsonObject,
  mergeAssetCredits,
  readAssetCredits,
  type Actor,
  type CharacterDocument,
  type Diagnostic,
  type Json,
} from "@irudd/document";
import type { ApplyResult, Project, Session } from "../contract/project.js";
import {
  artBriefFormat,
  artImageTypes,
  artKinds,
  artLimits,
  artReplyFormat,
  briefIntent,
  traceIntents,
  traceMapFormat,
  type ArtApply,
  type AttachmentRole,
  type ArtBrief,
  type ArtCapabilities,
  type ArtFile,
  type ArtKind,
  type ArtPutResult,
  type ArtReadView,
  type ArtReply,
  type ArtRequestView,
  type ArtSubmissionView,
  type ArtSubmitResult,
  type TraceIntent,
} from "../wire/art.js";
import type { SteeringMessage } from "../wire/steering.js";
import {
  SteeringError,
  steeringMessageId,
  type AgentLink,
  type PairingSource,
  type Steering,
} from "../steering/service.js";
import { imageSize } from "./images.js";
import type {
  ArtStore,
  StoredFile,
  StoredPending,
  StoredRequest,
  StoredSubmission,
} from "./store.js";

export class ArtError extends Error {
  readonly _tag: string;
  readonly [field: string]: unknown;
  constructor(tag: string, message: string, fields: Record<string, unknown> = {}) {
    super(message);
    this._tag = tag;
    Object.assign(this, fields);
  }
}

export interface ArtTranslatorInput {
  readonly brief: ArtBrief;
  readonly document: CharacterDocument;
  readonly reply: ArtReply;
  readonly files: ReadonlyArray<ArtFile>;
  readonly read: (digest: string) => Promise<Uint8Array>;
}

export interface ArtTranslation {
  readonly fit?: { readonly needsRepair: boolean; readonly score: number };
  readonly operations: ReadonlyArray<Json>;
  readonly notes?: ReadonlyArray<string>;
}

export interface ArtTranslator {
  readonly kind: ArtKind;
  readonly intent?: TraceIntent;
  readonly id: string;
  translate(
    input: ArtTranslatorInput,
  ): ReadonlyArray<Json> | ArtTranslation | Promise<ReadonlyArray<Json> | ArtTranslation>;
  check?(brief: ArtBrief, document: CharacterDocument): string | undefined;
  readonly guidance?: ReadonlyArray<string>;
}

export const variationTranslator: ArtTranslator = {
  kind: "variation",
  id: "operations",
  translate: ({ reply }) => (reply.kind === "variation" ? reply.operations : []),
};

export interface ArtCaller {
  readonly actor: Actor;
  readonly role: "human" | "agent";
  readonly session: Session;
  readonly link?: AgentLink;
  readonly key: string;
}

export type ArtCut =
  | "request-stored"
  | "submission-pending"
  | "proposal-committed"
  | "submission-recorded";

interface Pairing {
  readonly agent: string;
  readonly pairingId: string;
}

export interface ArtOptions {
  readonly project: Project;
  readonly store: ArtStore;
  readonly steering: Steering;
  readonly pairings: PairingSource;
  readonly apply: (caller: ArtCaller, request: unknown) => Promise<ApplyResult>;
  readonly now?: () => number;
  readonly shipped?: (digest: string) => boolean;
  readonly cut?: (point: ArtCut) => void;
}

interface Upload {
  readonly mediaType: string;
  readonly total: number;
  readonly chunks: Buffer[];
  received: number;
}

type ArtRoute = ArtKind | "trace:build" | "trace:character";
const route = (kind: ArtKind, intent: TraceIntent | undefined): ArtRoute =>
  kind === "trace" && (intent === "build" || intent === "character") ? `trace:${intent}` : kind;
const briefRoute = (brief: ArtBrief): ArtRoute => route(brief.kind, briefIntent(brief));

const unavailable: Record<Exclude<ArtRoute, "variation">, ArtApply> = {
  turnaround: {
    available: false,
    translator: null,
    reason:
      "This host has no repaint translator. Use the packaged host or the desktop to propose a repaint.",
    actions: ["Open the project in the desktop app so it owns the project, then submit again."],
  },
  trace: {
    available: false,
    translator: null,
    reason:
      "This host has no trace fit translator: fitting a trace map's face landmarks and depth pairs measures the part's sheet with the desktop's raster.",
    actions: [
      "Open the project in the desktop app so it owns the project, then submit again.",
      "Keep the recorded trace map; save it with art show --out.",
    ],
  },
  "trace:character": {
    available: false,
    translator: null,
    reason: "The open tracing dialog builds a new character from the returned map.",
    actions: ["Return a trace map to the tracing dialog."],
  },
  "trace:build": {
    available: false,
    translator: null,
    reason:
      "This host has no trace build translator: building parts from a trace map's outlines measures the anchor part's sheet with the desktop's raster.",
    actions: [
      "Open the project in the desktop app so it owns the project, then submit again.",
      "Keep the recorded trace map; save it with art show --out.",
    ],
  },
  depth: {
    available: false,
    translator: null,
    reason:
      "This host has no depth translator: fitting a depth pass to the portrait draws it with the desktop's raster.",
    actions: [
      "Open the project in the desktop app so it owns the project, then submit again.",
      "Keep the recorded depth image; save it with art show --out.",
    ],
  },
};

const hex = (text: string) => createHash("sha256").update(text).digest("hex");

export function artRequestId(projectId: string, agent: string, requestId: string): string {
  return "art-" + hex(`${projectId}\u0000${agent}\u0000${requestId}`).slice(0, 24);
}

export function artCommandId(
  artId: string,
  via: "agent" | "person-import",
  submitter: string,
  replyDigest: string,
): string {
  return `art.${hex(`${artId}\u0000${via}\u0000${submitter}\u0000${replyDigest}`).slice(0, 40)}`;
}

const sameActor = (a: Actor, b: Actor): boolean => a.kind === b.kind && a.id === b.id;

export function legacyArtCommandId(artId: string, submissionId: string): string {
  return `art.${hex(`${artId}\u0000${submissionId}`).slice(0, 40)}`;
}

function proposalCommand(
  request: StoredRequest,
  reply: ArtReply,
  proposal: string,
  requestId: string,
  ops: ReadonlyArray<Json>,
  notes: ReadonlyArray<string> = [],
) {
  const brief = request.brief;
  const summary = `${brief.kind} for ${request.artId}: ${reply.summary}`;
  return {
    format: "irudd.command",
    version: 1,
    requestId,
    documentId: brief.documentId,
    expectedRevision: brief.revision,
    command: {
      ...(brief.refinement
        ? { type: "proposal.refine", version: brief.refinement.version }
        : { type: "proposal.create" }),
      proposal,
      summary: (notes.length ? `${summary} (${notes.join(" ")})` : summary).slice(0, 500),
      content: { kind: brief.refinement ? "draft-ops" : "ops", ops },
    },
  } as const;
}

const sameJson = (a: unknown, b: unknown): boolean => {
  const x: unknown = JSON.parse(JSON.stringify(a));
  const y: unknown = JSON.parse(JSON.stringify(b));
  return isJson(x) && isJson(y) ? canonicalJson(x) === canonicalJson(y) : false;
};

const replyDigest = (reply: ArtReply): string => {
  const json: unknown = JSON.parse(JSON.stringify(reply));
  return "sha256:" + hex(isJson(json) ? canonicalJson(json) : JSON.stringify(json));
};

const kindInstructions: Record<ArtRoute, ReadonlyArray<string>> = {
  variation: [
    "Act as geometry author. Return document operations against the brief's revision; keep the IDs of parts you retain.",
  ],
  turnaround: [
    "Generate one original, nonsexualized square 2x2 orthographic turnaround with your image tool: top left exact front (+Z), top right profile with the nose pointing LEFT, bottom left exact rear, bottom right profile pointing RIGHT.",
    "Equal square cells, same pose, floor and scale in every view, 5% margin, even diffuse lighting, a uniform #ff00ff background in every gap; no floor, shadow, lines, text or extra figures.",
    "For a repaint, the editor reuses the existing geometry and projects these colours onto the listed painted regions, so keep the attached source sheet's registration, silhouette and framing exactly.",
  ],
  trace: [
    "Trace corresponding visible volumes in the attached front and left-facing profile views. Use no image generation.",
    `Return an ${traceMapFormat} map: height, and 5-12 regions with id, optional parent, method (loft, volume, path or membrane), front and side outlines of 4-12 normalised [x,y] points (0,0 top left), a spine for a path, optional faceLandmarks and depthPairs.`,
  ],
  "trace:character": [
    "Return an irudd.trace-map.v1 map for a new editable character at the requested height. Use the attached front and profile pictures, normalized coordinates and separate parented loft, volume, membrane or path regions.",
  ],
  "trace:build": [
    "Trace corresponding visible volumes in the attached front and left-facing profile views. Use no image generation.",
    `Return an ${traceMapFormat} map: height, and 1-24 regions with id, optional parent region, method (loft for a body of level cross sections, volume for a solid silhouette, membrane for a thin fin or wing with correspondence same or opposite, path for a curved limb or tail along a spine), front and side outlines of 4-12 normalised [x,y] points (0,0 top left), a spine of [front x, front y, profile x, profile y, width radius, depth radius] points from socket to tip for a path, optional motionRole, outfitRole, faceLandmarks and depthPairs.`,
    "The person asked to build: each region you return becomes a new editable part on the brief's sheet, attached to its parent region.",
  ],
  depth: [
    "With your image tool, render the head in the FIRST view as a front orthographic linear depth pass on black, same camera, crop and orientation; the SECOND view is its profile for depth only.",
    "Closest is light (nose tip about 245/255), the plane through the front of the ears about 85/255, background pure black, pure grayscale, no lighting, colour, painted features or text.",
  ],
};

function creditOperations(
  document: CharacterDocument,
  ops: ReadonlyArray<Json>,
  who: {
    readonly via: "agent" | "person-import";
    readonly submittedBy: Actor;
    readonly artId: string;
    readonly kind: ArtKind;
    readonly reply: ArtReply;
    readonly shipped: (digest: string) => boolean;
  },
): Json[] | Diagnostic {
  const declared = new Set<string>(document.assets.map((a) => a.digest));
  const present = new Set(declared);
  const added: string[] = [];
  for (const [i, op] of ops.entries()) {
    if (!isJsonObject(op)) continue;
    if (op["op"] === "extension.set" && op["namespace"] === assetCreditsNamespace)
      return diagnostic(
        "schema",
        ["reply", "operations", i],
        `The host writes ${assetCreditsNamespace} from the reply's attribution; leave it out of the operations.`,
      );
    const asset = op["asset"];
    if (op["op"] === "asset.add" && isJsonObject(asset) && typeof asset["digest"] === "string") {
      added.push(asset["digest"]);
      present.add(asset["digest"]);
    }
    if (op["op"] === "asset.remove" && typeof op["digest"] === "string")
      present.delete(op["digest"]);
  }
  const credits: AssetCredit[] = [];
  for (const digest of new Set(added)) {
    if (!present.has(digest) || declared.has(digest) || who.shipped(digest)) continue;
    const credit = decodeWith(AssetCredit, {
      digest,
      via: who.via === "agent" ? "paired-agent" : "person-import",
      submittedBy: who.submittedBy,
      art: { id: who.artId, kind: who.kind },
      summary: who.reply.summary,
      ...who.reply.attribution,
    });
    if (!credit.ok)
      return diagnostic(
        "schema",
        ["reply", "attribution"],
        `The credit for ${digest} does not fit ${assetCreditsNamespace}: ${credit.diagnostics.map((d) => d.message).join(" ")}`,
      );
    credits.push(credit.value);
  }
  const fresh = (d: string) => present.has(d) && !declared.has(d);
  const stale = readAssetCredits(document);
  const inherits = stale.ok && stale.value.some((c) => fresh(c.digest));
  if (credits.length === 0 && !inherits) return [...ops];
  const keep = new Set(
    [...present].filter((d) => declared.has(d) || credits.some((c) => c.digest === d)),
  );
  const value = mergeAssetCredits(document, keep, credits);
  if (!value.ok) {
    const [first] = value.diagnostics;
    return first ?? diagnostic("schema", ["extensions", assetCreditsNamespace], "No credit.");
  }
  return [
    ...ops,
    { op: "extension.set", namespace: assetCreditsNamespace, value: value.value ?? null },
  ];
}

const isTranslation = (made: ReadonlyArray<Json> | ArtTranslation): made is ArtTranslation =>
  !Array.isArray(made);

export class Art {
  private readonly options: ArtOptions;
  private readonly now: () => number;
  private readonly translators = new Map<ArtRoute, ArtTranslator>();
  private readonly uploads = new Map<string, Upload>();
  private queue: Promise<unknown> = Promise.resolve();

  constructor(options: ArtOptions) {
    this.options = options;
    this.now = options.now ?? Date.now;
    this.translators.set("variation", variationTranslator);
  }

  register(translator: ArtTranslator): () => void {
    const at = route(translator.kind, translator.intent);
    this.translators.set(at, translator);
    return () => {
      if (this.translators.get(at) === translator) this.translators.delete(at);
    };
  }

  private apply(at: ArtRoute): ArtApply {
    const translator = this.translators.get(at);
    if (translator) return { available: true, translator: translator.id };
    return at === "variation"
      ? { available: false, translator: null, reason: "No translator." }
      : unavailable[at];
  }

  capabilities(): ArtCapabilities {
    return {
      kinds: artKinds.map((kind) => ({
        kind,
        apply: this.apply(kind),
        ...(kind === "trace"
          ? {
              intents: traceIntents.map((intent) => ({
                intent,
                apply: this.apply(route(kind, intent)),
              })),
            }
          : {}),
      })),
      producer: "paired-agent",
      limits: artLimits,
      formats: { brief: artBriefFormat, reply: artReplyFormat, traceMap: traceMapFormat },
    };
  }

  disconnected(key: string): void {
    for (const id of this.uploads.keys())
      if (id.startsWith(key + "\u0000")) this.uploads.delete(id);
  }

  async put(
    caller: ArtCaller,
    p: {
      readonly digest: string;
      readonly mediaType: string;
      readonly offset: number;
      readonly total: number;
      readonly base64: string;
    },
  ): Promise<ArtPutResult> {
    const id = `${caller.key}\u0000${p.digest}`;
    let upload = this.uploads.get(id);
    if (p.offset === 0 || !upload || upload.total !== p.total || upload.mediaType !== p.mediaType) {
      if (p.offset !== 0)
        throw new ArtError("UploadIncomplete", `Start the upload of ${p.digest} at offset 0.`, {
          digest: p.digest,
          received: 0,
        });
      upload = { mediaType: p.mediaType, total: p.total, chunks: [], received: 0 };
      this.uploads.set(id, upload);
    }
    if (p.offset !== upload.received)
      throw new ArtError(
        "UploadIncomplete",
        `Send the chunks of ${p.digest} in order: the next offset is ${upload.received}.`,
        { digest: p.digest, received: upload.received },
      );
    const chunk = Buffer.from(p.base64, "base64");
    if (chunk.length === 0 || upload.received + chunk.length > upload.total) {
      this.uploads.delete(id);
      throw new ArtError(
        "ArtRejected",
        `The chunk does not fit the declared ${upload.total} bytes.`,
        {
          digest: p.digest,
        },
      );
    }
    upload.chunks.push(chunk);
    upload.received += chunk.length;
    if (upload.received < upload.total)
      return { digest: p.digest, received: upload.received, total: upload.total, stored: null };
    this.uploads.delete(id);
    const bytes = new Uint8Array(Buffer.concat(upload.chunks));
    const put = await Effect.runPromise(
      caller.session.putBlob({ bytes, mediaType: upload.mediaType, digest: p.digest }),
    );
    const size = imageSize(bytes, put.mediaType);
    if (!size)
      throw new ArtError(
        "ArtRejected",
        `The picture size of ${p.digest} cannot be read from its header.`,
        {
          digest: p.digest,
        },
      );
    return {
      digest: p.digest,
      received: upload.received,
      total: upload.total,
      stored: { ...put, ...size },
    };
  }

  private async measure(
    digest: string,
    path: ReadonlyArray<string | number>,
    limit: number,
  ): Promise<StoredFile | Diagnostic> {
    const info = await Effect.runPromise(this.options.project.blobInfo(digest));
    if (!info)
      return diagnostic(
        "missing-asset",
        path,
        `${digest} is not staged in this project. Upload it with art.put first.`,
      );
    if (!artImageTypes.some((t) => t === info.mediaType))
      return diagnostic("schema", path, `${digest} is ${info.mediaType}; use PNG, JPEG or WebP.`);
    if (info.byteLength > limit)
      return diagnostic(
        "limit",
        path,
        `${digest} has ${info.byteLength} bytes; the limit is ${limit}.`,
      );
    const blob = await Effect.runPromise(this.options.project.blob(digest));
    const size = imageSize(blob.bytes, info.mediaType);
    if (!size) return diagnostic("schema", path, `The picture size of ${digest} cannot be read.`);
    if (
      Math.min(size.width, size.height) < artLimits.minEdge ||
      Math.max(size.width, size.height) > artLimits.maxEdge
    )
      return diagnostic(
        "limit",
        path,
        `${digest} is ${size.width} × ${size.height}; use ${artLimits.minEdge} to ${artLimits.maxEdge} pixels per edge.`,
      );
    return { digest, mediaType: info.mediaType, byteLength: info.byteLength, ...size };
  }

  async request(
    person: Actor,
    p: {
      readonly agent: string;
      readonly requestId: string;
      readonly brief: ArtBrief;
      readonly offline?: boolean;
    },
  ): Promise<ArtRequestView> {
    return this.serial(async () => {
      const { project, store } = this.options;
      const recipient = p.offline ? "offline" : p.agent;
      const artId = artRequestId(
        project.info.projectId,
        p.offline ? "file:offline" : recipient,
        p.requestId,
      );
      const existing = store.request(artId);
      if (existing) {
        if (!sameJson(existing.brief, p.brief))
          throw new ArtError(
            "RequestConflict",
            `Request ${p.requestId} already sent a different brief to ${p.agent}. Use a new request ID.`,
            { artId },
          );
        if (p.offline) return this.view(existing);
        const delivered = await this.redeliver(person, existing);
        if (delivered) return this.view(delivered);
      }
      const brief = p.brief;
      const problems: Diagnostic[] = [];
      const at = await Effect.runPromise(project.revision(brief.documentId, brief.revision));
      if (!at)
        throw new ArtError(
          "ArtRejected",
          `${brief.documentId} has no revision ${brief.revision}.`,
          {
            path: ["params", "brief", "revision"],
          },
        );
      const roles = new Set(brief.attachments.map((a) => a.role));
      const need = (role: AttachmentRole) => {
        if (!roles.has(role))
          problems.push(
            diagnostic(
              "schema",
              ["brief", "attachments"],
              `A ${brief.kind} brief attaches a ${role} view.`,
            ),
          );
      };
      if (brief.kind === "trace" || brief.kind === "depth") {
        need("front");
        need("side");
      }
      if (brief.kind === "turnaround") {
        const parts = brief.parts ?? [];
        if (brief.paintAction && parts.length !== (brief.paintAction === "whole" ? 0 : 1))
          problems.push(
            diagnostic(
              "schema",
              ["brief", "parts"],
              "Choose one target for a fitted edit or no target for a whole character.",
            ),
          );
        if (!brief.paintAction && parts.length === 0)
          problems.push(
            diagnostic("schema", ["brief", "parts"], "Name the painted regions to repaint."),
          );
        const atlases = new Set<string>();
        for (const [i, id] of parts.entries()) {
          const part = at.document.parts.find((q) => q.id === id);
          if (!part)
            problems.push(
              diagnostic(
                "missing-reference",
                ["brief", "parts", i],
                `Revision ${brief.revision} has no part ${id}.`,
              ),
            );
          else if (
            !part.paint &&
            (!brief.paintAction || brief.paintAction === "revise" || brief.paintAction === "scalp")
          )
            problems.push(
              diagnostic(
                "schema",
                ["brief", "parts", i],
                `${id} is not painted from a turnaround sheet.`,
              ),
            );
          else if (part.paint) atlases.add(part.paint.atlas);
        }
        const [atlas] = atlases;
        if (atlas !== undefined && atlases.size === 1)
          for (const [i, a] of brief.attachments.entries())
            if (a.role === "source-sheet" && a.digest !== atlas)
              problems.push(
                diagnostic(
                  "missing-reference",
                  ["brief", "attachments", i, "digest"],
                  `Attachment ${i + 1} is not the source sheet of the selected regions: at revision ${brief.revision} they paint from ${atlas}.`,
                ),
              );
        if (atlases.size > 1)
          problems.push(
            diagnostic(
              "schema",
              ["brief", "parts"],
              "Choose regions painted from the same source sheet.",
            ),
          );
        if (brief.attachments.length === 0)
          problems.push(
            diagnostic("schema", ["brief", "attachments"], "Attach at least the whole view."),
          );
      }
      const refusal = this.translators.get(briefRoute(brief))?.check?.(brief, at.document);
      if (refusal) problems.push(diagnostic("schema", ["brief", "parts"], refusal));
      if (brief.kind === "variation")
        for (const [i, id] of (brief.parts ?? []).entries())
          if (!at.document.parts.some((q) => q.id === id))
            problems.push(
              diagnostic(
                "missing-reference",
                ["brief", "parts", i],
                `Revision ${brief.revision} has no part ${id}.`,
              ),
            );
      const files: StoredFile[] = [];
      for (const [i, a] of brief.attachments.entries()) {
        const measured = await this.measure(
          a.digest,
          ["brief", "attachments", i, "digest"],
          artLimits.attachmentBytes,
        );
        if ("code" in measured) problems.push(measured);
        else files.push(measured);
      }
      if (problems.length)
        throw new ArtError("ArtRejected", problems.map((d) => d.message).join(" "), {
          diagnostics: problems,
          path: ["params", ...(problems[0]?.path ?? [])],
        });
      const pairingId = p.offline ? "file:offline" : this.options.pairings.pairingId(recipient);
      if (!pairingId)
        throw new ArtError("AgentNotPaired", `Agent ${p.agent} is not paired with this project.`, {
          agent: p.agent,
        });
      if (!p.offline) this.options.steering.requireConnected(recipient);
      const stored = store.insertRequest({
        artId,
        agent: recipient,
        pairingId,
        requestId: p.requestId,
        messageId: steeringMessageId(
          project.info.projectId,
          p.offline ? "file:offline" : recipient,
          p.requestId,
        ),
        brief,
        files,
        createdAt: this.now(),
        createdBy: person,
      });
      this.options.cut?.("request-stored");
      if (!p.offline) await this.deliver(person, stored);
      return this.view(stored);
    });
  }

  private async deliver(person: Actor, stored: StoredRequest): Promise<void> {
    const { store, steering } = this.options;
    try {
      const message = await steering.send(person, {
        agent: stored.agent,
        requestId: stored.requestId,
        text: this.summary(stored.artId, stored.brief, stored.files),
        documentId: stored.brief.documentId,
      });
      if (message.messageId !== stored.messageId || message.pairingId !== stored.pairingId)
        throw new ArtError("HostFailed", "The steering message does not match the brief.");
    } catch (error) {
      if (store.submissions(stored.artId).length === 0 && store.pending(stored.artId).length === 0)
        store.deleteRequest(stored.artId);
      throw error;
    }
  }

  private async redeliver(
    person: Actor,
    stored: StoredRequest,
  ): Promise<StoredRequest | undefined> {
    const { steering, store, pairings } = this.options;
    try {
      steering.get(stored.messageId);
      return stored;
    } catch (error) {
      if (!(error instanceof SteeringError)) throw error;
    }
    if (stored.closed) return stored;
    const answered =
      store.submissions(stored.artId).length > 0 || store.pending(stored.artId).length > 0;
    if (answered) return stored;
    if (pairings.pairingId(stored.agent) !== stored.pairingId) {
      store.deleteRequest(stored.artId);
      return undefined;
    }
    await this.deliver(person, stored);
    return store.request(stored.artId) ?? stored;
  }

  private summary(artId: string, brief: ArtBrief, files: ReadonlyArray<StoredFile>): string {
    const lines = [
      brief.fromSteer
        ? `Steering references and direction: use ${actions.artBrief.name} for ${artId}.`
        : `Art request ${artId}: ${brief.kind}, an ${artBriefFormat} v1 brief for ${brief.documentId} at revision ${brief.revision}.`,
      "",
      brief.direction,
      ...(brief.nudge
        ? [
            "Nudge before fitting " +
              (brief.nudge.target ?? "the whole character") +
              ": " +
              JSON.stringify(brief.nudge.amounts) +
              ". Sizes and face use percent, moves use centimetres and turns use degrees.",
          ]
        : []),
      ...(brief.variation
        ? [
            brief.variation.strength + " variation, magnitude " + brief.variation.magnitude + "%",
            ...brief.variation.cues,
            ...brief.variation.choices.map((c) => c.label + " = " + c.value),
          ]
        : []),
      "",
      ...brief.attachments.map((a, i) => {
        const f = files[i];
        return `Attachment ${i + 1}, ${a.role}${a.label ? ` (${a.label})` : ""}: ${a.digest}${f ? `, ${f.width} × ${f.height} ${f.mediaType}` : ""}`;
      }),
      ...(brief.paintAction
        ? [
            `Painted edit: ${brief.paintAction}. Return a registered four-view image and a traceMap for its editable regions. For a wearable, draw the isolated garment and specify open or closed coverage. For scalp fitting, supply an isolated clean portrait with five face landmarks.`,
          ]
        : []),
      ...(brief.parts?.length ? [`Parts: ${brief.parts.join(", ")}`] : []),
      ...(brief.height !== undefined ? [`Height: ${brief.height} m`] : []),
      ...(brief.protected?.length ? [`Protected regions: ${brief.protected.join(", ")}`] : []),
      ...(brief.intent === "build"
        ? [
            "Intent: build. Each region of the trace map becomes a new editable part painted from the named part's sheet.",
          ]
        : []),
    ];
    return lines.join("\n").slice(0, 8000);
  }

  instructions(
    message: SteeringMessage,
    transport: SteeringPromptTransport,
  ): ReadonlyArray<string> | undefined {
    const request = this.options.store.byMessage(message.messageId);
    if (!request || request.brief.fromSteer) return undefined;
    const id = request.artId;
    const kind = request.brief.kind;
    const at = briefRoute(request.brief);
    const sheetOptions = request.brief.paintAction
      ? " --trace-map <trace-map.json>" +
        (request.brief.paintAction === "wear" ? " --coverage <open|closed>" : "")
      : "";
    const reply =
      kind === "variation"
        ? `--ops <operations.json>`
        : kind === "trace"
          ? `--trace-map <trace-map.json>`
          : `--image <file.png>${kind === "turnaround" ? " [--height <m>]" + sheetOptions : ""}`;
    const mcpReply =
      kind === "variation"
        ? { operations: "<document operations array>" }
        : kind === "trace"
          ? { traceMap: "<trace map object>" }
          : {
              imageFile: "<image path>",
              ...(request.brief.paintAction ? { traceMap: "<trace map object>" } : {}),
              ...(request.brief.paintAction === "wear" ? { coverage: "<open or closed>" } : {}),
            };
    const commands =
      transport.kind === "cli"
        ? [
            `Read the brief and save its attached views: ${steeringCli(transport, actions.artBrief, `${id} --out <folder>`)}`,
            `Answer here with your own tools: ${steeringCli(transport, actions.artSubmit, `${id} ${reply} --summary "<what you made>"`)}`,
          ]
        : [
            `Read the brief and its attached views: ${steeringMcp(actions.artBrief, { artId: id })}`,
            `Answer here with your own artwork, replacing the placeholders: ${steeringMcp(actions.artSubmit, { artId: id, summary: "<what you made>", ...mcpReply })}`,
          ];
    return [
      ...kindInstructions[at],
      ...(this.translators.get(at)?.guidance ?? []),
      ...commands,
      "The host checks the reply and drafts it as a proposal on the brief's revision; the person reviews, accepts, discards or undoes it. You need no propose or applied step for it.",
      "If you cannot make this kind of artwork in this session, say so here. The person can import a file.",
    ];
  }

  list(
    caller: ArtCaller,
    p: { readonly documentId?: string; readonly all?: boolean },
  ): Promise<{ readonly requests: ReadonlyArray<ArtRequestView> }> {
    const agent = caller.role === "agent" ? this.link(caller) : undefined;
    const stored = this.options.store
      .requests({
        ...(agent ? { agent: agent.agent } : {}),
        ...(p.documentId === undefined ? {} : { documentId: p.documentId }),
      })
      .filter((r) => (agent ? r.pairingId === agent.pairingId : true))
      .filter((r) => p.all === true || r.closed === null);
    return Promise.all(stored.map((r) => this.view(r))).then((requests) => ({ requests }));
  }

  async get(caller: ArtCaller, artId: string): Promise<ArtRequestView> {
    return this.view(this.own(caller, artId));
  }

  async read(
    caller: ArtCaller,
    p: {
      readonly artId: string;
      readonly digest: string;
      readonly offset?: number;
      readonly length?: number;
    },
  ): Promise<ArtReadView> {
    const request = this.own(caller, p.artId);
    const files = [
      ...request.files,
      ...this.options.store.submissions(request.artId).flatMap((s) => s.files),
    ];
    if (!files.some((f) => f.digest === p.digest))
      throw new ArtError("ArtMissing", `${p.artId} has no file ${p.digest}.`, { digest: p.digest });
    const blob = await Effect.runPromise(this.options.project.blob(p.digest));
    const offset = Math.min(p.offset ?? 0, blob.bytes.length);
    const end = Math.min(blob.bytes.length, offset + (p.length ?? artLimits.chunkBytes));
    return {
      digest: blob.digest,
      mediaType: blob.mediaType,
      byteLength: blob.byteLength,
      offset,
      base64: Buffer.from(blob.bytes.subarray(offset, end)).toString("base64"),
      done: end >= blob.bytes.length,
    };
  }

  async cancel(artId: string): Promise<ArtRequestView> {
    return this.serial(async () => {
      const request = this.options.store.request(artId);
      if (!request)
        throw new ArtError("ArtMissing", `There is no art request ${artId}.`, { artId });
      if (request.closed) return this.view(request);
      let detail = "Cancelled by the person before delivery.";
      try {
        const message = this.options.steering.cancel(request.messageId);
        if (message.delivery.state === "accepted")
          detail = "Cancelled by the person; the conversation already holds the brief.";
      } catch (error) {
        if (!(error instanceof SteeringError)) throw error;
        detail =
          "Cancelled by the person after the agent read the brief; later replies are refused.";
      }
      this.options.store.closeRequest(artId, { at: this.now(), detail });
      return this.view(this.options.store.request(artId) ?? request);
    });
  }

  async submit(
    caller: ArtCaller,
    p: { readonly artId: string; readonly submissionId: string; readonly reply: ArtReply },
  ): Promise<ArtSubmitResult> {
    return this.serial(async () => {
      const { store, project } = this.options;
      const request = this.own(caller, p.artId);
      await this.settle(store.pending(request.artId));
      const digest = replyDigest(p.reply);
      const seen = store.submission(request.artId, p.submissionId);
      if (seen) {
        if (seen.replyDigest !== digest)
          throw new ArtError(
            "RequestConflict",
            `Submission ${p.submissionId} already carried a different reply. Use a new submission ID.`,
            { artId: request.artId, submissionId: p.submissionId },
          );
        const via = caller.role === "agent" ? "agent" : "person-import";
        if (
          seen.proposal &&
          seen.via === via &&
          sameActor(seen.by, caller.actor) &&
          (await this.lost(request, seen.proposal)) &&
          !(await this.recovered(request, seen))
        ) {
          const problems = await this.redraft(caller, request, seen, seen.proposal);
          if (problems.length)
            throw new ArtError(
              "ArtRejected",
              `Proposal ${seen.proposal.id} is missing from this project's journal and cannot be drafted again: ${problems.map((d) => d.message).join(" ")}`,
              { artId: request.artId, diagnostics: problems },
            );
        }
        if (seen.proposal && seen.via === "agent" && caller.role === "agent")
          await this.linkSteering(this.link(caller), request, seen.proposal.requestId);
        return this.result("replayed", seen, request);
      }
      if (request.closed)
        throw new ArtError("ArtClosed", `${request.artId} was closed: ${request.closed.detail}`, {
          artId: request.artId,
        });
      const via = caller.role === "agent" ? "agent" : "person-import";
      const link = caller.role === "agent" ? this.link(caller) : undefined;
      const brief = request.brief;
      const head = (await Effect.runPromise(project.current(brief.documentId))).revision;
      const source = {
        baseRevision: brief.revision,
        headAtSubmit: head,
        stale: head > brief.revision,
      };
      const base = {
        artId: request.artId,
        submissionId: p.submissionId,
        at: this.now(),
        by: caller.actor,
        via,
        pairingId: link?.pairingId ?? null,
        reply: p.reply,
        replyDigest: digest,
        source,
      } as const;
      const reject = (
        diagnostics: ReadonlyArray<Diagnostic>,
        files: ReadonlyArray<StoredFile> = [],
      ) =>
        this.result(
          "new",
          store.insertSubmission({
            ...base,
            files,
            state: "rejected",
            diagnostics,
            duplicateOf: null,
            translator: null,
            proposal: null,
          }),
          request,
        );
      if (p.reply.kind !== brief.kind)
        return reject([
          diagnostic(
            "schema",
            ["reply", "kind"],
            `The brief asks for a ${brief.kind} reply, not ${p.reply.kind}.`,
          ),
        ]);
      if (
        source.stale &&
        (brief.paintAction || brief.refinement || request.pairingId === "file:offline")
      )
        return reject([
          diagnostic(
            "stale-revision",
            ["brief", "revision"],
            "The character changed. Prepare a brief at the current revision.",
          ),
        ]);
      let earlier: StoredSubmission | undefined;
      for (const s of store.submissions(request.artId)) {
        if (s.replyDigest !== digest || s.state === "rejected") continue;
        if (s.proposal && (await this.lost(request, s.proposal))) continue;
        earlier = s;
        break;
      }
      if (earlier)
        return this.result(
          "new",
          store.insertSubmission({
            ...base,
            files: earlier.files,
            state: earlier.state,
            diagnostics: [],
            duplicateOf: earlier.submissionId,
            translator: earlier.translator,
            proposal: earlier.proposal,
          }),
          request,
        );
      const files: StoredFile[] = [];
      if (p.reply.kind === "turnaround" || p.reply.kind === "depth") {
        const measured = await this.measure(
          p.reply.image,
          ["reply", "image"],
          artLimits.replyBytes,
        );
        if ("code" in measured) return reject([measured]);
        files.push(measured);
        const shape = this.shape(request, p.reply.kind, measured);
        if (shape) return reject([shape], files);
      }
      const translator = this.translators.get(briefRoute(brief));
      if (!translator)
        return this.result(
          "new",
          store.insertSubmission({
            ...base,
            files,
            state: "recorded",
            diagnostics: [],
            duplicateOf: null,
            translator: null,
            proposal: null,
          }),
          request,
        );
      const legacy = await this.legacyProposal(caller, request, p.submissionId);
      if (legacy) {
        const submission = store.insertSubmission({
          ...base,
          files,
          state: "proposed",
          diagnostics: [],
          duplicateOf: null,
          translator: translator.id,
          proposal: legacy,
        });
        if (link) await this.linkSteering(link, request, legacy.requestId);
        return this.result("new", submission, request);
      }
      const prepared = await this.prepare(caller, request, translator, p.reply, files);
      if (!prepared.ok) return reject(prepared.diagnostics, files);
      const credited = prepared.ops;
      const requestId = artCommandId(request.artId, via, caller.actor.id, digest);
      const prior = await Effect.runPromise(project.receipt(brief.documentId, requestId));
      const proposalId =
        brief.refinement?.proposal ?? prior?.proposal?.id ?? (await this.nextProposal(request));
      const pending = store.insertPending({
        ...base,
        files,
        translator: translator.id,
        proposal: {
          id: proposalId,
          version: (brief.refinement?.version ?? 0) + 1,
          requestId,
          baseRevision: brief.revision,
        },
      });
      this.options.cut?.("submission-pending");
      let outcome: ApplyResult;
      try {
        outcome = await this.options.apply(
          caller,
          proposalCommand(request, p.reply, proposalId, requestId, credited, prepared.notes),
        );
      } catch (error) {
        await this.settle([pending]);
        throw error;
      }
      this.options.cut?.("proposal-committed");
      if (outcome.kind === "rejected") {
        store.dropPending(request.artId, p.submissionId);
        return reject(outcome.diagnostics, files);
      }
      const submission = store.finishPending(request.artId, p.submissionId);
      this.options.cut?.("submission-recorded");
      if (link) await this.linkSteering(link, request, requestId);
      return this.result("new", submission, request);
    });
  }

  private async settle(pending: ReadonlyArray<StoredPending>): Promise<number> {
    const { store, project } = this.options;
    let settled = 0;
    for (const p of pending) {
      const request = store.request(p.artId);
      if (!request) continue;
      const receipt = await Effect.runPromise(
        project.receipt(request.brief.documentId, p.proposal.requestId),
      );
      if (!receipt) {
        store.dropPending(p.artId, p.submissionId);
        continue;
      }
      store.finishPending(p.artId, p.submissionId);
      settled++;
      if (p.via === "agent" && p.pairingId === request.pairingId)
        await this.linkSteering(
          { agent: request.agent, pairingId: request.pairingId },
          request,
          p.proposal.requestId,
        );
    }
    return settled;
  }

  async recover(): Promise<{ readonly settled: number; readonly linked: number }> {
    return this.serial(async () => {
      const { store, steering, pairings } = this.options;
      const settled = await this.settle(store.pending());
      let linked = 0;
      for (const request of store.requests({})) {
        if (request.closed || pairings.pairingId(request.agent) !== request.pairingId) continue;
        const latest = store
          .submissions(request.artId)
          .filter((s) => s.proposal !== null && s.via === "agent" && s.duplicateOf === null)
          .at(-1);
        if (!latest?.proposal) continue;
        let message: SteeringMessage;
        try {
          message = steering.get(request.messageId);
        } catch {
          continue;
        }
        if (message.closed || message.applied || message.report) continue;
        await this.linkSteering(
          { agent: request.agent, pairingId: request.pairingId },
          request,
          latest.proposal.requestId,
        );
        linked++;
      }
      return { settled, linked };
    });
  }

  private async nextProposal(request: StoredRequest): Promise<string> {
    const { store, project } = this.options;
    const prefix = `prop-${request.artId}-`;
    const journal = await Effect.runPromise(project.inspect(request.brief.documentId));
    const used = [
      ...store.submissions(request.artId).flatMap((s) => (s.proposal ? [s.proposal.id] : [])),
      ...store.pending(request.artId).map((s) => s.proposal.id),
      ...journal.proposals.map((q) => q.id),
    ];
    let n = 0;
    for (const id of used)
      if (id.startsWith(prefix)) n = Math.max(n, Number(id.slice(prefix.length)) || 0);
    return prefix + String(n + 1);
  }

  private async prepare(
    caller: ArtCaller,
    request: StoredRequest,
    translator: ArtTranslator,
    reply: ArtReply,
    files: ReadonlyArray<StoredFile>,
  ): Promise<
    | {
        readonly ok: true;
        readonly ops: ReadonlyArray<Json>;
        readonly notes: ReadonlyArray<string>;
      }
    | { readonly ok: false; readonly diagnostics: ReadonlyArray<Diagnostic> }
  > {
    const brief = request.brief;
    const at = await Effect.runPromise(
      this.options.project.revision(brief.documentId, brief.revision),
    );
    if (!at)
      return {
        ok: false,
        diagnostics: [
          diagnostic("unknown-revision", ["brief", "revision"], "The brief's revision is gone."),
        ],
      };
    const prior =
      brief.refinement &&
      (await Effect.runPromise(
        this.options.project.draft(brief.documentId, brief.refinement.proposal),
      ));
    if (
      prior &&
      (!prior.ok ||
        prior.proposal.status !== "draft" ||
        prior.proposal.version !== brief.refinement?.version ||
        prior.proposal.baseRevision !== brief.revision ||
        prior.stale)
    )
      return {
        ok: false,
        diagnostics: [
          diagnostic(
            "proposal-version",
            ["brief", "refinement"],
            "The character or proposal changed. Request a fresh refinement.",
          ),
        ],
      };
    const document = prior?.ok ? prior.preview : at.document;
    let ops: ReadonlyArray<Json>;
    let notes: ReadonlyArray<string> = [];
    const read = async (digest: string): Promise<Uint8Array> =>
      (await Effect.runPromise(this.options.project.blob(digest))).bytes;
    try {
      let made = await translator.translate({ brief, document, reply, files, read });
      if (
        brief.paintAction &&
        reply.kind === "turnaround" &&
        isTranslation(made) &&
        made.fit?.needsRepair
      ) {
        const prior = this.options.store
          .submissions(request.artId)
          .find(
            (s) =>
              s.reply.kind === "turnaround" &&
              s.reply.image === reply.image &&
              s.diagnostics.some((d) => d.path.join(".") === "reply.traceMap.repair"),
          );
        if (!prior)
          return {
            ok: false,
            diagnostics: [
              diagnostic(
                "schema",
                ["reply", "traceMap", "repair"],
                "Refit the missed outlines and submit a corrected trace map with the same artwork and a fresh submission ID. " +
                  (made.notes ?? []).join(" "),
              ),
            ],
          };
        if (
          prior.reply.kind === "turnaround" &&
          prior.reply.traceMap &&
          !sameJson(prior.reply.traceMap, reply.traceMap ?? null)
        ) {
          const earlier = await translator.translate({
            brief,
            document,
            reply: prior.reply,
            files,
            read,
          });
          if (isTranslation(earlier) && earlier.fit && earlier.fit.score > made.fit.score)
            made = {
              ...earlier,
              notes: [
                ...(earlier.notes ?? []),
                "Used the better fitting map from the first attempt.",
              ],
            };
        }
      }
      if (isTranslation(made)) {
        ops = made.operations;
        notes = made.notes ?? [];
      } else ops = made;
    } catch (error) {
      if (error instanceof ArtError) throw error;
      return {
        ok: false,
        diagnostics: [
          diagnostic(
            "schema",
            ["reply"],
            `${translator.id}: ${error instanceof Error ? error.message : String(error)}`,
          ),
        ],
      };
    }
    if (ops.length === 0 && !brief.refinement)
      return {
        ok: false,
        diagnostics: [diagnostic("no-change", ["reply"], "The reply changes nothing.")],
      };
    const credited = creditOperations(document, ops, {
      via: caller.role === "agent" ? "agent" : "person-import",
      submittedBy: caller.actor,
      artId: request.artId,
      kind: brief.kind,
      reply,
      shipped: (digest) => this.options.shipped?.(digest) ?? false,
    });
    if (!Array.isArray(credited)) return { ok: false, diagnostics: [credited] };
    return { ok: true, ops: credited, notes };
  }

  private async lost(
    request: StoredRequest,
    proposal: { readonly id: string; readonly requestId: string },
  ): Promise<boolean> {
    const { project } = this.options;
    const documentId = request.brief.documentId;
    const journal = await Effect.runPromise(project.inspect(documentId));
    if (journal.proposals.some((q) => q.id === proposal.id)) return false;
    return (await Effect.runPromise(project.receipt(documentId, proposal.requestId))) === undefined;
  }

  private async recovered(request: StoredRequest, seen: StoredSubmission): Promise<boolean> {
    for (const s of this.options.store.submissions(request.artId))
      if (
        s.submissionId !== seen.submissionId &&
        s.replyDigest === seen.replyDigest &&
        s.proposal &&
        !(await this.lost(request, s.proposal))
      )
        return true;
    return false;
  }

  private async redraft(
    caller: ArtCaller,
    request: StoredRequest,
    seen: StoredSubmission,
    proposal: { readonly id: string; readonly requestId: string },
  ): Promise<ReadonlyArray<Diagnostic>> {
    const translator = this.translators.get(briefRoute(request.brief));
    if (!translator)
      return [
        diagnostic(
          "schema",
          ["reply"],
          `This host has no translator for ${request.brief.kind}${request.brief.intent === "build" ? " build" : ""} replies.`,
        ),
      ];
    const prepared = await this.prepare(caller, request, translator, seen.reply, seen.files);
    if (!prepared.ok) return prepared.diagnostics;
    const outcome = await this.options.apply(
      caller,
      proposalCommand(
        request,
        seen.reply,
        proposal.id,
        proposal.requestId,
        prepared.ops,
        prepared.notes,
      ),
    );
    return outcome.kind === "rejected" ? outcome.diagnostics : [];
  }

  private async legacyProposal(
    caller: ArtCaller,
    request: StoredRequest,
    submissionId: string,
  ): Promise<
    | {
        readonly id: string;
        readonly version: number;
        readonly requestId: string;
        readonly baseRevision: number;
      }
    | undefined
  > {
    const { project, store } = this.options;
    const documentId = request.brief.documentId;
    const requestId = legacyArtCommandId(request.artId, submissionId);
    const receipt = await Effect.runPromise(project.receipt(documentId, requestId));
    const id = receipt?.proposal?.id;
    if (receipt?.command !== "proposal.create" || !id?.startsWith(`prop-${request.artId}-`))
      return undefined;
    const claimed = [...store.submissions(request.artId), ...store.pending(request.artId)].some(
      (s) => s.proposal?.id === id,
    );
    if (claimed) return undefined;
    const proposal = (await Effect.runPromise(project.inspect(documentId))).proposals.find(
      (q) => q.id === id,
    );
    if (
      !proposal ||
      !sameActor(proposal.author, caller.actor) ||
      proposal.baseRevision !== request.brief.revision
    )
      return undefined;
    return { id, version: 1, requestId, baseRevision: proposal.baseRevision };
  }

  private shape(
    request: StoredRequest,
    kind: "turnaround" | "depth",
    file: StoredFile,
  ): Diagnostic | undefined {
    const ratio = file.width / file.height;
    if (kind === "turnaround") {
      if (Math.min(file.width, file.height) < artLimits.sheetMinEdge)
        return diagnostic(
          "limit",
          ["reply", "image"],
          `A turnaround sheet needs at least ${artLimits.sheetMinEdge} pixels per edge, not ${file.width} × ${file.height}.`,
        );
      if (Math.abs(ratio - 1) > artLimits.sheetAspectTolerance)
        return diagnostic(
          "schema",
          ["reply", "image"],
          `A turnaround sheet is square 2x2, not ${file.width} × ${file.height}.`,
        );
      return undefined;
    }
    const index = request.brief.attachments.findIndex((a) => a.role === "front");
    const front = request.files[index];
    if (front && Math.abs(ratio - front.width / front.height) > artLimits.sheetAspectTolerance)
      return diagnostic(
        "schema",
        ["reply", "image"],
        `The depth image is ${file.width} × ${file.height}; frame it like the ${front.width} × ${front.height} front view.`,
      );
    return undefined;
  }

  private async linkSteering(
    link: Pairing,
    request: StoredRequest,
    requestId: string,
  ): Promise<void> {
    const { steering } = this.options;
    try {
      const message = steering.get(request.messageId);
      if (!message.acknowledged) steering.ack(link, request.messageId);
      await steering.applied(link, {
        messageId: request.messageId,
        documentId: request.brief.documentId,
        requestId,
      });
    } catch (error) {
      if (!(error instanceof SteeringError)) throw error;
    }
  }

  private link(caller: ArtCaller): AgentLink {
    const link = caller.link;
    if (!link)
      throw new ArtError("Forbidden", "This art method is for a paired agent's connection.");
    if (this.options.pairings.pairingId(link.agent) !== link.pairingId)
      throw new ArtError(
        "CredentialRejected",
        `This connection's pairing for ${link.agent} was revoked or replaced. Use the agent's current credential.`,
      );
    return link;
  }

  private own(caller: ArtCaller, artId: string): StoredRequest {
    const request = this.options.store.request(artId);
    if (caller.role === "agent") {
      const link = this.link(caller);
      if (!request || request.agent !== link.agent)
        throw new ArtError("ArtMissing", `You have no art request ${artId}.`, { artId });
      if (request.pairingId !== link.pairingId)
        throw new ArtError(
          "Forbidden",
          `${artId} was sent to an earlier pairing of ${link.agent}.`,
          { artId },
        );
      return request;
    }
    if (!request) throw new ArtError("ArtMissing", `There is no art request ${artId}.`, { artId });
    return request;
  }

  private async result(
    outcome: "new" | "replayed",
    stored: StoredSubmission,
    request: StoredRequest,
  ): Promise<ArtSubmitResult> {
    const view = await this.view(this.options.store.request(request.artId) ?? request);
    const submission = view.submissions.find((s) => s.submissionId === stored.submissionId);
    if (!submission) throw new ArtError("HostFailed", "The submission was not stored.");
    return { outcome, submission, request: view };
  }

  private async view(request: StoredRequest): Promise<ArtRequestView> {
    const { project, steering, store } = this.options;
    const current = await Effect.runPromise(project.current(request.brief.documentId));
    const proposals = (await Effect.runPromise(project.inspect(request.brief.documentId)))
      .proposals;
    let delivery: ArtRequestView["steering"] = null;
    try {
      const message = steering.get(request.messageId);
      const proposalId = message.report?.proposal?.id;
      delivery = { status: message.status, ...(proposalId ? { proposalId } : {}) };
    } catch {
      delivery = null;
    }
    const submissions: ArtSubmissionView[] = store.submissions(request.artId).map((s) => {
      const live = s.proposal ? proposals.find((q) => q.id === s.proposal?.id) : undefined;
      return {
        submissionId: s.submissionId,
        seq: s.seq,
        at: s.at,
        by: s.by,
        via: s.via,
        pairingId: s.pairingId,
        reply: s.reply,
        replyDigest: s.replyDigest,
        files: s.files,
        state: s.state,
        diagnostics: s.diagnostics,
        duplicateOf: s.duplicateOf,
        translator: s.translator,
        proposal: s.proposal
          ? {
              ...s.proposal,
              version: live?.version ?? s.proposal.version,
              status: live?.status ?? "missing",
              acceptedRevision: live?.acceptedRevision ?? null,
            }
          : null,
        source: s.source,
      };
    });
    return {
      artId: request.artId,
      seq: request.seq,
      agent: request.agent,
      pairingId: request.pairingId,
      requestId: request.requestId,
      messageId: request.messageId,
      steering: delivery,
      brief: request.brief,
      attachments: request.brief.attachments.map((a, i) => {
        const f = request.files[i];
        return {
          role: a.role,
          label: a.label ?? null,
          digest: a.digest,
          mediaType: f?.mediaType ?? "",
          byteLength: f?.byteLength ?? 0,
          width: f?.width ?? 0,
          height: f?.height ?? 0,
        };
      }),
      createdAt: request.createdAt,
      createdBy: request.createdBy,
      state: request.closed
        ? "cancelled"
        : submissions.some((s) => s.state !== "rejected")
          ? "answered"
          : "open",
      closed: request.closed,
      head: current.revision,
      stale: current.revision > request.brief.revision,
      apply: this.apply(briefRoute(request.brief)),
      submissions,
    };
  }

  private serial<T>(step: () => Promise<T>): Promise<T> {
    const run = this.queue.then(step, step);
    this.queue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }
}
