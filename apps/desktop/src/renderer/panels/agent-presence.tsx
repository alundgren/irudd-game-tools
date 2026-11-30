import { useEffect, useRef, useState, type ReactNode } from "react";
import type { AgentRegistrationAction, AgentRegistrationStatus } from "../../shared/api.js";
import { useWorkshopWindow } from "../workshop-context.js";
import type { WindowState } from "../window-state.js";
import { ActionButton, MenuButton, SwitchField } from "../ui/controls.js";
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
  const [working, setWorking] = useState<AgentRegistrationAction>();
  const [result, setResult] = useState<{
    action: AgentRegistrationAction;
    status: AgentRegistrationStatus;
  }>();
  const name = connected?.actor.name ?? connected?.actor.id;
  const policy = state.inspect?.policy;

  const shown = open || !!state.accessRequested;
  const request = useRef(0);
  async function run(action: AgentRegistrationAction) {
    const id = ++request.current;
    setWorking(action);
    try {
      const status = await api.agentRegistration(action);
      if (id === request.current) setResult({ action, status });
    } catch (error) {
      if (id === request.current)
        setResult({ action, status: { clients: [], message: failure(error) } });
    } finally {
      if (id === request.current) setWorking(undefined);
    }
  }

  useEffect(() => {
    if (!shown) return;
    const action = "status";
    const id = ++request.current;
    void api.agentRegistration(action).then(
      (status) => {
        if (id === request.current) setResult({ action, status });
      },
      (error: unknown) => {
        if (id === request.current)
          setResult({ action, status: { clients: [], message: failure(error) } });
      },
    );
  }, [api, shown]);

  const status = result?.status;
  const successfulSetup =
    (result?.action === "connect" || result?.action === "restore") &&
    status?.clients.some((client) => client.status === "set-up" && client.matchesLauncher);
  const canRemove = status?.clients.some((client) => client.status === "set-up");
  const operationLabels = {
    status: "Reading registration status…",
    connect: "Setting up installed clients…",
    disconnect: "Removing registration…",
    restore: "Restoring the installed launcher…",
  };
  const statusLabels = {
    "set-up": "set up ✓",
    "not-set-up": "not set up",
    "not-installed": "not installed",
    other: "another server is registered",
    error: "could not check or update",
  };

  return (
    <MenuButton
      id="workshop-access"
      label={(name ?? "No agent connected") + " · Workshop presence and access"}
      className="shell-presence"
      contentClassName="shell-menu shell-access"
      popupTitle="Workshop access"
      scrollBody
      trigger={{ "data-workshop-presence-trigger": true }}
      hiddenFromAgent
      keepMounted
      closeOnAction={false}
      open={shown}
      onOpenChange={(shown) => {
        setOpen(shown);
        if (!shown) {
          request.current++;
          setWorking(undefined);
          setResult(undefined);
        }
        if (state.accessRequested) store.set({ accessRequested: false });
      }}
      text={
        connected ? (
          <PresenceChip
            author="agent"
            name={name ?? connected.actor.id}
            state={connected.status === "idle" ? "ready" : connected.status}
          />
        ) : (
          "No agent connected"
        )
      }
    >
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
          reason="Open a character with edit access first."
          onCheckedChange={(approval, details) => {
            if (details.event && session.isTrusted(details.event))
              void editor?.setAgentPolicy(!approval, details.event);
          }}
        />
      )}
      <div role="status" className="shell-agent-result">
        {shown && (working || !status) && <p>{operationLabels[working ?? "status"]}</p>}
        {status && (
          <>
            <p>
              {status.clients
                .map(({ client, status }) => `${client}: ${statusLabels[status]}`)
                .join(" · ")}
            </p>
            {status.clients.map(
              ({ client, message }) =>
                message && (
                  <p key={client}>
                    {client} · {message}
                  </p>
                ),
            )}
            {status.message && <p>{status.message}</p>}
            {status.launcher && result.action !== "status" && result.action !== "disconnect" && (
              <p className="shell-agent-launcher">
                {status.launcher.kind === "checkout" ? "This checkout" : "Installed launcher"} ·{" "}
                {status.launcher.path}
              </p>
            )}
            {successfulSetup && <p>Start a new agent session and ask it to use Irudd Workshop.</p>}
          </>
        )}
      </div>
      <ActionButton
        disabled={!status || !!working}
        reason={
          working
            ? "Wait for the connection check to finish."
            : "Wait for connection status to load."
        }
        onClick={(event) => {
          if (session.isTrusted(event.nativeEvent)) void run("connect");
        }}
      >
        Connect Claude Code / Codex
      </ActionButton>
      {canRemove && (
        <ActionButton
          disabled={!status || !!working}
          reason={
            working
              ? "Wait for the connection check to finish."
              : "Wait for connection status to load."
          }
          onClick={(event) => {
            if (session.isTrusted(event.nativeEvent)) void run("disconnect");
          }}
        >
          Remove from Claude Code / Codex
        </ActionButton>
      )}
      {status?.launcher?.kind === "checkout" && status.installed && (
        <ActionButton
          disabled={!status || !!working}
          reason={
            working
              ? "Wait for the connection check to finish."
              : "Wait for connection status to load."
          }
          onClick={(event) => {
            if (session.isTrusted(event.nativeEvent)) void run("restore");
          }}
        >
          Restore installed launcher
        </ActionButton>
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
    </MenuButton>
  );
}
