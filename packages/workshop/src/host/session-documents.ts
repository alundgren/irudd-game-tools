import { randomUUID } from "node:crypto";
import { Effect } from "effect";
import {
  Command,
  commandFormat,
  commandVersion,
  decodeWith,
  type Actor,
  type CommandEnvelopeInput,
  type Proposal,
} from "@irudd/document";
import type { ApplyResult, Project, SessionApplyOptions } from "../contract/project.js";
import type { ActRequest, RevisionStamp, SessionDocumentRequest } from "../wire/session.js";
import { SessionError } from "./session-error.js";

export interface SessionDocumentResult {
  readonly applied: ReadonlyArray<ApplyResult>;
  readonly stamp: RevisionStamp | null;
  readonly draftId: string | null;
  readonly replaced: boolean;
}

export async function applySessionDocuments(
  project: Project,
  actor: Actor,
  stamp: ActRequest["stamp"],
  requests: ReadonlyArray<SessionDocumentRequest>,
  newDraft: boolean,
  isActive: () => boolean,
  apply: (
    request: Omit<CommandEnvelopeInput, "actor">,
    options: SessionApplyOptions,
  ) => Promise<ApplyResult>,
): Promise<SessionDocumentResult> {
  if (requests.length === 0) {
    const current = stamp && (await Effect.runPromise(project.current(stamp.documentId)));
    return {
      applied: [],
      stamp: current?.document
        ? { documentId: current.documentId, revision: current.revision }
        : null,
      draftId: null,
      replaced: false,
    };
  }
  const stale = (current: RevisionStamp | null) =>
    new SessionError(
      "SessionStale",
      "The document revision changed. Read the workshop again.",
      current,
    );
  if (!stamp) throw stale(null);
  const ids = new Set<string>();
  const commands = requests.map(({ requestId, command }) => {
    if (ids.has(requestId))
      throw new SessionError(
        "InvalidArgument",
        "Each session document request needs its own request ID.",
      );
    ids.add(requestId);
    const decoded = decodeWith(Command, command);
    if (!decoded.ok)
      throw new SessionError(
        "InvalidArgument",
        "The session returned an invalid document command.",
      );
    const value = decoded.value;
    if (value.type === "document.create" || value.type === "document.generate")
      throw new SessionError(
        "InvalidArgument",
        "The session edits the open character. Create characters with start.",
      );
    return { requestId, command: value };
  });
  const { documentId, revision } = stamp;
  const current = await Effect.runPromise(project.inspect(documentId));
  if (revision === undefined || !current.document || current.revision !== revision)
    throw stale(current.document ? { documentId, revision: current.revision } : null);

  const ownDrafts = current.proposals.filter(
    (proposal) =>
      proposal.status === "draft" &&
      proposal.author.kind === "agent" &&
      proposal.author.id === actor.id,
  );
  const direct = current.policy.agentDirectEdit && !newDraft;
  const drafts = (
    command: Command,
  ): command is Extract<Command, { type: "edit" | "proposal.create" | "proposal.refine" }> =>
    command.type === "proposal.create" ||
    command.type === "proposal.refine" ||
    (command.type === "edit" && !direct);
  const needsDraft = commands.some(({ command }) => drafts(command));
  if (needsDraft && ownDrafts.length > 1)
    throw new SessionError(
      "SessionDraftConflict",
      "This agent already has several open drafts on this character. Ask the person to keep one before continuing.",
    );
  for (const { command } of commands) {
    if (command.type !== "proposal.refine") continue;
    if (newDraft && command.content.kind === "draft-ops")
      throw new SessionError(
        "InvalidArgument",
        "Starting a fresh draft needs edits or replacement content prepared against the document.",
      );
    const own = ownDrafts.find((draft) => draft.id === command.proposal);
    if (!own)
      throw new SessionError(
        "Forbidden",
        "An agent can refine only its own draft through the session.",
      );
    if (own.version !== command.version)
      throw new SessionError(
        "SessionDraftConflict",
        "The draft changed. Read the workshop again before refining it.",
      );
  }

  let draft: Pick<Proposal, "id" | "version"> | undefined = ownDrafts[0];
  let draftId: string | null = null;
  let replaced = false;
  let expectedRevision = revision;
  const applied: ApplyResult[] = [];
  for (const { requestId, command } of commands) {
    if (!isActive()) break;
    let next: CommandEnvelopeInput["command"] = command;
    const proposing = drafts(command);
    const replace = proposing && draft !== undefined && newDraft && draftId === null;
    if (drafts(command)) {
      const content =
        command.type === "edit" ? ({ kind: "ops", ops: command.ops } as const) : command.content;
      const summary = command.summary ?? "Workshop edit";
      if (draft) {
        next = {
          type: "proposal.refine",
          proposal: draft.id,
          version: draft.version,
          content,
          summary,
          ...(replace ? {} : { accumulate: true }),
        };
      } else {
        if (content.kind === "draft-ops")
          throw new SessionError("SessionDraftConflict", "Draft operations need an open draft.");
        next = {
          type: "proposal.create",
          proposal:
            command.type === "proposal.create" ? command.proposal : `prop-session-${randomUUID()}`,
          content,
          summary,
        };
      }
    }
    const result = await apply(
      {
        format: commandFormat,
        version: commandVersion,
        requestId,
        documentId,
        expectedRevision,
        command: next,
      },
      { isActive },
    );
    if (result.kind === "rejected") {
      if (!isActive()) break;
      if (result.diagnostics.some(({ code }) => code === "stale-revision")) {
        const latest = await Effect.runPromise(project.current(documentId));
        expectedRevision = latest.revision;
        if (applied.length === 0)
          throw stale(latest.document ? { documentId, revision: expectedRevision } : null);
      }
      applied.push(result);
      if (result.diagnostics.length && result.diagnostics.every(({ code }) => code === "no-change"))
        continue;
      break;
    }
    applied.push(result);
    expectedRevision = result.receipt.revision;
    if (proposing && result.receipt.proposal) {
      draft = result.receipt.proposal;
      draftId = draft.id;
      replaced ||= replace;
    } else if (
      (next.type === "proposal.accept" || next.type === "proposal.discard") &&
      next.proposal === draft?.id
    )
      draft = undefined;
  }
  return { applied, stamp: { documentId, revision: expectedRevision }, draftId, replaced };
}
