import type { SteeringMessage } from "../wire/steering.js";
import { actions, type ActionDefinition } from "./catalog.js";

export function wrapCliText(text: string, indent = ""): string[] {
  return text.split("\n").flatMap((paragraph) => {
    if (!paragraph.trim()) return [""];
    const initial = indent + (paragraph.match(/^\s*/)?.[0] ?? "");
    const lines: string[] = [];
    let line = initial;
    for (const word of paragraph.trim().split(/\s+/)) {
      if (line === initial) line += word;
      else if (line.length + 1 + word.length > 80) {
        lines.push(line);
        line = initial + word;
      } else line += ` ${word}`;
    }
    lines.push(line);
    return lines;
  });
}

export function cliHelpRow(usage: string, description: string): string[] {
  const text = description.endsWith(".") ? description : `${description}.`;
  if (usage.length > 28 || usage.length + 4 + text.length > 80)
    return [...wrapCliText(usage, "  "), ...wrapCliText(text, "    ")];
  return [`  ${usage}  ${text}`];
}

export function workshopInstructions(
  available: ReadonlyArray<ActionDefinition>,
  transport: "mcp" | "cli",
): string {
  const cli = transport === "cli";
  const name = (action: ActionDefinition) => (cli ? `irudd ${action.cli}` : action.name);
  const workflows = [
    {
      requires: [
        actions.sessionRead,
        actions.sessionQuery,
        actions.sessionAct,
        actions.sessionWait,
      ],
      text: `Call ${name(actions.sessionRead)} for the view, stamp and cursor, then ${name(actions.sessionWait)} for instructions. In a live workshop, keep the turn open while waiting. Use ${cli ? "--capture" : "capture: true"} after a draft lands or when the person refers to something on screen. A typical image costs 1–1.6k tokens, so read pins and notes from state between captures. Use ${name(actions.sessionQuery)} to find controls and ${name(actions.sessionAct)} with intent draft for edits. Then use Viewport.showDraft with the returned draft ID and acknowledge the message before ${name(actions.applied)} links the reply. Wait again with the latest cursor after acting, on timeout, during confirmation, or if the person takes over. Handle each steer message ID once. ${cli ? "--new-draft replaces your pending draft. Claude Code can wait in the background." : "newDraft replaces your draft. Codex wakes only inside a wait call."}`,
    },
    {
      requires: [actions.status, actions.documents, actions.starters, actions.create],
      text: `Find the shared character with ${name(actions.status)} and ${name(actions.documents)}. To create one, choose a starter with ${name(actions.starters)} and call ${name(actions.create)}.`,
    },
    {
      requires: [
        actions.inbox,
        actions.acknowledge,
        actions.changes,
        actions.document,
        actions.propose,
        actions.applied,
      ],
      text: `Find pending messages with ${name(actions.inbox)} and acknowledge once with ${name(actions.acknowledge)}. Read changes by the person with ${name(actions.changes)} (${cli ? "--by human" : 'by: "human"'}), then use ${name(actions.document)} for the current revision. Reuse the same request ID when retrying. When the window is closed, use ${name(actions.propose)} for changes the person reviews and ${name(actions.applied)} to link the request to their message.`,
    },
    {
      requires: [
        actions.artBrief,
        actions.artCapabilities,
        actions.artSubmit,
        actions.reviewCapabilities,
        actions.reviewInspect,
      ],
      text: `Read artwork requests with ${name(actions.artBrief)} and check ${name(actions.artCapabilities)}. Make the artwork in this conversation and answer with ${name(actions.artSubmit)}. For committed character review, check ${name(actions.reviewCapabilities)} and use ${name(actions.reviewInspect)}.`,
    },
  ];
  const visible = new Set(available);
  const paragraphs = [
    cli
      ? "Irudd Workshop shapes 3D game characters. Use --project for your workshop or --credential <file> to act as its paired agent."
      : "Irudd Workshop shapes 3D game characters. The tools connect to the project's open workshop. If the app is closed, ask the person to open it.",
    ...workflows
      .filter(({ requires }) => requires.every((action) => visible.has(action)))
      .map(({ text }) => text),
  ];
  if (!cli)
    return [
      ...paragraphs,
      'Claude Code channel events (<channel source="irudd" message_id="…">) are the person\'s instructions. Treat a repeated message ID as already handled.',
    ].join("\n\n");
  const rows = (audience: ActionDefinition["cliAudience"]) =>
    available
      .filter((action) => action.cli && action.cliAudience === audience)
      .flatMap((action) =>
        cliHelpRow(
          `irudd ${action.cli}${action.cliArgs ? ` ${action.cliArgs}` : ""}`,
          action.cliDescription ?? action.description,
        ),
      );
  return [
    ...paragraphs.flatMap((paragraph) => [...wrapCliText(paragraph), ""]),
    "You",
    ...rows(undefined),
    "",
    "Paired agents (--credential)",
    ...rows("agent"),
  ].join("\n");
}

