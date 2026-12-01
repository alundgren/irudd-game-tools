import { Schema } from "effect";
import { headAccess, markWritable, type Access } from "./access.js";
import { diagnostic, type Diagnostic } from "./diagnostics.js";
import { isJson, isJsonObject, type Json } from "./json.js";
import { digestJson } from "./sha256.js";
import { affectedPartIds } from "./affected-parts.js";
import { applyChanges, diff, invert, pathsOverlap } from "./changes.js";
import {
  documentDigest,
  documentJson,
  readDocument,
  digestBrand,
  type ReadOptions,
} from "./document.js";
import { derivePartId, generateParts } from "./generation.js";
import { applyOperations, requireDeclaredFeatures, type OperationContext } from "./ops.js";
import type { Environment } from "./registry.js";
import {
  documentFormat,
  documentVersion,
  type CharacterDocument,
  type Digest,
  type DocumentId,
} from "./schema.js";
import { CommandEnvelope, type CommandEnvelope as Envelope } from "./commands.js";
import {
  FrozenMap,
  FrozenSet,
  detach,
  makeState,
  own,
  sealEntry,
  undoStatus,
  type DocumentState,
  type JournalEffect,
  type JournalEntry,
  type Receipt,
  type RevisionKind,
  type RevisionRecord,
} from "./state.js";

export type Outcome =
  | {
      readonly kind: "committed";
      readonly receipt: Receipt;
      readonly entry: JournalEntry;
    }
  | { readonly kind: "replayed"; readonly receipt: Receipt }
  | { readonly kind: "rejected"; readonly diagnostics: ReadonlyArray<Diagnostic> };

export interface Step {
  readonly state: DocumentState;
  readonly outcome: Outcome;
}

export function emptyState(documentId: DocumentId): DocumentState {
  return makeState({
    documentId,
    head: 0,
    document: undefined,
    history: Object.freeze([]),
    receipts: new FrozenMap(),
    retired: new FrozenSet(),
    undone: new FrozenSet(),
    undos: new FrozenMap(),
    journal: Object.freeze([]),
  });
}

const decodeEnvelope = Schema.decodeUnknownResult(CommandEnvelope, {
  onExcessProperty: "error",
  errors: "all",
});

function accessDiagnostics(access: Exclude<Access, { readonly mode: "writable" }>): Diagnostic[] {
  if (access.mode === "upgrade-required") return [...access.diagnostics];
  return [
    diagnostic(
      "read-only",
      ["documentId"],
      "This build cannot edit the document. It stays readable, and earlier requests still replay.",
    ),
    ...access.diagnostics,
  ];
}

function reject(state: DocumentState, diagnostics: ReadonlyArray<Diagnostic>): Step {
  return { state, outcome: { kind: "rejected", diagnostics } };
}
function rejectOne(state: DocumentState, ...args: Parameters<typeof diagnostic>): Step {
  return reject(state, [diagnostic(...args)]);
}

export function lastTouch(
  state: DocumentState,
  path: ReadonlyArray<string>,
  since = 0,
): RevisionRecord | undefined {
  for (let i = state.history.length - 1; i >= 0; i--) {
    const r = state.history[i];
    if (!r || r.revision <= since) break;
    if (r.changes.some((c) => pathsOverlap(c.path, path))) return r;
  }
  return undefined;
}

function attributeConflicts(
  state: DocumentState,
  diagnostics: ReadonlyArray<Diagnostic>,
  since = 0,
): Diagnostic[] {
  return diagnostics.map((d) => {
    if (d.code !== "conflict") return d;
    const path = d.path.map(String);
    const touch = lastTouch(state, path, since);
    if (!touch) return d;
    const base = isJsonObject(d.detail) ? d.detail : {};
    return {
      ...d,
      detail: {
        ...base,
        editedIn: {
          revision: touch.revision,
          actor: { kind: touch.author.kind, id: touch.author.id },
        },
      },
    };
  });
}

