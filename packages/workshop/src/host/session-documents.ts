import { randomUUID } from "node:crypto";
import { Effect } from "effect";
import {
  Command,
  commandFormat,
  commandVersion,
  decodeWith,
  type Actor,
  type CommandEnvelopeInput,
  type Operation,
  type Proposal,
} from "@irudd/document";
import type { ApplyResult, Project, SessionApplyOptions } from "../contract/project.js";
import type { RevisionStamp, SessionDocumentRequest } from "../wire/session.js";
import { SessionError } from "./session.js";

export async function applySessionDocuments(
  project: Project,
  actor: Actor,
  stamp: RevisionStamp | null,
  requests: ReadonlyArray<SessionDocumentRequest>,
  isActive: () => boolean,
  apply: (
    request: Omit<CommandEnvelopeInput, "actor">,
    options: SessionApplyOptions,
  ) => Promise<ApplyResult>,
): Promise<ReadonlyArray<ApplyResult>> {
  if (!stamp)
    throw new SessionError("SessionStale", "A document revision is required for an edit.");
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
    if (
      value.type !== "edit" &&
      value.type !== "proposal.create" &&
      value.type !== "proposal.refine"
    )
      throw new SessionError(
        "Forbidden",
        "The session may return edits or drafts. This command needs a person.",
      );
    return { requestId, command: value };
  });
  const { documentId, revision } = stamp;
  const current = await Effect.runPromise(project.inspect(documentId));
  if (!current.document || current.revision !== revision)
    throw new SessionError(
      "SessionStale",
      "The document revision changed before the edit. Read the workshop again.",
    );

  const ownDrafts = current.proposals.filter(
    (proposal) =>
      proposal.status === "draft" &&
      proposal.author.kind === "agent" &&
      proposal.author.id === actor.id,
  );
  for (const { command } of commands)
    if (
      command.type === "proposal.refine" &&
      !ownDrafts.some((draft) => draft.id === command.proposal)
    )
      throw new SessionError(
        "Forbidden",
        "An agent can refine only its own draft through the session.",
      );

  let draft: Pick<Proposal, "id" | "version"> | undefined = ownDrafts.find((proposal) =>
    proposal.id.startsWith("prop-session-"),
  );
  let ops: Operation[] = [];
  let expectedRevision = revision;
  const applied: ApplyResult[] = [];
  for (const { requestId, command } of commands) {
    let next: CommandEnvelopeInput["command"] = command;
    const draftEdit = command.type === "edit" && !current.policy.agentDirectEdit;
    if (draftEdit) {
      ops = [...ops, ...command.ops];
      const content = { kind: "ops", ops } as const;
      const summary = command.summary ?? "Workshop edit";
      next = draft
        ? { type: "proposal.refine", proposal: draft.id, version: draft.version, content, summary }
        : { type: "proposal.create", proposal: `prop-session-${randomUUID()}`, content, summary };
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
    applied.push(result);
    if (result.kind === "rejected") break;
    expectedRevision = result.receipt.revision;
    if (draftEdit && result.receipt.proposal) draft = result.receipt.proposal;
  }
  return applied;
}
