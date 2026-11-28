import { useState } from "react";
import { useActField } from "./act-field.js";
import {
  isJsonObject,
  isJsonArray,
  jsonEqual,
  outfitWardrobe,
  outfitLayers,
  type CharacterDocument,
  type Json,
  type Proposal,
} from "@irudd/document";
import { wornOutfit } from "@irudd/character";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "@ui-sdk/react/collapsible";
import { ActionButton, TextField } from "./ui/controls.js";
import type { DocumentCommit, WindowSession } from "./window-session.js";
import type { WindowStore } from "./window-state.js";

function valueText(value: Json | undefined): string {
  if (value === undefined) return "—";
  const text = typeof value === "string" ? value : JSON.stringify(value);
  return text.length > 280 ? `${text.slice(0, 277)}…` : text;
}

function record(value: Json | undefined): Readonly<Record<string, Json>> | undefined {
  return isJsonObject(value) ? value : undefined;
}

function fieldName(name: string): string {
  const words = name.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[-_]/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function readableChanges(draft: Proposal, document: CharacterDocument | undefined) {
  const rows: { label: string; before: Json | undefined; after: Json | undefined }[] = [];
  function compare(label: string, before: Json | undefined, after: Json | undefined) {
    if (jsonEqual(before ?? null, after ?? null)) return;
    const left = record(before),
      right = record(after);
    if (left || right) {
      for (const key of new Set([...Object.keys(left ?? {}), ...Object.keys(right ?? {})]))
        compare(label ? `${label} · ${fieldName(key)}` : fieldName(key), left?.[key], right?.[key]);
    } else if (isJsonArray(before) || isJsonArray(after)) {
      if (
        isJsonArray(before) &&
        isJsonArray(after) &&
        before.length === after.length &&
        before.length <= 12
      ) {
        for (let i = 0; i < before.length; i++) compare(`${label} ${i + 1}`, before[i], after[i]);
        return;
      }
      rows.push({
        label,
        before: isJsonArray(before) ? `${before.length} entries` : before,
        after: isJsonArray(after) ? `${after.length} updated entries` : after,
      });
    } else rows.push({ label, before, after });
  }
  const outfit = draft.changes.find(
    ({ path }) => path[0] === "features" && path[1] === outfitWardrobe.id,
  );
  if (outfit)
    compare(
      "Base outfit",
      document ? wornOutfit(document) : record(outfit.before)?.["outfit"],
      record(outfit.after)?.["outfit"],
    );
  for (const { path, before, after } of draft.changes) {
    if (path.length === 1 && path[0] === "label") compare("Character name", before, after);
    if (path[0] === "parts" && path[2] === "label") compare("Part name", before, after);
    if (path[0] === "generation") {
      const left = record(record(before)?.["params"]),
        right = record(record(after)?.["params"]);
      for (const key of new Set([...Object.keys(left ?? {}), ...Object.keys(right ?? {})])) {
        if (key === "outfit" && outfit) continue;
        compare(key === "outfit" ? "Base outfit" : fieldName(key), left?.[key], right?.[key]);
      }
    }
    if (path[0] === "parts" && path.length === 2) {
      const name = record(after)?.["label"] ?? record(before)?.["label"];
      if (typeof name === "string")
        compare(
          name,
          before === undefined ? "Absent" : "Present",
          after === undefined ? "Absent" : "Present",
        );
    }
    const feature =
      path[0] === "features"
        ? path[1]
        : path[0] === "parts" && path[2] === "features"
          ? path[3]
          : undefined;
    if (
      feature &&
      feature !== outfitWardrobe.id &&
      feature !== outfitLayers.id &&
      /^(creature|human|figure|outfit)\./.test(feature)
    ) {
      const part =
        path[0] === "parts" ? document?.parts.find(({ id }) => id === path[1])?.label : undefined;
      const label = fieldName(feature.slice(feature.indexOf(".") + 1));
      compare(part ? `${part} · ${label}` : label, before, after);
    }
    if (path[0] === "features" && path[1] === outfitLayers.id) {
      const left = record(record(before)?.["layers"]),
        right = record(record(after)?.["layers"]);
      for (const key of new Set([...Object.keys(left ?? {}), ...Object.keys(right ?? {})])) {
        const part = document?.parts.find(({ id }) => id === key);
        const a = record(left?.[key]),
          b = record(right?.[key]);
        const visibility = (show: Json | undefined) =>
          show === true ? "Show" : show === false ? "Hide" : "Follow outfit";
        compare(
          `${part?.label ?? "Layer"} · Visibility`,
          visibility(a?.["show"]),
          visibility(b?.["show"]),
        );
        compare(`${part?.label ?? "Layer"} · Overdye`, a?.["dye"] ?? "None", b?.["dye"] ?? "None");
        compare(`${part?.label ?? "Layer"} · Order`, a?.["order"] ?? 0, b?.["order"] ?? 0);
      }
    }
  }
  return rows;
}

export function DraftChanges({
  draft,
  document,
}: {
  draft: Proposal;
  document: CharacterDocument | undefined;
}) {
  const generated = draft.changes.some(({ path }) => path[0] === "generation");
  const readable = readableChanges(draft, document);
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
        const subject = partId ? [part?.label ?? "Part", ...path.slice(2)] : path;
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
      <h3>Draft · {draft.summary}</h3>
      {readable.length > 0 && (
        <dl>
          {readable.slice(0, 8).map(({ label, before, after }) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>
                <span>{valueText(before)}</span> <span aria-label="to">→</span>{" "}
                <output>{valueText(after)}</output>
              </dd>
            </div>
          ))}
        </dl>
      )}
      {[...groups].map(([label, parts]) => (
        <p key={label}>
          {label}: {parts.size} {parts.size === 1 ? "part" : "parts"}
        </p>
      ))}
      <Collapsible>
        <CollapsibleTrigger>Change details</CollapsibleTrigger>
        <CollapsiblePanel>{details}</CollapsiblePanel>
      </Collapsible>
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