function retire(
  previous: CharacterDocument | undefined,
  next: CharacterDocument,
  retired: ReadonlySet<string>,
): FrozenSet<string> {
  const out = new Set(retired);
  const present = new Set<string>(next.parts.map((p) => p.id));
  for (const p of previous?.parts ?? []) if (!present.has(p.id)) out.add(p.id);
  for (const id of present) out.delete(id);
  return new FrozenSet(out);
}

function withUndo(
  undos: ReadonlyMap<number, ReadonlyArray<number>>,
  target: number,
  undo: number,
): FrozenMap<number, ReadonlyArray<number>> {
  const next = new Map(undos);
  next.set(target, Object.freeze([...(undos.get(target) ?? []), undo]));
  return new FrozenMap(next);
}

interface Accepted {
  readonly document: CharacterDocument;
  readonly kind: RevisionKind;
  readonly undoes?: number;
  readonly restores?: number;
  readonly summary?: string;
}

function commit(
  state: DocumentState,
  envelope: Envelope,
  payload: Digest,
  raw: Json,
  env: Environment,
  accepted: Accepted,
): Step {
  const previous = state.document;
  const document = own(accepted.document);
  markWritable(document, env.registry);
  const head = state.head + 1;
  const actor = envelope.actor;
  const digest = documentDigest(document);
  const extra = {
    ...(accepted.undoes === undefined ? {} : { undoes: accepted.undoes }),
    ...(accepted.restores === undefined ? {} : { restores: accepted.restores }),
    ...(accepted.summary === undefined ? {} : { summary: accepted.summary }),
  };
  const record: RevisionRecord = own({
    revision: head,
    kind: accepted.kind,
    actor,
    author: actor,
    requestId: envelope.requestId,
    changes: previous ? diff(previous, document) : [],
    document,
    digest,
    ...extra,
  });
  const effect: JournalEffect = {
    revision: {
      kind: accepted.kind,
      author: actor,
      changes: record.changes,
      ...(accepted.kind === "create" ? { document } : {}),
      digest,
      ...extra,
    },
  };
  let undos = state.undos;
  let undone = state.undone;
  if (accepted.undoes !== undefined) {
    undos = withUndo(undos, accepted.undoes, head);
    undone = new FrozenSet(undoStatus(head, undos).undone);
  }
  const affectedParts = previous ? affectedPartIds(previous, document) : undefined;
  const receipt: Receipt = own({
    requestId: envelope.requestId,
    payload,
    documentId: state.documentId,
    command: envelope.command.type,
    revision: head,
    documentDigest: digest,
    appended: true,
    ...(affectedParts ? { affectedParts } : {}),
  });
  const entry = sealEntry(state.journal[state.journal.length - 1], raw, receipt, effect);
  const receipts = new Map(state.receipts);
  receipts.set(envelope.requestId, receipt);
  return {
    state: makeState({
      documentId: state.documentId,
      head,
      document,
      history: Object.freeze([...state.history, record]),
      receipts: new FrozenMap(receipts),
      retired: retire(previous, document, state.retired),
      undone,
      undos,
      journal: Object.freeze([...state.journal, entry]),
    }),
    outcome: { kind: "committed", receipt, entry },
  };
}

function validateFresh(doc: CharacterDocument, options: ReadOptions) {
  return readDocument(detach(documentJson(doc)), options);
}

function context(state: DocumentState, envelope: Envelope, env: Environment): OperationContext {
  return {
    registry: env.registry,
    retired: state.retired,
    idFor: (slot) => derivePartId(state.documentId, envelope.requestId, slot),
  };
}

