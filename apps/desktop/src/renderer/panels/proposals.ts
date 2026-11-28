import { buildView, visibleIn } from "@irudd/character";
import { readDocument, type Actor, type CharacterDocument, type Registry } from "@irudd/document";
import type { GameInspection } from "@irudd/character/proposal-export";
import type { ArtRefinement } from "@irudd/workshop/wire";
import { readImageChunks, stagePicture, toBase64, type BriefDraft } from "../art-files.js";
import { saveAlternate } from "./alternate-shelf.js";
import { proposalReviews } from "./export-review.js";
import { protectedChanges } from "../protected-shape.js";
import { describe, failure } from "./context.js";
import type { PanelContext } from "./context.js";

export function createProposalReview(
  ctx: Pick<
    PanelContext,
    | "host"
    | "commit"
    | "showBanner"
    | "doc"
    | "documentId"
    | "project"
    | "view"
    | "humanBody"
    | "part"
    | "say"
  >,
  actions: {
    readonly guide: () => Required<Pick<ArtRefinement, "spatialGuide" | "surfaceMarks">>;
    readonly reference: (rear: boolean) => Promise<{ bytes: Uint8Array; height: number }>;
    readonly thumbnail: () => string;
    readonly createCopy: (doc: CharacterDocument, label: string) => Promise<string | undefined>;
    readonly protectedParts: (id: string) => readonly string[];
    readonly inspect: (
      doc: CharacterDocument,
      revision: number,
      previous?: GameInspection,
    ) => Promise<GameInspection>;
    readonly enrich: (brief: BriefDraft) => BriefDraft;
    readonly selectedAgent: () => string;
    readonly originalBrief: (id: string) => BriefDraft | undefined;
    readonly registry: () => Registry;
    readonly displayDocument: (doc: CharacterDocument) => Promise<boolean>;
    readonly showHead: () => Promise<void>;
    readonly onPreview?: (owner: Actor | null) => void;
  },
) {
  const { host, commit, showBanner } = ctx;
  let preview = false;
  let saving = false;
  const reviews = proposalReviews(ctx, actions.inspect);

  async function read(id: string, version?: number) {
    const { documentId, project } = ctx;
    if (!documentId) throw new Error("Open a character first.");
    const result = await host.call("draft", {
      documentId,
      proposalId: id,
      ...(version === undefined ? {} : { version }),
    });
    if (ctx.documentId !== documentId || ctx.project !== project)
      throw new Error("The character changed while loading the proposal.");
    if (!result.ok) throw new Error(describe(result.diagnostics));
    const document = readDocument(result.preview, { registry: actions.registry() });
    if (!document.ok) throw new Error(describe(document.diagnostics));
    return { ...result, preview: document.value };
  }

  function protectedParts(proposal: NonNullable<PanelContext["view"]>["proposals"][number]) {
    return protectedChanges(
      ctx.doc,
      ctx.humanBody,
      proposal.changes,
      actions.protectedParts(proposal.id),
    ).map((id) => `${ctx.part(id)?.label ?? id} (${id})`);
  }

  async function withPreview<T>(
    document: CharacterDocument,
    work: () => Promise<T>,
    owner: Actor = { kind: "human", id: "person" },
  ): Promise<T> {
    if (preview) throw new Error("Wait for the current preview to finish.");
    preview = true;
    actions.onPreview?.(owner);
    try {
      if (!(await actions.displayDocument(document)))
        throw new Error("The character changed during preview.");
      return await work();
    } finally {
      if (preview) {
        preview = false;
        try {
          await actions.showHead();
        } finally {
          if (!preview) actions.onPreview?.(null);
        }
      }
    }
  }

  async function save(
    document: CharacterDocument,
    label: string,
    name?: string,
    thumbnail?: string,
  ) {
    const project = ctx.project?.directory;
    if (!project || saving) return;
    saving = true;
    try {
      const title = (name?.trim() || label).slice(0, 120);
      const picture = thumbnail ?? actions.thumbnail();
      const id = await actions.createCopy(document, title);
      if (!id) return false;
      await saveAlternate({
        id,
        project,
        title,
        thumbnail: picture,
        savedAt: Date.now(),
        document,
      });
      return true;
    } finally {
      saving = false;
    }
  }

  async function keepDraft(id: string, version: number, event: Event) {
    if (!event.isTrusted) return;
    const draft = await read(id, version);
    const thumbnail = await withPreview(draft.preview, async () => actions.thumbnail());
    if (await save(draft.preview, draft.proposal.summary + " alternate", undefined, thumbnail))
      await commit(
        { type: "proposal.discard", proposal: id, version },
        "Keep as alternate",
        undefined,
        event,
      );
  }

  async function accept(id: string, version: number, event: Event) {
    if (!event.isTrusted) return;
    const pending = ctx.view?.proposals.find(({ id: proposalId }) => proposalId === id);
    if (
      pending &&
      protectedParts(pending).length &&
      !window.confirm("This draft changes protected parts. Accept it anyway?")
    )
      return;
    await commit(
      { type: "proposal.accept", proposal: id, version },
      "Accept proposal",
      undefined,
      event,
    );
  }

  async function refine(
    id: string,
    version: number,
    notes: string,
    includeExport: boolean,
    offline: boolean,
  ) {
    const documentId = ctx.documentId;
    const p = ctx.view?.proposals.find((p) => p.id === id && p.status === "draft");
    if (!documentId || !p || p.version !== version) throw new Error("Select the latest proposal.");
    const recipient = p.author.kind === "agent" ? p.author.id : actions.selectedAgent();
    if (!offline && !recipient)
      throw new Error("Choose a paired agent in Artwork or export the refinement.");
    const draft = await read(id);
    if (draft.proposal.version !== version || draft.stale)
      throw new Error("The character or proposal changed. Use the latest draft.");
    const brief = await withPreview(draft.preview, async () => {
      const guide = actions.guide();
      const original = actions.originalBrief(id);
      const images = includeExport
        ? await reviews.attachments(id, version)
        : { attachments: [], detail: undefined };
      const views = images.attachments.length
        ? images.attachments
        : await Promise.all(
            [false, true].map(async (rear) => {
              const view = await actions.reference(rear);
              return {
                role: rear ? ("back" as const) : ("whole" as const),
                label: rear ? "Rear quarter" : "Whole proposed character",
                digest: (await stagePicture(host, view.bytes)).digest,
              };
            }),
          );
      const enriched = actions.enrich({
        format: "irudd.art-brief",
        version: 1,
        kind: "variation",
        fromSteer: true,
        documentId,
        revision: p.baseRevision,
        direction: notes,
        attachments: [
          ...views,
          ...(original?.attachments.filter((a) => a.role === "reference") ?? []),
        ],
        protected: actions
          .protectedParts(id)
          .filter((key) => draft.preview.parts.some((part) => part.id === key)),
        refinement: {
          proposal: id,
          version,
          summary: p.summary,
          earlierDirection: original?.direction ?? "",
          ...guide,
          ...(images.detail ? { exportReview: images.detail } : {}),
        },
      });
      return {
        ...enriched,
        protected: (enriched.protected ?? []).filter((key) =>
          draft.preview.parts.some((part) => part.id === key),
        ),
      };
    });
    if (
      ctx.documentId !== documentId ||
      ctx.view?.proposals.find((p) => p.id === id)?.version !== version
    )
      throw new Error("The proposal changed while preparing the refinement.");
    if (offline) {
      const files = await Promise.all(
        brief.attachments.map(async (a) => {
          const f = await readImageChunks(a.digest, (offset) =>
            host.call("project.image", { digest: a.digest, offset }),
          );
          return { ...a, mediaType: f.mediaType, base64: toBase64(f.bytes) };
        }),
      );
      const link = document.createElement("a");
      const url = URL.createObjectURL(
        new Blob([JSON.stringify({ brief, preview: draft.preview, files })], {
          type: "application/json",
        }),
      );
      link.href = url;
      link.download = id + "-v" + version + "-refinement.json";
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      ctx.say("Exported refinement for " + id);
    } else {
      await host.call("art.request", {
        agent: recipient,
        requestId: "refine-" + crypto.randomUUID(),
        brief,
      });
      ctx.say("Requested refinement from " + recipient);
    }
  }

  async function importRefinement(id: string, version: number, file: File, event: Event) {
    if (!event.isTrusted || !ctx.documentId || !ctx.view) return;
    const {
      documentId,
      view: { revision },
    } = ctx;
    const raw: unknown = JSON.parse(await file.text());
    if (
      !raw ||
      typeof raw !== "object" ||
      !("proposal" in raw) ||
      raw.proposal !== id ||
      !("version" in raw) ||
      raw.version !== version ||
      !("documentId" in raw) ||
      raw.documentId !== documentId ||
      !("revision" in raw) ||
      raw.revision !== revision ||
      !("operations" in raw) ||
      !Array.isArray(raw.operations) ||
      !("summary" in raw) ||
      typeof raw.summary !== "string"
    )
      throw new Error(
        "Return the exported documentId, revision, proposal and version with a summary and operations.",
      );
    return commit(
      {
        type: "proposal.refine",
        proposal: id,
        version,
        summary: raw.summary,
        content: { kind: "draft-ops", ops: raw.operations },
      },
      "Import refinement",
      { documentId, revision },
      event,
    );
  }

  async function inspect(id: string, version: number) {
    const draft = await read(id, version);
    const prior = version > 1 ? await read(id, version - 1) : undefined;
    return reviews.open(
      id,
      version,
      draft.preview,
      draft.proposal.baseRevision,
      prior?.preview ?? ctx.doc,
    );
  }

  async function previewDetails(id: string, version: number) {
    const draft = await read(id, version);
    const candidate = buildView(draft.preview);
    const existing = new Set<string>(ctx.doc?.parts.map((part) => part.id));
    return {
      proposal: draft.proposal,
      hidden: candidate.parts
        .filter((part) => !existing.has(part.id) && !visibleIn(candidate, part))
        .map(({ label }) => label),
      protected: protectedParts(draft.proposal),
      stale: draft.stale
        ? draft.rebased.ok
          ? `The document has moved on. ${draft.rebased.changes.length} changes still apply to the current revision.`
          : `This draft conflicts with the current revision: ${describe(draft.rebased.diagnostics)}`
        : undefined,
    };
  }

  return {
    read,
    accept,
    keepDraft,
    refine,
    importRefinement,
    inspect,
    previewDetails,
    protectedParts,
    withPreview,
    saveCurrent: (name: string) => ctx.doc && save(ctx.doc, ctx.doc.label + " variation", name),
    discard: (id: string, version: number, event: Event) =>
      commit(
        { type: "proposal.discard", proposal: id, version },
        "Discard proposal",
        undefined,
        event,
      ),
    get active() {
      return preview;
    },
    reset() {
      reviews.reset();
      preview = false;
      actions.onPreview?.(null);
    },
    endPreview() {
      preview = false;
      void actions.showHead().finally(() => {
        if (!preview) actions.onPreview?.(null);
      });
    },
    showError(this: void, error: unknown) {
      showBanner("error", failure(error));
    },
  };
}
