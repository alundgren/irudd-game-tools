import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Textarea } from "@ui-sdk/react/textarea";
import type { SteeringMessage } from "@irudd/workshop/wire";
import { registerComposer, statusText, time } from "../steering.js";
import { ActionButton, SwitchField, ChoiceField } from "../ui/controls.js";
import { useWorkshopWindow } from "../workshop-context.js";
import type { ArtworkController } from "../art.js";
import { failure } from "./context.js";

export function SteeringChat() {
  const { editor, state } = useWorkshopWindow();
  return editor && <ChatMessages controller={editor.artwork} key={state.project?.directory} />;
}

export function newestMessage(previous: SteeringMessage, next: SteeringMessage) {
  const rank = (m: SteeringMessage) =>
    m.closed ? 4 : m.applied ? 3 : m.report ? 2 : m.acknowledged ? 1 : 0;
  const timeOf = (m: SteeringMessage) =>
    Math.max(
      m.closed?.at ?? 0,
      m.applied?.at ?? 0,
      m.review?.decidedAt ?? 0,
      m.report?.at ?? 0,
      m.acknowledged?.at ?? 0,
      m.delivery.receipt?.at ?? 0,
      m.delivery.lastAttemptAt ?? 0,
      m.createdAt,
    );
  return rank(next) > rank(previous) ||
    (rank(next) === rank(previous) && timeOf(next) >= timeOf(previous))
    ? next
    : previous;
}

function mergeMessages(previous: readonly SteeringMessage[], incoming: readonly SteeringMessage[]) {
  const byId = new Map(previous.map((message) => [message.messageId, message]));
  for (const next of incoming) {
    const known = byId.get(next.messageId);
    byId.set(next.messageId, known ? newestMessage(known, next) : next);
  }
  return [...byId.values()].sort((a, b) => b.seq - a.seq).slice(0, 50);
}