function finish(
  state: DocumentState,
  previous: CharacterDocument,
  candidate: CharacterDocument,
  env: Environment,
  history: "new-content" | "from-history" = "new-content",
):
  | { readonly ok: true; readonly document: CharacterDocument }
  | { readonly ok: false; readonly diagnostics: ReadonlyArray<Diagnostic> } {
  const checked = validateFresh(candidate, { registry: env.registry, environment: env });
  if (!checked.ok) return { ok: false, diagnostics: checked.diagnostics };
  const next = checked.value;
  if (next.id !== previous.id)
    return {
      ok: false,
      diagnostics: [diagnostic("immutable-id", ["id"], "A document keeps its ID.")],
    };
  if (diff(previous, next).length === 0)
    return {
      ok: false,
      diagnostics: [diagnostic("no-change", [], "The command leaves the document unchanged.")],
    };
  const before = new Set<string>(previous.parts.map((p) => p.id));
  const reused =
    history === "from-history"
      ? []
      : next.parts.filter((p) => !before.has(p.id) && state.retired.has(p.id));
  if (reused.length)
    return {
      ok: false,
      diagnostics: reused.map((p) =>
        diagnostic(
          "retired-id",
          ["parts", p.id],
          `Part ID ${p.id} belonged to a removed part; choose a new one.`,
        ),
      ),
    };
  return { ok: true, document: next };
}

function documentAtRevision(state: DocumentState, revision: number): CharacterDocument | undefined {
  return state.history[revision - 1]?.document;
}

