import { useEffect, useRef, useState } from "react";
import type { CharacterDocument } from "@irudd/document";
import type { PreparedEdit } from "./action-feedback.js";
import { ActionButton, type ActionButtonProps } from "./ui/controls.js";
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
  title,
  disabled,
  ...props
}: ActionButtonProps & {
  editor?: EditPreview | null | undefined;
  character?: CharacterDocument | undefined;
  prepare?: (() => PreparedEdit | undefined) | undefined;
  run: (event: Event, edit?: PreparedEdit) => unknown;
}) {
  const source = useRef(Symbol("edit preview"));
  const outlined = useRef(false);
  const active = useRef({ pointer: false, focus: false });
  const [preview, setPreview] = useState<{
    prepared: PreparedEdit;
    character: typeof character;
    unchanged: boolean;
  }>();
  const current = preview?.character === character ? preview : undefined;

  useEffect(() => {
    const owner = source.current;
    return () => {
      if (outlined.current) editor?.viewport.previewAffectedParts([], owner);
      outlined.current = false;
    };
  }, [editor, character]);

  function update(kind: "pointer" | "focus", held: boolean) {
    const before = active.current.pointer || active.current.focus;
    active.current[kind] = held;
    const after = active.current.pointer || active.current.focus;
    if (!editor || before === after) return;
    if (!after) {
      if (outlined.current) editor.viewport.previewAffectedParts([], source.current);
      outlined.current = false;
      setPreview(undefined);
    } else if (!disabled && prepare) {
      try {
        const prepared = prepare();
        const predicted = prepared && editor.predictEdit(prepared.command);
        if (prepared && predicted) {
          if (predicted.parts.length) {
            editor.viewport.previewAffectedParts(predicted.parts, source.current);
            outlined.current = true;
          }
          setPreview({ prepared, character, unchanged: predicted.unchanged });
        }
      } catch {
        setPreview(undefined);
      }
    }
  }

  return (
    <ActionButton
      {...props}
      disabled={disabled || current?.unchanged === true}
      title={current?.unchanged ? "No changes to apply" : title}
      onPointerEnter={() => update("pointer", true)}
      onPointerLeave={() => update("pointer", false)}
      onFocus={() => update("focus", true)}
      onBlur={() => update("focus", false)}
      onClick={(event) => {
        if (outlined.current) editor?.viewport.previewAffectedParts([], source.current);
        outlined.current = false;
        setPreview(undefined);
        return run(event.nativeEvent, current?.prepared);
      }}
    />
  );
}