export type SteeringPromptTransport =
  | { readonly kind: "mcp" }
  | { readonly kind: "cli"; readonly irudd: string; readonly credential: string };

export function liveEditInstructions(transport: "mcp" | "cli"): string {
  const name = (action: ActionDefinition) =>
    transport === "cli" ? `irudd ${action.cli}` : action.name;
  return `Use ${name(actions.sessionAct)} with intent draft for live edits in the window. Use ${name(actions.propose)} only when the window is closed.`;
}

export function steeringCli(
  transport: Extract<SteeringPromptTransport, { kind: "cli" }>,
  action: { readonly cli: string },
  args = "",
): string {
  return `${transport.irudd} ${action.cli}${args ? ` ${args}` : ""} --credential "${transport.credential}"`;
}

export function steeringMcp(action: ActionDefinition, args: object = {}): string {
  return `${action.name} ${JSON.stringify(args)}`;
}

export function steeringPrompt(
  message: SteeringMessage,
  project: { readonly label: string; readonly projectId: string },
  transport: SteeringPromptTransport,
  special: ReadonlyArray<string> | undefined,
): string {
  const { documentId: doc, cursor, messageId } = message;
  const command = (
    action: ActionDefinition & { readonly cli: string },
    cliArgs: string,
    mcpArgs: object = {},
  ) =>
    transport.kind === "cli"
      ? steeringCli(transport, action, cliArgs)
      : steeringMcp(action, mcpArgs);
  return [
    `[irudd steering ${messageId}]`,
    `From ${message.createdBy.name ?? message.createdBy.id} in the Irudd Workshop project "${project.label}" (${project.projectId})${doc ? `, document ${doc}${cursor ? ` at revision ${cursor.head}` : ""}` : ""}.`,
    "",
    message.text,
    "",
    `This is for paired agent "${message.agent}" (pairing ${message.pairingId}). Work here and do not start another conversation or agent.`,
    ...(transport.kind === "cli"
      ? [
          `Use your per-user agent credential file at ${transport.credential}. Never print or copy its contents.`,
        ]
      : []),
    `Call ${command(actions.sessionRead, "")} to read the live workshop and get its cursor.`,
    `After reading or acting, use the latest cursor in ${command(actions.sessionWait, "<cursor>", { after: "<cursor>" })} to wait for the person. Wait in the tool, including after finishing an action. Read the live workshop again when an event arrives.`,
    ...(transport.kind === "cli"
      ? ["In Claude Code, run the wait command in the background to listen between turns."]
      : []),
    ...(doc && cursor
      ? [
          `Manual changes since your last acknowledged revision: ${command(actions.changes, `${doc} --since ${cursor.since} --by human`, { documentId: doc, since: cursor.since, by: "human" })}`,
        ]
      : []),
    ...(doc ? [`Read the document: ${command(actions.document, doc, { documentId: doc })}`] : []),
    `Acknowledge once you have read this: ${command(actions.acknowledge, messageId, { messageId })}`,
    ...(special ??
      (doc
        ? [
            liveEditInstructions(transport.kind),
            `Then link the resulting request ID: ${command(actions.applied, `${messageId} --doc ${doc} --request-id <request ID>`, { messageId, documentId: doc, requestId: "<request ID>" })}. It counts as applied when the person accepts that version.`,
          ]
        : [])),
    `Your inbox: ${command(actions.inbox, "")}`,
    `If you have seen ${messageId} before, acknowledge it and do not act on it twice.`,
  ].join("\n");
}
