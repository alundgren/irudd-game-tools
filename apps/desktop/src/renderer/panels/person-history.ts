import type { HistoryItem } from "@irudd/workshop/contract";
import type { PanelContext } from "./context.js";

export function personHistory({ commit, say }: Pick<PanelContext, "commit" | "say">) {
  const last = (items: readonly HistoryItem[], redo: boolean) =>
    [...items]
      .reverse()
      .find(
        (item) =>
          item.actor.kind === "human" &&
          item.author.kind === "human" &&
          item.author.id === item.actor.id &&
          !item.undone &&
          !["create", "upgrade"].includes(item.kind) &&
          (redo ? item.kind === "undo" : item.kind !== "undo"),
      );
  return async (redo: boolean, items: readonly HistoryItem[] = []) => {
    const item = last(items, redo);
    if (!item) {
      say(redo ? "Nothing of yours to redo." : "Nothing of yours to undo.");
      return;
    }
    await commit(
      { type: "undo", target: item.revision },
      redo
        ? `Redo revision ${item.undoes ?? item.revision}`
        : `Undo ${item.summary ?? `revision ${item.revision}`}`,
    );
  };
}
