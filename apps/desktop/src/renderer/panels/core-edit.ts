import { useWorkshopWindow } from "../workshop-context.js";
import type { DocumentCommit } from "../window-session.js";

export function useCoreEdit() {
  const { session, store } = useWorkshopWindow();
  function report(error: unknown) {
    store.set({ status: error instanceof Error ? error.message : String(error) });
  }
  function edit(
    event: Event,
    action: (commit: DocumentCommit, agent: boolean) => Promise<unknown>,
  ) {
    return session.runEdit(action, { event }).catch(report);
  }
  function ops(
    event: Event,
    summary: string,
    make: () => readonly object[] | Promise<readonly object[]>,
    after?: () => void,
  ) {
    return edit(event, async (commit, agent) => {
      const operations = await make();
      if (
        operations.length &&
        (await commit({ type: "edit", summary, ops: operations }, summary)) &&
        !agent
      )
        after?.();
    });
  }
  return { edit, ops, report };
}
