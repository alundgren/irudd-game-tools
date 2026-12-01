import { Effect } from "effect";
import {
  Command,
  commandFormat,
  commandVersion,
  decodeWith,
  type CommandEnvelopeInput,
} from "@irudd/document";
import type { ApplyResult, Project, SessionApplyOptions } from "../contract/project.js";
import type { ActRequest, RevisionStamp, SessionDocumentRequest } from "../wire/session.js";
import { SessionError } from "./session-error.js";

export interface SessionDocumentResult {
  readonly applied: ReadonlyArray<ApplyResult>;
  readonly stamp: RevisionStamp | null;
}

export async function applySessionDocuments(
  project: Project,
  stamp: ActRequest["stamp"],
  requests: ReadonlyArray<SessionDocumentRequest>,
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
  const current = await Effect.runPromise(project.current(documentId));
  if (revision === undefined || !current.document || current.revision !== revision)
    throw stale(current.document ? { documentId, revision: current.revision } : null);

  let expectedRevision = revision;
  const applied: ApplyResult[] = [];
  for (const { requestId, command } of commands) {
    if (!isActive()) break;
    const result = await apply(
      {
        format: commandFormat,
        version: commandVersion,
        requestId,
        documentId,
        expectedRevision,
        command,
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
  }
  return { applied, stamp: { documentId, revision: expectedRevision } };
}
