import { useState } from "react";
import type { ActionSource, WindowSession } from "./window-session.js";

export function useActField<Value>(session: WindowSession, committed: Value) {
  const [pending, setPending] = useState<{ value: Value }>();
  return {
    value: pending ? pending.value : committed,
    preview(value: Value, source: ActionSource) {
      if (source.source !== "agent" || !session.isAgentExecuting()) return false;
      setPending({ value });
      session.resetFieldAfterAct(() => setPending(undefined));
      return true;
    },
  };
}

export function useActInput<Value>(session: WindowSession, initial: Value) {
  const [value, setValue] = useState(initial);
  function set(
    next: Value,
    source: ActionSource = { source: session.isAgentExecuting() ? "agent" : "person" },
  ) {
    if (source.source !== "agent" || session.isAgentExecuting()) setValue(next);
  }
  return [value, set] as const;
}
