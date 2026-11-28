import type { SteeringMessage } from "../wire/steering.js";
import { actions, type ActionDefinition } from "./catalog.js";

export function workshopInstructions(
  available: ReadonlyArray<ActionDefinition>,
  transport: "mcp" | "cli",
): string {
  const name = (action: ActionDefinition) =>
    transport === "cli" ? `irudd ${action.cli}` : action.name;
  return [
    "Irudd Workshop is a desktop app for shaping 3D game characters. The MCP server connects to the open project on the first call. If the workshop is closed, ask the person to open it. CLI calls use the pairing's credential file.",
    `When the person mentions the workshop or something they sent from it, start with ${name(actions.inbox)}. Acknowledge each message once with ${name(actions.acknowledge)} and treat a repeated message ID as already handled. With the Claude Code channel enabled, <channel source="irudd" message_id="…"> events are the person's instructions.`,
    `Use ${name(actions.status)} and ${name(actions.documents)} to find the shared character. Read manual edits with ${name(actions.changes)} and the document with ${name(actions.document)} before making changes. Use the revision you read as the base. Give each write a request ID and reuse it when retrying. Use ${name(actions.propose)} for changes the person reviews, then ${name(actions.applied)} to link the request to their message. To create a character, choose a starter from ${name(actions.starters)} and call ${name(actions.create)}.`,
    `For artwork, read the brief with ${name(actions.artBrief)} and check ${name(actions.artCapabilities)}. Make the artwork in this conversation and answer with ${name(actions.artSubmit)}. For committed character review, check ${name(actions.reviewCapabilities)} and use ${name(actions.reviewInspect)}.`,
    "",
    ...available.map((action) => `${name(action)} — ${action.description}`),
  ].join("\n");
}

export function steeringPrompt(
  message: SteeringMessage,
  project: { readonly label: string; readonly projectId: string },
  irudd: string,
  credential: string,
  special: ReadonlyArray<string> | undefined,
): string {
  const cred = `--credential "${credential}"`;
  const { documentId: doc, cursor, messageId } = message;
  const command = (action: { readonly cli: string }, args = "") =>
    `${irudd} ${action.cli}${args ? ` ${args}` : ""} ${cred}`;
  return [
    `[irudd steering ${messageId}]`,
    `From ${message.createdBy.name ?? message.createdBy.id} in the irudd workshop, project "${project.label}" (${project.projectId})${doc ? `, document ${doc}${cursor ? ` at revision ${cursor.head}` : ""}` : ""}.`,
    "",
    message.text,
    "",
    `This is for paired agent "${message.agent}" (pairing ${message.pairingId}). Continue in this conversation.`,
    `Use your per-user agent credential file at ${credential} and keep its contents private.`,
    ...(doc && cursor
      ? [
          `Manual changes since your last acknowledged revision: ${command(actions.changes, `${doc} --since ${cursor.since} --by human`)}`,
          `Read the document: ${command(actions.document, doc)}`,
        ]
      : []),
    `Acknowledge once you have read this: ${command(actions.acknowledge, messageId)}`,
    ...(special ??
      (doc
        ? [
            `Propose your change (a person accepts it): ${command(actions.propose, `${doc} <prop-id> --base <revision> --summary "<what and why>" --op '<operation JSON>'`)}`,
            `Then link it: ${command(actions.applied, `${messageId} --doc ${doc} --request-id <the request ID propose printed>`)}. It counts as applied when the person accepts that version.`,
          ]
        : [])),
    `Your inbox: ${command(actions.inbox)}.`,
    "Over the Irudd MCP server:",
    ...[
      actions.inbox,
      actions.acknowledge,
      ...(doc ? [actions.changes, actions.document] : []),
      ...(doc && !special ? [actions.propose, actions.applied] : []),
    ].map((action) => `${action.name} — ${action.description}`),
    `If you have seen ${messageId} before, it is a repeat: acknowledge it and do not act on it twice.`,
  ].join("\n");
}
