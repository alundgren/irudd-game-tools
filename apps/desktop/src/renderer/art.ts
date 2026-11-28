import type { AssetAttribution, CharacterDocument } from "@irudd/document";
import type { ArtCapabilities, ArtRequestView, MethodResults } from "@irudd/workshop/wire";
import type { DesktopApi, SteerNotice } from "../shared/api.js";
import type { Workshop } from "./bridge.js";
import {
  importedReply,
  readPicture,
  resendRequest,
  stagePicture,
  toBase64,
  undeliveredRequestId,
  type BriefDraft,
} from "./art-files.js";

export type CaptureView = "current" | "front" | "side" | "back";

export interface ArtOptions {
  readonly enrich: (brief: BriefDraft) => BriefDraft;
  readonly onRequests: () => void;
  readonly host: Workshop;
  readonly api: Pick<DesktopApi, "call">;
  readonly current: () =>
    | { readonly documentId: string; readonly revision: number; readonly doc: CharacterDocument }
    | undefined;
  readonly locks: () => ReadonlySet<string>;
  readonly measured: (
    target: string | null,
    rear?: boolean,
    nudge?: NonNullable<BriefDraft["nudge"]>,
  ) => Promise<{ bytes: Uint8Array; height: number }>;
  readonly capture: (view: CaptureView, frameHead: boolean) => Promise<Uint8Array>;
  readonly picture: (
    digest: string,
  ) => Promise<{ readonly bytes: Uint8Array; readonly mediaType: string }>;
}

type Snapshot = {
  readonly capabilities: ArtCapabilities | undefined;
  readonly paired: MethodResults["recipient.list"];
  readonly requests: readonly ArtRequestView[];
  readonly error: string;
};

const empty: Snapshot = { capabilities: undefined, paired: [], requests: [], error: "" };

export function createArtwork(options: ArtOptions) {
  const { host } = options;
  let snapshot = empty;
  let refreshId = 0;
  let agent = "";
  const listeners = new Set<() => void>();

  function publish(next: Snapshot) {
    if (JSON.stringify(snapshot) === JSON.stringify(next)) return;
    snapshot = next;
    listeners.forEach((listener) => listener());
    options.onRequests();
  }

  async function refresh(): Promise<void> {
    const id = ++refreshId;
    const current = options.current();
    try {
      const [capabilities, paired, list] = await Promise.all([
        snapshot.capabilities ?? host.call("art.capabilities", {}),
        host.call("recipient.list", {}),
        host.call(
          "art.list",
          current ? { documentId: current.documentId, all: true } : { all: true },
        ),
      ]);
      if (id !== refreshId || current?.documentId !== options.current()?.documentId) return;
      if (!paired.some((item) => item.agent === agent)) agent = paired[0]?.agent ?? "";
      publish({ capabilities, paired, requests: list.requests, error: "" });
    } catch (error) {
      if (id === refreshId)
        publish({ ...snapshot, error: error instanceof Error ? error.message : String(error) });
    }
  }

  async function send(brief: BriefDraft, offline = false) {
    const current = options.current();
    if (!current || current.documentId !== brief.documentId || current.revision !== brief.revision)
      throw new Error("The character changed. Add fresh views for this revision.");
    const sent = await host.call("art.request", {
      agent: offline ? "offline" : agent,
      ...(offline ? { offline } : {}),
      requestId:
        undeliveredRequestId(snapshot.requests, agent, brief) ?? `art-${crypto.randomUUID()}`,
      brief,
    });
    await refresh();
    return sent;
  }

  async function saveBrief(r: ArtRequestView) {
    const files = await Promise.all(
      r.attachments.map(async (a) => {
        const image = await readPicture(host, r.artId, a.digest);
        return { ...a, base64: toBase64(image.bytes) };
      }),
    );
    downloadArtworkJson(r.artId + "-brief.json", {
      request: r.artId,
      brief: r.brief,
      attachments: files,
    });
  }

  function matching(id: string) {
    return snapshot.requests.filter(
      (r) =>
        r.brief.documentId === options.current()?.documentId &&
        (r.steering?.proposalId === id || r.submissions.some((s) => s.proposal?.id === id)),
    );
  }

  async function importFile(
    r: ArtRequestView,
    picked: File,
    attribution: AssetAttribution,
    mapFile?: File,
    coverage?: "open" | "closed",
  ): Promise<void> {
    const bytes = new Uint8Array(await picked.arrayBuffer());
    const isPicture = r.brief.kind === "turnaround" || r.brief.kind === "depth";
    const file = isPicture
      ? { digest: (await stagePicture(host, bytes)).digest }
      : { json: parseJson(bytes) };
    const made = importedReply(
      r.brief.kind,
      `Imported ${picked.name}`.slice(0, 400),
      file,
      attribution,
    );
    if ("problem" in made) throw new Error(made.problem);
    const params = {
      artId: r.artId,
      submissionId: `import-${crypto.randomUUID()}`,
      reply: {
        ...made.reply,
        ...(mapFile ? { traceMap: parseJson(new Uint8Array(await mapFile.arrayBuffer())) } : {}),
        ...(coverage ? { coverage } : {}),
      },
    };
    const outcome = await options.api.call("art.submit", params);
    if (!outcome.ok) throw new Error(`${outcome.error._tag}: ${outcome.error.message}`);
    await refresh();
  }

  return {
    read: () => snapshot,
    subscribe(this: void, listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    options,
    refresh,
    send,
    async resend(r: ArtRequestView) {
      const sent = await host.call("art.request", resendRequest(r));
      await refresh();
      return sent;
    },
    async cancel(r: ArtRequestView) {
      await host.call("art.cancel", { artId: r.artId });
      await refresh();
    },
    saveBrief,
    importFile,
    stagePicture: (bytes: Uint8Array) => stagePicture(host, bytes),
    readPicture: (artId: string, digest: string) => readPicture(host, artId, digest),
    selectAgent: (id: string) => {
      agent = id;
    },
    selectedAgent: () => agent,
    originalBrief: (id: string) => matching(id)[0]?.brief,
    protectedParts: (id: string) => matching(id).flatMap((r) => r.brief.protected ?? []),
    notice(notice: SteerNotice) {
      if (snapshot.requests.some(({ messageId }) => messageId === notice.messageId)) void refresh();
    },
    reset() {
      refreshId++;
      agent = "";
      publish(empty);
    },
  };
}

export type ArtworkController = ReturnType<typeof createArtwork>;

function parseJson(bytes: Uint8Array): unknown {
  return JSON.parse(new TextDecoder().decode(bytes));
}

export function downloadArtworkJson(filename: string, value: unknown) {
  const link = document.createElement("a");
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(value, null, 2)], { type: "application/json" }),
  );
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
