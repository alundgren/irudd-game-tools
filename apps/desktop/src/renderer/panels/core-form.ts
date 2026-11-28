import { useReducer, useRef, useState } from "react";
import type { PreparedEdit } from "../action-feedback.js";
import { useCoreEdit } from "./core-edit.js";
import { useWorkshopWindow } from "../workshop-context.js";
import { makeFields, type Edit, type Fields, type FormValues } from "./core-form-model.js";

export function useCoreForm(
  select: (part: string | null) => void,
  scope: string,
  creature = false,
) {
  const [memory, setMemory] = useState<{ scope: string; values: FormValues }>(() => ({
    scope,
    values: new Map(),
  }));
  if (memory.scope !== scope) setMemory({ scope, values: new Map() });
  const [version, refresh] = useReducer((n: number) => n + 1, 0);
  const { ops, report } = useCoreEdit();
  const { session, state, editor } = useWorkshopWindow();
  const preview = useRef<{ edit?: PreparedEdit } | undefined>(undefined);
  const currentEvent = useRef<Event | undefined>(undefined);
  const sections: { title: string; fields: Fields }[] = [];
  function section(title: string) {
    const fields = makeFields(
      memory.values,
      refresh,
      (event, run, prepared) => {
        if (prepared) {
          void session
            .runEdit(
              async (commit, agent) => {
                const changed = await commit(prepared.command, prepared.summary);
                if (changed && !agent) prepared.after?.();
                return changed;
              },
              { event },
            )
            .catch(report);
          return;
        }
        currentEvent.current = event;
        try {
          run();
        } catch (error) {
          report(error);
        } finally {
          currentEvent.current = undefined;
        }
      },
      title,
      session,
      creature,
      {
        editor,
        character: state.document,
        version,
        prepare(run) {
          preview.current = {};
          try {
            run();
            return preview.current.edit;
          } finally {
            preview.current = undefined;
          }
        },
      },
    );
    sections.push({ title, fields });
    return fields;
  }
  const edit: Edit = (summary, make, next) => {
    if (preview.current) {
      const operations = make();
      if (Array.isArray(operations))
        preview.current.edit = {
          command: { type: "edit", ops: operations },
          summary,
          ...(next ? { after: () => select(next()) } : {}),
        };
      return;
    }
    if (currentEvent.current)
      void ops(currentEvent.current, summary, make, next ? () => select(next()) : undefined);
  };
  return { section, sections, edit, refresh };
}
