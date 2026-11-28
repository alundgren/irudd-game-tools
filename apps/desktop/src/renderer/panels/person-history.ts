import type { HistoryItem } from "@irudd/workshop/contract";
import type { PanelContext } from "./context.js";

export function personHistory({ commit, say }: Pick<PanelContext, "commit" | "say">) {
  const last = (items: readonly HistoryItem[], redo: boolean) => {
    const newest = [...items]
      .reverse()
      .filter(
        (item) =>
          item.actor.kind === "human" &&
          item.author.kind === "human" &&
          item.author.id === item.actor.id &&
          !["create", "upgrade"].includes(item.kind),
      );
    const latestEdit = newest.find((item) => item.kind !== "undo")?.revision ?? 0;
    if (!redo) return newest.find((item) => item.kind !== "undo" && !item.undone);
    const byRevision = new Map(items.map((item) => [item.revision, item]));
    return newest.find(
      (item) =>
        item.kind === "undo" &&
        !item.undone &&
        item.revision > latestEdit &&
        item.undoes !== undefined &&
        byRevision.get(item.undoes)?.kind !== "undo",
    );
  };
  return async (redo: boolean, items: readonly HistoryItem[] = [], event?: Event) => {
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
      undefined,
      event,
    );
  };
}
