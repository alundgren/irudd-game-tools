import { useEffect, useRef, useState, type ComponentProps } from "react";
import type { CharacterDocument } from "@irudd/document";
import type { PreparedEdit } from "./action-feedback.js";
import { ActionButton, SplitButton, type ActionButtonProps } from "./ui/controls.js";

export type EditButtonSplit = Omit<ComponentProps<typeof SplitButton>, "action">;
export interface EditPreview {
  predictEdit(
    command: Record<string, unknown>,
  ): { unchanged: boolean; parts: readonly string[] } | undefined;
  viewport: { previewAffectedParts(ids: readonly string[], source: symbol): void };
}

export function EditButton({
  prepare,
  run,
  editor,
  character,
  previewLabel,
  previewVersion,
  title,
  disabled,
  reason,
  split,
  ...props
}: ActionButtonProps & {
  editor?: EditPreview | null | undefined;
  character?: CharacterDocument | undefined;
  previewLabel?: string | undefined;
  previewVersion?: number | undefined;
  prepare?: (() => PreparedEdit | undefined) | undefined;
  run: (event: Event, edit?: PreparedEdit) => unknown;
  split?: EditButtonSplit | undefined;
}) {
  const source = useRef(Symbol("edit preview"));
  const outlined = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const active = useRef({ pointer: false, focus: false });
  const [preview, setPreview] = useState<{
    prepared: PreparedEdit;
    character: typeof character;
    version: typeof previewVersion;
    unchanged: boolean;
    label: string | undefined;
  }>();
  const current =
    preview?.character === character && preview?.version === previewVersion ? preview : undefined;

  useEffect(() => {
    const owner = source.current;
    return () => {
      clearTimeout(timer.current);
      if (outlined.current) editor?.viewport.previewAffectedParts([], owner);
      outlined.current = false;
    };
  }, [editor, character, previewVersion]);

  function update(kind: "pointer" | "focus", held: boolean) {
    const before = active.current.pointer || active.current.focus;
    active.current[kind] = held;
    const after = active.current.pointer || active.current.focus;
    if (!editor || before === after) return;
    if (!after) {
      clearTimeout(timer.current);
      if (outlined.current) editor.viewport.previewAffectedParts([], source.current);
      outlined.current = false;
      setPreview(undefined);
    } else if (!disabled && prepare) {
      timer.current = setTimeout(() => {
        try {
          const prepared = prepare();
          const predicted = prepared && editor.predictEdit(prepared.command);
          if (!prepared || !predicted) return;
          const whole = prepared.summary === "Shuffle whole creature";
          const ids = new Set(predicted.parts);
          const names =
            character?.parts.filter(({ id }) => ids.has(id)).map(({ label }) => label) ?? [];
          const visibleNames = names.slice(0, 5);
          if (names.length > visibleNames.length)
            visibleNames.push(`+${names.length - visibleNames.length} more`);
          if (!whole && predicted.parts.length) {
            editor.viewport.previewAffectedParts(predicted.parts, source.current);
            outlined.current = true;
          }
          setPreview({
            prepared,
            character,
            version: previewVersion,
            unchanged: predicted.unchanged,
            label: whole
              ? "Whole body"
              : visibleNames.length
                ? `${previewLabel ?? "Will change"}: ${visibleNames.join(", ")}`
                : undefined,
          });
        } catch {
          setPreview(undefined);
        }
      }, 80);
    }
  }

  const action: ActionButtonProps & { "data-workshop-edit-preview"?: string | undefined } = {
    ...props,
    ...(prepare && !props.busyLabel ? { busyLabel: "Applying…" } : {}),
    disabled: disabled || current?.unchanged === true,
    reason: reason ?? (disabled || current?.unchanged ? "Change an edit value first." : undefined),
    title: current?.label ?? title,
    "data-workshop-edit-preview": current?.label ? "" : undefined,
    onPointerEnter: () => update("pointer", true),
    onPointerLeave: () => update("pointer", false),
    onFocus: () => update("focus", true),
    onBlur: () => update("focus", false),
    onClick: (event, details) => {
      if (details.source === "agent") return run(event.nativeEvent);
      clearTimeout(timer.current);
      if (outlined.current) editor?.viewport.previewAffectedParts([], source.current);
      outlined.current = false;
      setPreview(undefined);
      return run(event.nativeEvent, current?.prepared);
    },
  };
  return split ? <SplitButton {...split} action={action} /> : <ActionButton {...action} />;
}
