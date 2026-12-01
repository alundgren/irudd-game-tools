import { CharacterDocument, Operation, Operations } from "@irudd/document";
import { Schema } from "effect";
import { actions, liveEditInstructions } from "@irudd/workshop/actions";
import { envelope, steerOperation } from "@irudd/workshop/client";
import type { ApplyResult } from "@irudd/workshop/contract";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { actionTool, json, text } from "./actions.js";
import type { HostConnection } from "./connection.js";

function applied(
  result: ApplyResult,
  request: string,
  note = "",
  value: unknown = result,
): CallToolResult {
  switch (result.kind) {
    case "committed":
      return json(
        `Committed (request ${request}): head is revision ${result.receipt.revision}.${note}`,
        value,
      );
    case "replayed":
      return json(
        `Already applied earlier (request ${request}); nothing new was written.${note}`,
        value,
      );
    case "rejected":
      return json(
        `Rejected; nothing was written (request ${request}). Fix the fields named below${result.diagnostics.some((d) => d.code === "stale-revision") ? ", or read the document again and use its current revision" : ""}.`,
        result,
        true,
      );
  }
}

function editOperations(ops: ReadonlyArray<Operation>) {
  return ops.map((op) =>
    op.op === "generation.steer" && op.merge !== false ? steerOperation(op.params) : op,
  );
}

export function documentTools(host: HostConnection) {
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
      const note =
        started.opened === undefined
          ? ""
          : started.opened
            ? ` ${args.documentId} is open in the workshop window.`
            : ` The workshop window did not open ${args.documentId}. Ask the person to open it.${started.openError ? ` Reason: ${started.openError}` : ""}`;
      const { opened, openError } = started;
      return applied(started.result, args.requestId, note, {
        ...started.result,
        ...(opened === undefined ? {} : { opened }),
        ...(openError === undefined ? {} : { openError }),
      });
    }),
    actionTool(actions.document, async (args) => {
      const view = await host.call("current", { documentId: args.documentId });
      const { document, ...head } = view;
      const guidance = `${view.documentId} is at revision ${view.revision}. ${liveEditInstructions("mcp")}`;
      if (args.partId !== undefined) {
        const part = document?.parts.find(({ id }) => id === args.partId);
        if (!part)
          return text(
            `Part ${args.partId} is unavailable in ${view.documentId} at revision ${view.revision}.`,
            true,
          );
        return json(guidance, { ...head, part });
      }
      const details =
        args.detail === "full" || !document
          ? document
          : {
              id: document.id,
              label: document.label,
              generation: document.generation && {
                generator: document.generation.generator,
                version: document.generation.version,
                params: document.generation.params,
              },
              parts: document.parts.map(({ id, label, parent, shape, slot }) => ({
                id,
                label,
                parent,
                kind: shape,
                ...(slot ? { slot } : {}),
              })),
            };
      return json(guidance, { ...head, document: details });
    }),
    actionTool(actions.opsReference, async ({ schema, op }) => {
      if (schema === "document" && op)
        return text("Choose either the document schema or an operation.", true);
      const selected =
        schema === "document"
          ? CharacterDocument
          : op
            ? (Operation.members.find((entry) => entry.fields.op.literal === op) ?? Operations)
            : Operations;
      const { schema: reference, definitions } = Schema.toJsonSchemaDocument(selected, {
        onExcessProperty: "error",
      });
      return json("Schema reference:", { ...reference, $defs: definitions });
    }),
    actionTool(actions.history, async (args) =>
      json("History:", await host.call("inspect", { documentId: args.documentId })),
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
    actionTool(actions.undo, async (args) => {
      const result = await host.call("apply", {
        request: envelope(
          args.documentId,
          args.baseRevision,
          { type: "undo", target: args.target },
          args.requestId,
        ),
      });
      return applied(result, args.requestId);
    }),
    actionTool(actions.pair, async (args) => {
      const paired = await host.call("pair.agent", args);
      return json(
        `Paired ${paired.agent}. Configure its MCP server as: irudd mcp --credential "${paired.credentialFile}"`,
        paired,
      );
    }),
    actionTool(actions.pairs, async () => json("Paired agents:", await host.call("pair.list", {}))),
    actionTool(actions.unpair, async (args) => {
      const result = await host.call("pair.revoke", args);
      return json(
        result.revoked ? `Revoked ${result.agent}.` : `${result.agent} was not paired.`,
        result,
      );
    }),
    actionTool(actions.edit, async (args) => {
      const result = await host.call("apply", {
        request: envelope(
          args.documentId,
          args.baseRevision,
          {
            type: "edit",
            ops: editOperations(args.ops),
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
        `Linked ${done.messageId} to request ${args.requestId}: ${done.applied ? `applied in revision ${String(done.applied.revision)}` : done.status}.`,
        done,
      );
    }),
  ];
}