export function reduce(state: DocumentState, input: unknown, env: Environment): Step {
  if (!isJson(input))
    return rejectOne(state, "schema", ["envelope"], "A command envelope is plain JSON.");
  const decoded = decodeEnvelope(detach(input));
  if (decoded._tag === "Failure")
    return rejectOne(state, "schema", ["envelope"], decoded.failure.message);
  const envelope = own(decoded.success);
  const raw: Json = envelope;
  const payload = digestBrand(digestJson(raw));

  if (envelope.documentId !== state.documentId)
    return rejectOne(
      state,
      "wrong-document",
      ["documentId"],
      `This request is for ${envelope.documentId}, not ${state.documentId}.`,
    );

  const known = state.receipts.get(envelope.requestId);
  if (known) {
    if (known.payload === payload) return { state, outcome: { kind: "replayed", receipt: known } };
    return rejectOne(
      state,
      "request-reused",
      ["requestId"],
      `Request ${envelope.requestId} was already used for a different command.`,
      {
        receipt: { revision: known.revision, command: known.command },
      },
    );
  }

  const c = envelope.command;
  if (state.document && c.type !== "document.upgrade") {
    const access = headAccess(state.document, env.registry);
    if (access.mode !== "writable") return reject(state, accessDiagnostics(access));
  }

  if (c.type === "document.create" || c.type === "document.generate") {
    if (state.head !== 0)
      return rejectOne(state, "already-created", ["command"], "This document already exists.");
    if (envelope.expectedRevision !== 0)
      return rejectOne(
        state,
        "stale-revision",
        ["expectedRevision"],
        "Create a document against revision 0.",
        {
          expected: envelope.expectedRevision,
          head: state.head,
        },
      );
    let candidate: CharacterDocument;
    if (c.type === "document.create") {
      const read = readDocument(c.document, { registry: env.registry, environment: env });
      if (!read.ok)
        return reject(
          state,
          read.diagnostics.map((d) => ({ ...d, path: ["command", "document", ...d.path] })),
        );
      candidate = read.value;
    } else {
      const generated = generateParts(env.registry, c, (slot) =>
        derivePartId(state.documentId, envelope.requestId, slot),
      );
      if (!generated.ok) return reject(state, generated.diagnostics);
      candidate = requireDeclaredFeatures(
        {
          format: documentFormat,
          version: documentVersion,
          id: state.documentId,
          label: c.label,
          requires: [],
          catalog: [],
          assets: [],
          parts: generated.value.parts,
          poses: [],
          generation: generated.value.generation,
          features: {},
          extensions: {},
        },
        env.registry,
      );
    }
    if (candidate.id !== state.documentId)
      return rejectOne(
        state,
        "wrong-document",
        ["command", "document", "id"],
        "The document ID must match the envelope.",
      );
    const checked = validateFresh(candidate, { registry: env.registry, environment: env });
    if (!checked.ok) return reject(state, checked.diagnostics);
    return commit(state, envelope, payload, raw, env, { document: checked.value, kind: "create" });
  }

  const current = state.document;
  if (!current || state.head === 0)
    return rejectOne(state, "not-created", ["documentId"], "Create the document first.");

  if (envelope.expectedRevision !== state.head)
    return rejectOne(
      state,
      "stale-revision",
      ["expectedRevision"],
      `This command was prepared against revision ${envelope.expectedRevision}; the document is at ${state.head}. Fetch the changes and try again.`,
      { expected: envelope.expectedRevision, head: state.head },
    );

  switch (c.type) {
    case "edit": {
      const applied = applyOperations(current, c.ops, context(state, envelope, env));
      if (!applied.ok) return reject(state, attributeConflicts(state, applied.diagnostics, 0));
      const done = finish(state, current, applied.value, env);
      if (!done.ok) return reject(state, done.diagnostics);
      return commit(state, envelope, payload, raw, env, {
        document: done.document,
        kind: "edit",
        ...(c.summary === undefined ? {} : { summary: c.summary }),
      });
    }
    case "document.upgrade": {
      const access = headAccess(current, env.registry);
      if (access.mode === "writable")
        return rejectOne(
          state,
          "no-change",
          ["command"],
          "The document already uses this build's feature versions.",
        );
      if (access.mode === "read-only") return reject(state, accessDiagnostics(access));
      const done = finish(state, current, access.upgraded, env);
      if (!done.ok) return reject(state, done.diagnostics);
      return commit(state, envelope, payload, raw, env, {
        document: done.document,
        kind: "upgrade",
      });
    }
    case "undo": {
      const target = state.history[c.target - 1];
      if (!target)
        return rejectOne(
          state,
          "unknown-revision",
          ["command", "target"],
          `Revision ${c.target} does not exist.`,
        );
      if (target.kind === "create")
        return rejectOne(
          state,
          "not-undoable",
          ["command", "target"],
          "The revision that created the document cannot be undone.",
        );
      if (target.kind === "upgrade")
        return rejectOne(
          state,
          "not-undoable",
          ["command", "target"],
          "A feature upgrade cannot be undone; restore an earlier revision instead.",
        );
      {
        const undo = state.head + 1;
        const after = undoStatus(undo, withUndo(state.undos, c.target, undo)).inForce;
        for (const [revision, by] of after) {
          if (by.length < 2) continue;
          const other = by.find((u) => u !== undo) ?? null;
          return rejectOne(
            state,
            "already-undone",
            ["command", "target"],
            revision === c.target
              ? `Revision ${c.target} is already undone.`
              : `Undoing revision ${c.target} would undo revision ${revision} again; revision ${other} already undoes it.`,
            revision === c.target ? { by: other } : { revision, by: other },
          );
        }
      }
      const reverted = applyChanges(current, invert(target.changes));
      if (!reverted.ok)
        return reject(state, attributeConflicts(state, reverted.diagnostics, c.target));
      const done = finish(state, current, reverted.value, env, "from-history");
      if (!done.ok) return reject(state, done.diagnostics);
      return commit(state, envelope, payload, raw, env, {
        document: done.document,
        kind: "undo",
        undoes: c.target,
      });
    }
    case "restore": {
      const earlier = documentAtRevision(state, c.revision);
      if (!earlier)
        return rejectOne(
          state,
          "unknown-revision",
          ["command", "revision"],
          `Revision ${c.revision} does not exist.`,
        );
      const done = finish(state, current, earlier, env, "from-history");
      if (!done.ok) return reject(state, done.diagnostics);
      return commit(state, envelope, payload, raw, env, {
        document: done.document,
        kind: "restore",
        restores: c.revision,
      });
    }
  }
}
