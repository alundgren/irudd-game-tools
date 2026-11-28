import { useState } from "react";
import type { ActionSource, WindowSession } from "./window-session.js";

export function useActField<Value>(session: WindowSession, committed: Value) {
  const [draft, setDraft] = useState<{ value: Value }>();
  return {
    value: draft ? draft.value : committed,
    drafting: !!draft,
    preview(value: Value, source: ActionSource) {
      if (source.source !== "agent" || !session.isAgentExecuting()) return false;
      setDraft({ value });
      session.resetFieldAfterAct(() => setDraft(undefined));
      return true;
    },
  };
}

export function useActInput<Value>(session: WindowSession, initial: Value) {
  const [committed, setCommitted] = useState(initial);
  const field = useActField(session, committed);
  function set(
    value: Value,
    source: ActionSource = { source: session.isAgentExecuting() ? "agent" : "person" },
  ) {
    if (!field.preview(value, source) && source.source !== "agent") setCommitted(value);
  }
  return [field.value, set, field.drafting ? "draft" : undefined] as const;
}