function ChatMessages({ controller }: { controller: ArtworkController }) {
  const { api, state, store, session, editor } = useWorkshopWindow();
  const { paired } = useSyncExternalStore(controller.subscribe, controller.read);
  const host = controller.options.host;
  const [active, setActive] = useState("");
  const [log, setLog] = useState<{ agent: string; messages: readonly SteeringMessage[] }>();
  const [note, setNote] = useState("");
  const [draft, setDraft] = useState("");
  const [about, setAbout] = useState(true);
  const [sending, setSending] = useState(false);
  const prompt = useRef<HTMLTextAreaElement>(null);
  const recipient = paired.find(({ agent }) => agent === active) ?? paired[0];

  const recipientId = recipient?.agent;
  const messages = log && log.agent === recipientId ? log.messages : [];
  const accept = useCallback(
    (message: SteeringMessage) => {
      if (!recipientId || message.agent !== recipientId) return;
      setLog((previous) => {
        const list = previous?.agent === recipientId ? previous.messages : [];
        return {
          agent: recipientId,
          messages: mergeMessages(list, [message]),
        };
      });
    },
    [recipientId],
  );

  useEffect(() => {
    if (!recipientId) return;
    let alive = true;
    const unsubscribe = api.onSteer((notice) => {
      if (notice.agent !== recipientId) return;
      void host
        .call("steer.get", { messageId: notice.messageId })
        .then((message) => {
          if (alive) accept(message);
        })
        .catch((error: unknown) => {
          if (alive) setNote(failure(error));
        });
    });
    void host
      .call("steer.list", { agent: recipientId, limit: 50 })
      .then((list) => {
        if (!alive) return;
        setLog((previous) => {
          const known = previous?.agent === recipientId ? previous.messages : [];
          return {
            agent: recipientId,
            messages: mergeMessages(list.messages, known),
          };
        });
      })
      .catch((error: unknown) => {
        if (alive) setNote(failure(error));
      });
    return () => {
      alive = false;
      unsubscribe();
    };
  }, [accept, api, host, recipientId]);

  async function send(text: string, event: Event) {
    const message = text.trim();
    if (
      !message ||
      !recipient?.recipient ||
      recipient.availability.state === "offline" ||
      !session.isTrusted(event) ||
      sending
    )
      return;
    setSending(true);
    setNote("");
    try {
      const documentId = about ? store.read().documentId : undefined;
      const brief = documentId && editor?.variationBrief(message);
      if (brief) {
        await host.call("art.request", {
          agent: recipient.agent,
          requestId: `steer-${crypto.randomUUID()}`,
          brief,
        });
      } else {
        accept(
          await host.call("steer.send", {
            agent: recipient.agent,
            requestId: `steer-${crypto.randomUUID()}`,
            text: message,
            ...(documentId ? { documentId } : {}),
          }),
        );
      }
      setDraft("");
    } catch (error) {
      setNote(failure(error));
    } finally {
      setSending(false);
    }
  }

  useEffect(() =>
    registerComposer((text, event) => {
      if (text) setDraft(text);
      if (event) void send(text, event);
      prompt.current?.focus();
    }),
  );

  const canSend = !!recipient?.recipient && recipient.availability.state !== "offline";
  return (
    <section
      id="steering"
      className="steering"
      aria-label={state.variationChat ? "Variation brief" : "Steering messages"}
    >
      {state.variationChat && <h3>Variation brief</h3>}
      {paired.length || state.variationChat ? (
        <>
          {paired.length > 1 && (
            <ChoiceField
              compact
              label="Agent to steer"
              yoursOnly
              value={recipient?.agent ?? null}
              onChange={setActive}
              items={paired.map(({ agent, name }) => ({ value: agent, label: name ?? agent }))}
            />
          )}
          {recipient && (
            <p className="muted">
              {canSend
                ? `Messages go to ${recipient.name ?? recipient.agent}.`
                : `Waiting for ${recipient.name ?? recipient.agent} to connect.`}
            </p>
          )}
          {!state.refinement && (
            <div className="steer-compose collab-fields" data-agent-hidden>
              <Textarea
                ref={prompt}
                rows={3}
                maxLength={8000}
                aria-label="Steering message"
                value={draft}
                onValueChange={setDraft}
                placeholder={
                  canSend
                    ? `Tell ${recipient?.name ?? recipient?.agent} what to do next`
                    : "Bind a conversation in Workshop access"
                }
              />
              <div className="row-actions">
                <SwitchField
                  label="About this character"
                  checked={!!state.documentId && about}
                  disabled={!state.documentId}
                  reason="Open or create a character first."
                  onCheckedChange={setAbout}
                />
                <ActionButton
                  yoursOnly
                  disabled={!canSend || (!draft.trim() && !sending)}
                  reason={
                    !canSend
                      ? "Connect a paired agent and open a character first."
                      : "Write a message first."
                  }
                  busyLabel="Sending…"
                  onClick={(event) => send(draft, event.nativeEvent)}
                >
                  {recipient
                    ? `Send to ${recipient.name ?? recipient.agent}`
                    : "Send variation brief"}
                </ActionButton>
              </div>
            </div>
          )}
          {!recipient && (
            <ActionButton
              yoursOnly
              onClick={(event) => {
                if (session.isTrusted(event.nativeEvent)) store.set({ accessRequested: true });
              }}
            >
              Pair an agent
            </ActionButton>
          )}
        </>
      ) : (
        <p>Ask Claude Code or Codex to look at the workshop to start a conversation.</p>
      )}
      {note && <p role="status">{note}</p>}
      <ol className="steer-messages">
        {messages
          .filter(
            ({ text }) =>
              !/^(?:Steering references and direction: use art_brief for art-|Art request art-)/.test(
                text,
              ),
          )
          .map((message) => (
            <Message
              key={message.messageId}
              message={message}
              reply={state.inspect?.proposals.find(
                (proposal) =>
                  proposal.id === message.review?.proposalId &&
                  proposal.author.kind === "agent" &&
                  proposal.author.id === message.agent,
              )}
              action={(kind, event) => {
                if (!session.isTrusted(event)) return;
                void host
                  .call(kind === "cancel" ? "steer.cancel" : "steer.retry", {
                    messageId: message.messageId,
                  })
                  .then(accept)
                  .catch((error: unknown) => setNote(failure(error)));
              }}
            />
          ))}
      </ol>
    </section>
  );
}

function Step({
  label,
  done,
  title,
  review = false,
}: {
  label: string;
  done: boolean;
  title?: string;
  review?: boolean;
}) {
  return (
    <span className={`step${done ? " on" : ""}${review ? " review" : ""}`} title={title}>
      {label}
    </span>
  );
}

