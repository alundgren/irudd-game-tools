import { useState, useSyncExternalStore } from "react";
import { Collapsible, CollapsiblePanel } from "@ui-sdk/react/collapsible";
import type { RecipientRoute, RecipientView } from "@irudd/workshop/wire";
import { useWorkshopWindow } from "../workshop-context.js";
import type { WindowState } from "../window-state.js";
import { ActionButton, TextField, ChoiceField, DisclosureTrigger } from "../ui/controls.js";
import { describeRoute, hostNames, time } from "../steering.js";
import { presenceState } from "./agent-presence.js";
import { failure } from "./context.js";
import type { ArtworkController } from "../art.js";

type Participant = NonNullable<WindowState["session"]>["participants"][number];

export function Agents() {
  const { editor, state } = useWorkshopWindow();
  return (
    editor && state.project && <Pairing controller={editor.artwork} key={state.project.directory} />
  );
}

function Pairing({ controller }: { controller: ArtworkController }) {
  const { state, session } = useWorkshopWindow();
  const { paired } = useSyncExternalStore(controller.subscribe, controller.read);
  const participants = state.session?.participants ?? [];
  const [id, setId] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const host = controller.options.host;

  async function act(event: Event, work: () => Promise<string | void>) {
    if (busy || !session.allows(event)) return;
    setBusy(true);
    setNote("");
    try {
      setNote((await work()) ?? "");
      await controller.refresh();
    } catch (error) {
      setNote(failure(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section id="agents" className="collab-fields">
      {paired.map((agent) => (
        <Connection
          key={agent.pairingId}
          agent={agent}
          participant={participants.find(
            ({ actor, status }) =>
              actor.kind === "agent" && actor.id === agent.agent && status !== "offline",
          )}
          busy={busy}
          unbind={(event) =>
            act(event, async () => {
              await host.call("recipient.unbind", { agent: agent.agent });
            })
          }
          revoke={(event) =>
            act(event, async () => {
              await host.call("pair.revoke", { agent: agent.agent });
            })
          }
          check={(event) =>
            act(event, async () => {
              await host.call("recipient.check", { agent: agent.agent });
            })
          }
          bind={(route, event) =>
            act(event, async () => {
              await host.call("recipient.bind", { agent: agent.agent, route });
              await host.call("recipient.check", { agent: agent.agent });
              return `Bound ${agent.agent} to ${describeRoute(route)}.`;
            })
          }
        />
      ))}
      {!paired.length && (
        <p>Claude Code and Codex on this computer pair when they open the workshop.</p>
      )}
      <Collapsible className="core-section">
        <DisclosureTrigger>Other agents</DisclosureTrigger>
        <CollapsiblePanel className="collab-fields">
          <TextField label="Agent ID" value={id} onValueChange={setId} placeholder="e.g. claude" />
          <ActionButton
            disabled={!id.trim() || busy}
            reason={busy ? "Wait for the pairing request to finish." : "Enter an agent ID first."}
            onClick={(event) => {
              void act(event.nativeEvent, async () => {
                const pair = await host.call("pair.agent", { agent: id.trim() });
                setId("");
                return `Paired ${pair.agent}. Its MCP server reads ${pair.credentialFile}.`;
              });
            }}
          >
            Pair an agent
          </ActionButton>
        </CollapsiblePanel>
      </Collapsible>
      {note && <p role="status">{note}</p>}
    </section>
  );
}

function Connection({
  agent,
  participant,
  busy,
  check,
  bind,
  unbind,
  revoke,
}: {
  agent: RecipientView;
  participant: Participant | undefined;
  busy: boolean;
  check: (event: Event) => void;
  bind: (route: RecipientRoute, event: Event) => void;
  unbind: (event: Event) => void;
  revoke: (event: Event) => void;
}) {
  const [editing, setEditing] = useState(false);
  const route = agent.recipient?.route;
  const { availability } = agent;
  const name = agent.name ?? agent.agent;
  const connectedState = participant ? presenceState(participant.status) : undefined;
  const conversation = availability.conversation;
  const facts = [
    conversation?.status,
    conversation?.busy ? "busy" : undefined,
    conversation?.provider,
    conversation?.model,
    conversation?.project,
  ].filter(Boolean);
  const summary = connectedState
    ? availability.state === "unbound" || availability.state === "offline"
      ? `Connected · ${connectedState}. Choose a conversation for instant chat delivery.`
      : availability.state === "inbox-only"
        ? `Connected · ${connectedState} · Replies arrive through the agent’s inbox.`
        : `Connected · ${connectedState} · ${availability.summary}`
    : availability.state === "unbound" || availability.state === "offline"
      ? `Waiting for ${name} to connect.`
      : availability.state === "inbox-only"
        ? "Replies arrive through the agent’s inbox."
        : availability.summary;
  return (
    <article className="steer-identity" data-state={connectedState ?? availability.state}>
      <strong>{name}</strong>
      <p>
        {summary}
        {facts.length ? ` · ${facts.join(", ")}` : ""}
        {availability.checkedAt ? ` · checked ${time(availability.checkedAt)}` : ""}
      </p>
      {route && (
        <p>
          {describeRoute(route)} · {agent.recipient?.documents.join(", ") || "Whole project"}
        </p>
      )}
      <div className="row-actions">
        <ActionButton
          tier={3}
          disabled={busy}
          reason="Wait for the connection change to finish."
          onClick={(event) => check(event.nativeEvent)}
        >
          Test delivery
        </ActionButton>
        <ActionButton
          tier={3}
          disabled={busy}
          reason="Wait for the connection change to finish."
          onClick={() => setEditing(!editing)}
        >
          Choose conversation…
        </ActionButton>
        {route && (
          <ActionButton
            tier={3}
            disabled={busy}
            reason="Wait for the connection change to finish."
            onClick={(event) => unbind(event.nativeEvent)}
          >
            Clear conversation
          </ActionButton>
        )}
        <ActionButton
          tier={3}
          tone="danger"
          disabled={busy}
          reason="Wait for the connection change to finish."
          onClick={(event) => revoke(event.nativeEvent)}
        >
          Unpair
        </ActionButton>
      </div>
      {editing && (
        <RouteForm
          agent={agent}
          busy={busy}
          submit={(chosen, event) => {
            bind(chosen, event);
            setEditing(false);
          }}
        />
      )}
    </article>
  );
}

function RouteForm({
  agent,
  busy,
  submit,
}: {
  agent: RecipientView;
  busy: boolean;
  submit: (route: RecipientRoute, event: Event) => void;
}) {
  const previous = agent.recipient?.route;
  const [transport, setTransport] = useState<RecipientRoute["transport"]>(
    previous?.transport ?? (agent.channels.length ? "claude-channel" : "inbox"),
  );
  const [host, setHost] = useState<keyof typeof hostNames>(
    previous?.transport === "inbox" ? previous.host : "agent",
  );
  const [instance, setInstance] = useState(
    previous?.transport === "claude-channel"
      ? previous.instance
      : (agent.channels[0]?.instance ?? ""),
  );
  const [conversation, setConversation] = useState(previous?.conversation ?? "");
  const channel = agent.channels.find((item) => item.instance === instance);

  function bind(event: Event) {
    const target = {
      environment: "local" as const,
      ...(conversation.trim() ? { conversation: conversation.trim() } : {}),
    };
    if (transport === "inbox") submit({ ...target, transport, host }, event);
    else if (channel)
      submit(
        {
          ...target,
          transport,
          host: "claude-code",
          server: channel.server ?? "irudd",
          instance: channel.instance,
        },
        event,
      );
  }

  return (
    <div className="steer-bind collab-fields">
      <ChoiceField
        compact
        label="How to reach the conversation"
        value={transport}
        onChange={setTransport}
        items={[
          { value: "claude-channel", label: "Claude Code session (channel)" },
          { value: "inbox", label: "Inbox only (no push)" },
        ]}
      />
      {transport === "inbox" ? (
        <ChoiceField
          compact
          label="Host"
          value={host}
          onChange={setHost}
          items={[
            { value: "agent", label: hostNames.agent },
            { value: "codex", label: hostNames.codex },
            { value: "claude-code", label: hostNames["claude-code"] },
          ]}
        />
      ) : agent.channels.length ? (
        <ChoiceField
          compact
          label="Connected Claude Code session"
          value={instance}
          items={agent.channels.map(({ instance: value, server, client, since }) => ({
            value,
            label: `${server ?? "irudd"} · ${value}${client ? ` · ${client.name} ${client.version}` : ""} · since ${time(since)}`,
          }))}
          onChange={setInstance}
        />
      ) : (
        <p>No Claude Code session is connected with a channel.</p>
      )}
      <TextField
        label={transport === "inbox" ? "Conversation" : "Session ID"}
        value={conversation}
        onValueChange={setConversation}
        spellCheck={false}
      />
      <ActionButton
        disabled={busy || (transport === "claude-channel" && !channel)}
        reason={busy ? "Wait for the connection change to finish." : "Choose a conversation first."}
        onClick={(event) => bind(event.nativeEvent)}
      >
        Save conversation
      </ActionButton>
    </div>
  );
}
