import { useEffect, useState } from "react";
import type { UpdateAction, UpdateStatus } from "../shared/api.js";
import { ActionButton } from "./ui/controls.js";
import { useWorkshopWindow } from "./workshop-context.js";
import { failure } from "./panels/context.js";

export function useWorkshopUpdates(api: import("../shared/api.js").DesktopApi) {
  const [status, setStatus] = useState<UpdateStatus>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    const unsubscribe = api.onUpdate(setStatus);
    void api
      .update("status")
      .then((next) => {
        if (active) setStatus(next);
      })
      .catch((error: unknown) => {
        if (active) setError(failure(error));
      });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [api]);

  function act(action: UpdateAction) {
    if (busy) return;
    if (
      action === "rollback" &&
      !window.confirm("Reopen on the previous version? The project stays open.")
    )
      return;
    setBusy(true);
    setError("");
    void api
      .update(action)
      .then(setStatus)
      .catch((error: unknown) => setError(failure(error)))
      .finally(() => setBusy(false));
  }
  return { status, busy, error, act };
}

export function WorkshopUpdates({ update }: { update: ReturnType<typeof useWorkshopUpdates> }) {
  const { session } = useWorkshopWindow();
  const { status, busy, error, act } = update;

  const building = status?.phase === "building" || status?.phase === "checking";
  const primary: { action: UpdateAction; label: string } = building
    ? { action: "cancel", label: "Cancel update" }
    : status?.phase === "ready"
      ? { action: "restart", label: "Restart to update" }
      : {
          action: "check",
          label: status?.phase === "error" ? "Retry update" : "Check for updates",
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
          onClick={(event) => {
            if (session.isTrusted(event.nativeEvent)) act(primary.action);
          }}
        >
          {primary.label}
        </ActionButton>
      )}
      {status?.previous && !building && (
        <ActionButton
          tier={3}
          yoursOnly
          disabled={busy}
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
