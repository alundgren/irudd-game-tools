import { useState } from "react";
import type { CharacterDocument, Json, Proposal } from "@irudd/document";
import { ActionButton, TextField } from "./ui/controls.js";
import type { DocumentCommit, WindowSession } from "./window-session.js";
import type { WindowStore } from "./window-state.js";

function valueText(value: Json | undefined): string {
  if (value === undefined) return "—";
  const text = typeof value === "string" ? value : JSON.stringify(value);
  return text.length > 280 ? `${text.slice(0, 277)}…` : text;
}

export function DraftChanges({
  draft,
  document,
}: {
  draft: Proposal;
  document: CharacterDocument | undefined;
}) {
  return (
    <section className="shell-draft-changes" aria-label="Draft changes" data-state="draft">
      <h3>
        Draft · {draft.changes.length} {draft.changes.length === 1 ? "change" : "changes"}
      </h3>
      <dl>
        {draft.changes.map(({ path, before, after }) => {
          const partId = path[0] === "parts" ? path[1] : undefined;
          const part = document?.parts.find(({ id }) => id === partId);
          const subject = partId ? [part?.label ?? partId, ...path.slice(2)] : path;
          return (
            <div key={JSON.stringify(path)}>
              <dt>{subject.join(" · ")}</dt>
              <dd>
                <span>{valueText(before)}</span> <span aria-label="to">→</span>{" "}
                <output>{valueText(after)}</output>
              </dd>
            </div>
          );
        })}
      </dl>
    </section>
  );
}

export function NameEdit({
  label,
  partId,
  disabled,
  pending,
  session,
  store,
}: {
  label: string;
  partId: string | undefined;
  disabled: boolean;
  pending: boolean;
  session: WindowSession;
  store: WindowStore;
}) {
  const [value, setValue] = useState(label);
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
    <div className="shell-name-edit">
      <TextField
        label={partId ? "Selected part name" : "Character name"}
        value={value}
        maxLength={120}
        disabled={disabled}
        onValueChange={(next, details) => {
          if (details.source === "agent") {
            if (!next.trim() || next.trim() === label) details.cancel();
            else void rename(next, (change) => session.runDraftValue(change, details));
          } else if (session.isTrusted(details.event)) {
            setValue(next);
          } else {
            details.cancel();
          }
        }}
      />
      <ActionButton
        tier={3}
        disabled={disabled || pending || !value.trim() || value.trim() === label}
        onClick={(event) => {
          if (!pending && session.isTrusted(event.nativeEvent))
            void rename(value, (change) => session.runEdit(change, { event: event.nativeEvent }));
        }}
      >
        Apply name
      </ActionButton>
    </div>
  );
}
