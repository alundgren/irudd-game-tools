import { useState, type ReactNode } from "react";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@ui-sdk/react/popover";
import { useWorkshopWindow } from "../workshop-context.js";
import type { WindowState } from "../window-state.js";
import { ActionButton, SwitchField } from "../ui/controls.js";
import { PresenceChip } from "../ui/feedback.js";
import { failure } from "./context.js";

type Participant = NonNullable<WindowState["session"]>["participants"][number];

export function AgentPresence({
  participants,
  connected,
  children,
}: {
  participants: readonly Participant[];
  connected: Participant | undefined;
  children: ReactNode;
}) {
  const { api, editor, state, session, store } = useWorkshopWindow();
  const [open, setOpen] = useState(false);
  const [working, setWorking] = useState(false);
  const [result, setResult] = useState("");
  const name = connected?.actor.name ?? connected?.actor.id;
  const policy = state.inspect?.policy;

  async function connect() {
    setWorking(true);
    setResult("");
    try {
      setResult(await api.connectAgents());
    } catch (error) {
      setResult(failure(error));
    } finally {
      setWorking(false);
    }
  }

  return (
    <Popover
      open={open || !!state.accessRequested}
      onOpenChange={(shown) => {
        setOpen(shown);
        if (state.accessRequested) store.set({ accessRequested: false });
      }}
    >
      <PopoverTrigger
        id="workshop-access"
        aria-label={(name ?? "No agent connected") + " · Workshop presence and access"}
        className="shell-presence"
        data-agent-hidden
      >
        {connected ? (
          <PresenceChip
            author="agent"
            name={name ?? connected.actor.id}
            state={connected.status === "idle" ? "ready" : connected.status}
          />
        ) : (
          "No agent connected"
        )}
      </PopoverTrigger>
      <PopoverContent className="shell-menu shell-access" keepMounted data-agent-hidden>
        <PopoverTitle>Workshop access</PopoverTitle>
        {!connected && <p>Connect an agent to share this workshop.</p>}
        {participants
          .filter((p) => p !== connected && p.status !== "offline")
          .map(({ actor, status }) => (
            <PresenceChip
              key={actor.id}
              author="agent"
              name={actor.name ?? actor.id}
              state={status === "idle" ? "ready" : status}
            />
          ))}
        {policy && (
          <SwitchField
            label="Agent edits need your approval"
            checked={!policy.agentDirectEdit}
            disabled={state.inspect?.access.mode !== "writable"}
            onCheckedChange={(approval, details) => {
              if (details.event && session.isTrusted(details.event))
                void editor?.setAgentPolicy(!approval, details.event);
            }}
          />
        )}
        <ActionButton
          disabled={working}
          onClick={(event) => {
            if (session.isTrusted(event.nativeEvent)) void connect();
          }}
        >
          {working ? "Connecting…" : "Connect Claude Code / Codex"}
        </ActionButton>
        {working && <p role="status">Registering Irudd Workshop with installed agents…</p>}
        {result && (
          <div role="status" className="shell-agent-result">
            <p>{result}</p>
            <p>Start a new agent session and ask it to use Irudd Workshop.</p>
          </div>
        )}
        {connected && (
          <ActionButton
            yoursOnly
            onClick={(event) => {
              if (session.isTrusted(event.nativeEvent))
                void editor?.disconnectAgent(connected.actor.id);
            }}
          >
            Disconnect {name}
          </ActionButton>
        )}
        {children}
      </PopoverContent>
    </Popover>
  );
}
