import { useEffect, useRef, useState } from "react";
import type { DesktopApi, UpdateAction, UpdateStatus } from "../shared/api.js";
import { ActionButton } from "./ui/controls.js";
import { MessageBar } from "./ui/feedback.js";
import type { WindowSession } from "./window-session.js";
import { failure } from "./panels/context.js";

export type WorkshopUpdate = ReturnType<typeof useWorkshopUpdates>;

export function useWorkshopUpdates(api: Pick<DesktopApi, "onUpdate" | "update">) {
  const [status, setStatus] = useState<UpdateStatus>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ action: UpdateAction; message: string }>();
  const notifications = useRef(0);
  const acting = useRef(false);
  useEffect(() => {
    let active = true;
    let notified = false;
    const unsubscribe = api.onUpdate((next) => {
      notified = true;
      notifications.current++;
      setStatus(next);
      setError(undefined);
    });
    void api
      .update("status")
      .then((next) => {
        if (active && !notified) setStatus(next);
      })
      .catch((error: unknown) => {
        if (active && !notified) setError({ action: "status", message: failure(error) });
      });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [api]);

  function act(action: UpdateAction) {
    if (acting.current) return;
    if (
      action === "rollback" &&
      !window.confirm("Reopen on the previous version? The project stays open.")
    )
      return;
    const before = notifications.current;
    acting.current = true;
    setBusy(true);
    setError(undefined);
    void api
      .update(action)
      .then((next) => {
        if (notifications.current === before) setStatus(next);
      })
      .catch((error: unknown) => setError({ action, message: failure(error) }))
      .finally(() => {
        acting.current = false;
        setBusy(false);
      });
  }
  const attention =
    error || status?.phase === "error" ? "error" : status?.phase === "ready" ? "ready" : undefined;
  const failedRollback = error
    ? error.action === "rollback"
    : status?.phase === "error" && status.failedAction === "rollback";
  return { status, busy, error: error?.message, attention, failedRollback, act };
}

type UpdateProps = { update: WorkshopUpdate; session: Pick<WindowSession, "isTrusted"> };
const updateBusyReason = "An update action is running.";

export function WorkshopUpdates({ update, session }: UpdateProps) {
  const { status, busy, error, act } = update;

  const building = status?.phase === "building" || status?.phase === "checking";
  const primary: { action: UpdateAction; label: string } = building
    ? { action: "cancel", label: "Cancel update" }
    : status?.phase === "ready"
      ? { action: "restart", label: "Restart to update" }
      : {
          action: "check",
          label:
            update.attention === "error" && !update.failedRollback
              ? "Retry update"
              : "Check for updates",
        };
  return (
    <section id="update" data-agent-hidden data-phase={status?.phase}>
      <p role="status" title={status?.output}>
        {error || status?.message}
      </p>
      {status && status.phase !== "unmanaged" && (
        <ActionButton
          tier={3}
          yoursOnly
          disabled={busy}
          reason={updateBusyReason}
          title={busy ? updateBusyReason : undefined}
          onClick={(event) => {
            if (session.isTrusted(event.nativeEvent)) act(primary.action);
          }}
        >
          {primary.label}
        </ActionButton>
      )}
      {status?.phase === "ready" && (
        <ActionButton
          tier={3}
          yoursOnly
          disabled={busy}
          reason={updateBusyReason}
          title={busy ? updateBusyReason : undefined}
          onClick={(event) => {
            if (session.isTrusted(event.nativeEvent)) act("cancel");
          }}
        >
          Cancel update
        </ActionButton>
      )}
      {status?.previous && !building && (
        <ActionButton
          tier={3}
          yoursOnly
          disabled={busy}
          reason={updateBusyReason}
          title={busy ? updateBusyReason : undefined}
          onClick={(event) => {
            if (session.isTrusted(event.nativeEvent)) act("rollback");
          }}
        >
          Previous version
        </ActionButton>
      )}
    </section>
  );
}

export function WorkshopUpdateMessage({ update, session }: UpdateProps) {
  const { attention, status, error, busy, failedRollback, act } = update;
  if (!attention) return null;
  const ready = attention === "ready";
  const title = ready
    ? "Version ready"
    : failedRollback
      ? "Version switch failed"
      : "Update failed";
  const action = ready ? "restart" : failedRollback ? "rollback" : "check";
  return (
    <section className="shell-update-message" aria-label={title} data-agent-hidden>
      <MessageBar
        tone={ready ? "update" : "error"}
        title={title}
        message={error || status?.message}
        action={
          <ActionButton
            yoursOnly
            disabled={busy}
            reason={updateBusyReason}
            title={busy ? updateBusyReason : undefined}
            onClick={(event) => {
              if (session.isTrusted(event.nativeEvent)) act(action);
            }}
          >
            {ready ? "Restart" : failedRollback ? "Retry previous version" : "Retry"}
          </ActionButton>
        }
      />
    </section>
  );
}
