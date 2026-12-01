import { useState } from "react";
import { useActField } from "./act-field.js";
import { disabledWith, ActionButton, TextField } from "./ui/controls.js";
import type { DocumentCommit, WindowSession } from "./window-session.js";
import type { WindowStore } from "./window-state.js";

export function NameEdit({
  label,
  partId,
  disabled,
  session,
  store,
}: {
  label: string;
  partId: string | undefined;
  disabled: boolean;
  session: WindowSession;
  store: WindowStore;
}) {
  const [value, setValue] = useState(label);
  const name = value.trim();
  const accessReason = disabled ? "Open a writable character to rename it." : undefined;
  const reason =
    accessReason ??
    (!name ? "Enter a name." : name === label ? "Enter a different name." : undefined);
  const field = useActField(session, value);
  const rename = (
    next: string,
    run: (change: (commit: DocumentCommit) => Promise<boolean>) => Promise<unknown>,
  ) => {
    const name = next.trim();
    if (!name || name === label) return;
    const summary = partId ? "Rename part" : "Rename character";
    return run((commit) =>
      commit(
        {
          type: "edit",
          summary,
          ops: [
            partId
              ? { op: "part.rename", part: partId, label: name }
              : { op: "document.label", label: name },
          ],
        },
        summary,
      ),
    ).catch((error: unknown) =>
      store.set({ status: error instanceof Error ? error.message : String(error) }),
    );
  };
  return (
    <div className="shell-name-edit" data-state={field.drafting ? "draft" : undefined}>
      <TextField
        label={partId ? "Selected part name" : "Character name"}
        value={field.value}
        maxLength={120}
        disabled={disabled}
        reason={accessReason ?? "Finish the edit in progress."}
        onValueChange={(next, details) => {
          if (details.source === "agent") {
            if (field.preview(next, details))
              void rename(next, (change) => session.runAgentValue(change, details));
          } else if (session.isTrusted(details.event)) {
            setValue(next);
          } else {
            details.cancel();
          }
        }}
      />
      <ActionButton
        tier={3}
        {...disabledWith(reason)}
        onClick={(event) => {
          if (session.allows(event.nativeEvent))
            void rename(value, (change) => session.runEdit(change, { event: event.nativeEvent }));
        }}
      >
        Apply name
      </ActionButton>
    </div>
  );
}
