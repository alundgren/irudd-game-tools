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
      text: `Read the live state with ${name(actions.sessionRead)}. When steering refers to the character on screen, read with ${cli ? "--capture" : "capture: true"} to see the person's view. While Export shows the file player, state.tab is "check-file". Read its visible player controls. Find part IDs in state.parts and controls with ${name(actions.sessionQuery)}. Use ${name(actions.sessionAct)} with the latest state.stamp for viewport and live form actions. For a live form edit that needs review, use ${cli ? "--intent draft" : 'intent "draft"'}. Show a pending draft in the window with Viewport.showDraft using its proposalId or draftId, then capture the preview when you need to check it. You can accept, discard or undo like the person, in the window or with ${cli ? "irudd accept, irudd reject and irudd undo" : `${actions.accept.name}, ${actions.withdraw.name} and ${actions.undo.name}`}. Leave those decisions to the person unless they ask you. To listen for steering and after reporting an outcome, pass the latest cursor to ${name(actions.sessionWait)} and keep the turn open in that tool.`,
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
      text: `Read steering with ${name(actions.inbox)} and acknowledge each message once with ${name(actions.acknowledge)}. Read the current revision and policy with ${name(actions.document)}. ${liveEditInstructions(transport)} Link the edit or proposal requestId to the steering message with ${name(actions.applied)}. Reuse request IDs when retrying.`,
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

export function liveEditInstructions(transport: "mcp" | "cli", direct?: boolean): string {
  const name = (action: ActionDefinition) =>
    transport === "cli" ? `irudd ${action.cli}` : action.name;
  const edit = name(actions.edit);
  const propose = name(actions.propose);
  const show = "Show a proposal in the live window with Viewport.showDraft using its proposalId.";
  if (direct === true)
    return `Direct agent edits are on. Use ${edit} to commit or ${propose} to draft. ${show}`;
  if (direct === false) return `Review is required. Use ${propose}. ${show}`;
  return `Use ${edit} if direct edits are allowed, or ${propose} for review. ${show}`;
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
            `Then link the resulting request ID: ${command(actions.applied, `${messageId} --doc ${doc} --request-id <request ID>`, { messageId, documentId: doc, requestId: "<request ID>" })}. It counts as applied when that version is accepted.`,
          ]
        : [])),
    `Your inbox: ${command(actions.inbox, "")}`,
    `If you have seen ${messageId} before, acknowledge it and do not act on it twice.`,
  ].join("\n");
}
