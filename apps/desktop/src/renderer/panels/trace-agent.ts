import { stagePicture } from "../art-files.js";
import type { PanelContext } from "./context.js";
import type { SteerNotice } from "../../shared/api.js";

export async function agentTraceMap(
  ctx: PanelContext,
  agent: string,
  direction: string,
  height: number,
  views: readonly HTMLCanvasElement[],
  sheet: string,
  signal: AbortSignal,
  subscribe: (listener: (notice: SteerNotice) => void) => () => void = (listener) =>
    ctx.api.onSteer(listener),
) {
  const view = ctx.view;
  if (!view || !agent) throw new Error("Choose a connected workshop agent.");
  const attachments = await Promise.all(
    views.map(async (canvas, i) => {
      const blob = await new Promise<Blob>((resolve, reject) =>
        canvas.toBlob(
          (b) => (b ? resolve(b) : reject(new Error("Could not read the trace view."))),
          "image/png",
        ),
      );
      const image = await stagePicture(ctx.host, new Uint8Array(await blob.arrayBuffer()));
      return { role: i === 0 ? ("front" as const) : ("side" as const), digest: image.digest };
    }),
  );
  signal.throwIfAborted();
  const request = await ctx.host.call("art.request", {
    agent,
    requestId: "trace-" + crypto.randomUUID(),
    brief: {
      format: "irudd.art-brief",
      version: 1,
      kind: "trace",
      intent: "character",
      height,
      documentId: view.documentId,
      revision: view.revision,
      direction: direction.trim() || "Identify and articulate the pictured character or item.",
      attachments: [...attachments, { role: "source-sheet", digest: sheet }],
    },
  });
  let stop = () => {};
  let aborted = () => {};
  try {
    if (signal.aborted) return;
    return await new Promise<Awaited<ReturnType<typeof readReply>>>((resolve, reject) => {
      let running = false;
      let dirty = false;
      aborted = () => resolve(undefined);
      signal.addEventListener("abort", aborted, { once: true });
      function refresh() {
        if (running) {
          dirty = true;
          return;
        }
        running = true;
        void readReply()
          .then((reply) => {
            if (reply) resolve(reply);
          }, reject)
          .finally(() => {
            running = false;
            if (dirty) {
              dirty = false;
              refresh();
            }
          });
      }
      stop = subscribe((notice) => {
        if (notice.messageId === request.messageId) refresh();
      });
      refresh();
    });
  } finally {
    stop();
    signal.removeEventListener("abort", aborted);
    if (signal.aborted) await ctx.host.call("art.cancel", { artId: request.artId });
  }

  async function readReply() {
    const update = await ctx.host.call("art.get", { artId: request.artId });
    if (update.state === "cancelled" || update.stale)
      throw new Error("The trace request no longer matches this character.");
    const submission = [...update.submissions]
      .reverse()
      .find((item) => item.state !== "rejected" && item.reply.kind === "trace");
    return submission?.reply.kind === "trace" ? submission.reply.traceMap : undefined;
  }
}
