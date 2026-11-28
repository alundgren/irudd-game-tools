import { type CharacterDocument, type Operation, type Json } from "@irudd/document";
import { actions, liveEditInstructions } from "@irudd/workshop/actions";
import { envelope, steerOperation, WorkshopError } from "@irudd/workshop/client";
import type { ApplyResult } from "@irudd/workshop/contract";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { actionTool, json, text } from "./actions.js";
import type { HostConnection } from "./connection.js";

function applied(result: ApplyResult, request: string): CallToolResult {
  switch (result.kind) {
    case "committed":
      return json(
        `Committed (request ${request}): head is revision ${result.receipt.revision}.${result.receipt.proposal ? ` Proposal ${result.receipt.proposal.id} v${result.receipt.proposal.version} is ${result.receipt.proposal.status}.` : ""}`,
        result,
      );
    case "replayed":
      return json(`Already applied earlier (request ${request}); nothing new was written.`, result);
    case "rejected":
      return json(
        `Rejected; nothing was written (request ${request}). Fix the fields named below${result.diagnostics.some((d) => d.code === "stale-revision") ? ", or read the document again and use its current revision" : ""}.`,
        result,
        true,
      );
  }
}

export function documentTools(host: HostConnection) {
  const content = async (
    id: string,
    args: {
      readonly ops?: ReadonlyArray<Operation>;
      readonly document?: CharacterDocument;
      readonly steer?: Json;
    },
  ): Promise<Json> => {
    const given = [args.ops, args.document, args.steer].filter((v) => v !== undefined).length;
    if (given !== 1)
      throw new WorkshopError({
        _tag: "InvalidArgument",
        message: "Give exactly one of ops, document and steer.",
      });
    if (args.document !== undefined) return { kind: "replace", document: args.document };
    if (args.ops !== undefined) return { kind: "ops", ops: args.ops };
    const op = steerOperation(await host.call("current", { documentId: id }), args.steer ?? {});
    if (!op)
      throw new WorkshopError({
        _tag: "InvalidArgument",
        message: `${id} was not built by a generator; steer does not apply.`,
      });
    return { kind: "ops", ops: [op] };
  };
  return [
    actionTool(actions.status, async () => {
      const info = await host.call("project.info", {});
      const me = await host.call("whoami", {});
      return json(
        `Project "${info.label}" served by a ${info.host.kind} host (pid ${info.host.pid}). You are ${me.actor.kind} ${me.actor.id}.`,
        { project: info, you: me },
      );
    }),
    actionTool(actions.starters, async () => json("Starters:", await host.call("starters", {}))),
    actionTool(actions.documents, async () => json("Documents:", await host.call("documents", {}))),
    actionTool(actions.create, async (args) => {
      const started = await host.call("start", {
        documentId: args.documentId,
        requestId: args.requestId,
        starter: args.starter,
        ...(args.preset === undefined ? {} : { preset: args.preset }),
        ...(args.seed === undefined ? {} : { seed: args.seed }),
        ...(args.label === undefined ? {} : { label: args.label }),
      });
      return applied(started.result, args.requestId);
    }),
    actionTool(actions.document, async (args) => {
      const view = await host.call("current", { documentId: args.documentId });
      return json(
        `${view.documentId} is at revision ${view.revision}. Direct agent edits are ${view.policy.agentDirectEdit ? "on" : "off"}. ${liveEditInstructions("mcp")}`,
        view,
      );
    }),
    actionTool(actions.history, async (args) =>
      json("History and proposals:", await host.call("inspect", { documentId: args.documentId })),
    ),
    actionTool(actions.changes, async (args) => {
      const view = await host.call("changes", {
        documentId: args.documentId,
        since: args.since,
        ...(args.by === undefined ? {} : { by: args.by }),
      });
      return json(
        `${view.deltas.length} revision(s) after ${view.since}; head is ${view.revision}.`,
        view,
      );
    }),
    actionTool(actions.propose, async (args) => {
      const result = await host.call("apply", {
        request: envelope(
          args.documentId,
          args.baseRevision,
          {
            type: "proposal.create",
            proposal: args.proposalId,
            summary: args.summary,
            content: await content(args.documentId, args),
          },
          args.requestId,
        ),
      });
      return applied(result, args.requestId);
    }),
    actionTool(actions.refine, async (args) => {
      const result = await host.call("apply", {
        request: envelope(
          args.documentId,
          args.baseRevision,
          {
            type: "proposal.refine",
            proposal: args.proposalId,
            version: args.version,
            summary: args.summary,
            content: await content(args.documentId, args),
          },
          args.requestId,
        ),
      });
      return applied(result, args.requestId);
    }),
    actionTool(actions.preview, async (args) => {
      const view = await host.call("draft", {
        documentId: args.documentId,
        proposalId: args.proposalId,
      });
      if (!view.ok) return json("Cannot preview:", view.diagnostics, true);
      const { preview: _preview, ...rest } = view;
      return json(
        `${view.proposal.id} v${view.proposal.version} is ${view.proposal.status}${view.stale ? `; stale (head moved past base ${view.proposal.baseRevision}), ${view.rebased.ok ? "rebases cleanly" : "does not rebase"}` : ""}.`,
        rest,
      );
    }),
    actionTool(actions.withdraw, async (args) => {
      const head = await host.call("current", { documentId: args.documentId });
      const result = await host.call("apply", {
        request: envelope(
          args.documentId,
          head.revision,
          { type: "proposal.discard", proposal: args.proposalId },
          args.requestId,
        ),
      });
      return applied(result, args.requestId);
    }),
    actionTool(actions.edit, async (args) => {
      const result = await host.call("apply", {
        request: envelope(
          args.documentId,
          args.baseRevision,
          {
            type: "edit",
            ops: args.ops,
            ...(args.summary === undefined ? {} : { summary: args.summary }),
          },
          args.requestId,
        ),
      });
      return applied(result, args.requestId);
    }),
    actionTool(actions.receipt, async (args) => {
      const receipt = await host.call("receipt", {
        documentId: args.documentId,
        requestId: args.requestId,
      });
      return receipt === null
        ? text(
            `Request ${args.requestId} has not committed on ${args.documentId}. Sending it again with the same ID is safe.`,
          )
        : json(`Request ${args.requestId} committed ${receipt.command}.`, receipt);
    }),
    actionTool(actions.inbox, async (args) => {
      const inbox = await host.call("inbox.read", args.all === true ? { all: true } : {});
      return json(
        inbox.messages.length === 0
          ? `No unacknowledged messages for ${inbox.agent}. In a live workshop, call ${actions.sessionRead.name} and then ${actions.sessionWait.name} with its cursor. Keep your turn open and wait in the tool.`
          : `${inbox.messages.length} message(s) for ${inbox.agent} (pairing ${inbox.pairingId}).`,
        inbox,
      );
    }),
    actionTool(actions.acknowledge, async (args) => {
      const acked = await host.call("inbox.ack", { messageId: args.messageId });
      return json(`Acknowledged ${acked.messageId}. ${liveEditInstructions("mcp")}`, acked);
    }),
    actionTool(actions.applied, async (args) => {
      const done = await host.call("inbox.applied", {
        messageId: args.messageId,
        documentId: args.documentId,
        requestId: args.requestId,
      });
      return json(
        `Linked ${done.messageId} to request ${args.requestId}: ${done.applied ? `applied in revision ${String(done.applied.revision)}` : done.status === "proposed" ? "awaiting the person's review" : done.status}.`,
        done,
      );
    }),
  ];
}