function Outcome({
  message,
  currentVersion,
}: {
  message: SteeringMessage;
  currentVersion?: number | undefined;
}) {
  const { applied, review } = message;
  if (applied)
    return (
      <Step
        done
        label={`${applied.via === "proposal-accepted" ? "Accepted" : "Applied"} in revision ${applied.revision}`}
        title={`${applied.documentId} · ${applied.requestId}${applied.acceptedBy ? ` · accepted by ${applied.acceptedBy.name ?? applied.acceptedBy.id}` : ""}`}
      />
    );
  if (!review) return <Step label="Applied" done={false} />;
  const label = {
    pending: "Awaiting review",
    discarded: "Discarded",
    superseded: currentVersion
      ? `Revised to v${currentVersion}`
      : `Superseded by v${review.latestVersion}`,
    accepted: `Accepted in revision ${review.acceptedRevision ?? "?"}`,
  }[review.state];
  return (
    <Step
      label={label}
      done={review.state === "accepted"}
      review
      {...(review.decidedBy
        ? { title: `${review.decidedBy.name ?? review.decidedBy.id} at ${time(review.decidedAt)}` }
        : {})}
    />
  );
}

function Message({
  message: m,
  reply,
  action,
}: {
  message: SteeringMessage;
  reply?: { author: { id: string; name?: string }; summary: string; version: number } | undefined;
  action: (kind: "cancel" | "retry", event: Event) => void;
}) {
  const revised = !!(reply && m.review && reply.version > m.review.version);
  const receipt = m.delivery.receipt;
  const inbox = m.route.transport === "inbox" || m.delivery.state === "inbox-only";
  const open = !m.acknowledged && !m.closed && !m.applied;
  const retry =
    open &&
    (m.delivery.state === "unknown" ||
      m.delivery.state === "failed" ||
      (m.delivery.state === "pending" && m.delivery.attempts > 0));
  return (
    <li data-message={m.messageId} data-status={m.status} data-author="person">
      <p className="steer-head">
        <span className={`badge status-${m.status}`}>
          {revised && m.status === "proposal-superseded" ? "Draft revised" : statusText[m.status]}
        </span>{" "}
        {time(m.createdAt)}
      </p>
      <p className="steer-text">{m.text}</p>
      {reply && (
        <p data-author="agent">
          {reply.author.name ?? reply.author.id} {revised ? "revised" : "drafted"}: {reply.summary}
        </p>
      )}
      <p className="muted">{inbox ? `Waiting in ${m.agent}’s inbox.` : `Sent to ${m.agent}.`}</p>
      <details className="muted">
        <summary>Message details</summary>
        <p>{[m.messageId, m.documentId, m.review?.proposalId].filter(Boolean).join(" · ")}</p>
      </details>
      <div className="steer-track">
        {inbox ? (
          <Step label="In inbox" done />
        ) : (
          <Step
            label="Host accepted"
            done={!!receipt || m.delivery.state === "accepted"}
            {...(receipt
              ? {
                  title: `${receipt.via ?? receipt.transport} · ${receipt.hostMessageId ?? ""} at ${time(receipt.at)}`,
                }
              : {})}
          />
        )}
        <Step
          label="Agent acknowledged"
          done={!!m.acknowledged}
          {...(m.acknowledged
            ? {
                title: `${m.acknowledged.agent} · ${m.acknowledged.pairingId} at ${time(m.acknowledged.at)}`,
              }
            : {})}
        />
        <Outcome message={m} currentVersion={reply?.version} />
      </div>
      {m.status === "queued" && (
        <p className="muted">
          {m.delivery.nextAttemptAt
            ? `Route offline. Trying again at ${time(m.delivery.nextAttemptAt)}.`
            : "Waiting for its turn or its route."}
        </p>
      )}
      {m.status === "delivery-unknown" && (
        <p className="muted">Check the conversation before retrying.</p>
      )}
      {m.delivery.detail && <p className="muted">{m.delivery.detail}</p>}
      {m.closed && <p className="muted">{m.closed.detail}</p>}
      {open && (
        <div className="row-actions">
          <ActionButton tier={3} yoursOnly onClick={(event) => action("cancel", event.nativeEvent)}>
            Cancel message
          </ActionButton>
          {retry && (
            <ActionButton
              tier={3}
              yoursOnly
              onClick={(event) => action("retry", event.nativeEvent)}
            >
              Retry delivery
            </ActionButton>
          )}
        </div>
      )}
    </li>
  );
}
