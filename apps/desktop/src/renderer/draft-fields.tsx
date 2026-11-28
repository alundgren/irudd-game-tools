import { useEffect, useState } from "react";
import { Euler, Quaternion } from "three";
import { useActField } from "./act-field.js";
import type { CharacterDocument, Json, Proposal } from "@irudd/document";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "@ui-sdk/react/collapsible";
import { ActionButton, TextField } from "./ui/controls.js";
import type { DocumentCommit, WindowSession } from "./window-session.js";
import { activeDraft, type WindowStore } from "./window-state.js";
import { useWorkshopWindow } from "./workshop-context.js";

export function VisibleDraftChanges() {
  const { state, editor } = useWorkshopWindow();
  const draft = activeDraft(state);
  const ghost = state.draftGhost;
  const [earlier, setEarlier] = useState<{ choice: NonNullable<typeof ghost>; draft: Proposal }>();
  const needsEarlier = !!ghost && ghost.proposalId === draft?.id && ghost.version !== draft.version;
  useEffect(() => {
    if (!needsEarlier || !ghost || !editor) return;
    let current = true;
    void editor.proposals
      .read(ghost.proposalId, ghost.version)
      .then(({ proposal }) => {
        if (current) setEarlier({ choice: ghost, draft: proposal });
      })
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [editor, ghost, needsEarlier, state.inspect?.revision]);
  const visible = needsEarlier ? (earlier?.choice === ghost ? earlier?.draft : undefined) : draft;
  return visible && <DraftChanges draft={visible} document={state.document} />;
}

function fieldsForValue(
  property: string | undefined,
  before: Json | undefined,
  after: Json | undefined,
) {
  if (
    !Array.isArray(before) ||
    !Array.isArray(after) ||
    !before.every((value) => typeof value === "number") ||
    !after.every((value) => typeof value === "number")
  )
    return [];
  const rotation = property === "rotation";
  const convert = (value: number[]) => {
    const [x, y, z, w] = value;
    if (!rotation || x === undefined || y === undefined || z === undefined || w === undefined)
      return value;
    const euler = new Euler().setFromQuaternion(new Quaternion(x, y, z, w), "XYZ");
    return [euler.x, euler.y, euler.z].map((angle) => (angle * 180) / Math.PI);
  };
  const old = convert(before);
  const next = convert(after);
  if (old.length !== 3 || next.length !== 3) return [];
  const label = rotation
    ? "Turn"
    : property === "position"
      ? "Position"
      : property === "size"
        ? "Size"
        : (property ?? "Value");
  const format = (value: number) =>
    `${Number(value.toFixed(rotation ? 1 : 3))}${rotation ? "°" : ""}`;
  return ["X", "Y", "Z"].flatMap((axis, index) => {
    const a = old[index];
    const b = next[index];
    return a !== undefined && b !== undefined && a !== b
      ? [{ label: `${label} ${axis}`, before: format(a), after: format(b) }]
      : [];
  });
}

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
  const generated = draft.changes.some(({ path }) => path[0] === "generation");
  const groups = new Map<string, Set<string>>();
  if (generated) {
    for (const { path, before, after } of draft.changes) {
      const [kind, key, property] = path;
      if (kind !== "parts" || !key) continue;
      const label =
        property === "color"
          ? "Colours"
          : property && ["size", "position", "rotation"].includes(property)
            ? "Body proportions"
            : before === undefined && !property
              ? "Added"
              : after === undefined && !property
                ? "Removed"
                : "Part details";
      const parts = groups.get(label) ?? new Set();
      parts.add(key);
      groups.set(label, parts);
    }
  }
  const details = (
    <dl>
      {draft.changes.map(({ path, before, after }) => {
        const partId = path[0] === "parts" ? path[1] : undefined;
        const part = document?.parts.find(({ id }) => id === partId);
        const partName = part?.label.replace(/_/g, " ") ?? "Part";
        const subject = partId ? [partName, ...path.slice(2)] : path;
        const vector = fieldsForValue(path[2], before, after);
        if (vector.length)
          return vector.map((field) => (
            <div key={JSON.stringify([path, field.label])}>
              <dt>
                {partId ? `${partName} · ` : ""}
                {field.label}
              </dt>
              <dd>
                <span>{field.before}</span> <span aria-label="to">→</span>{" "}
                <output>{field.after}</output>
              </dd>
            </div>
          ));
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
  );
  return (
    <section className="shell-draft-changes" aria-label="Draft changes" data-state="draft">
      <h3>
        {generated
          ? "Draft · Character generator"
          : `Draft · ${draft.changes.length} ${draft.changes.length === 1 ? "change" : "changes"}`}
      </h3>
      {generated ? (
        <>
          {[...groups].map(([label, parts]) => (
            <p key={label}>
              {label}: {parts.size} {parts.size === 1 ? "part" : "parts"}
            </p>
          ))}
          <Collapsible>
            <CollapsibleTrigger>Change details</CollapsibleTrigger>
            <CollapsiblePanel>{details}</CollapsiblePanel>
          </Collapsible>
        </>
      ) : (
        details
      )}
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
        onValueChange={(next, details) => {
          if (details.source === "agent") {
            if (field.preview(next, details))
              void rename(next, (change) => session.runDraftValue(change, details));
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
