import { compareExportViews, type GameInspection } from "@irudd/character/proposal-export";
import type { CharacterDocument } from "@irudd/document";
import { stagePicture, fromBase64, type BriefDraft } from "../art-files.js";
import type { PanelContext } from "./context.js";

export function proposalReviews(
  ctx: Pick<PanelContext, "host" | "project" | "documentId">,
  inspect: (
    doc: CharacterDocument,
    revision: number,
    previous?: GameInspection,
  ) => Promise<GameInspection>,
) {
  const reports = new Map<string, { current: GameInspection; earlier?: GameInspection }>();
  const key = (id: string, version: number) =>
    JSON.stringify([ctx.project?.directory, ctx.documentId, id, version]);
  let generation = 0;
  const get = (id: string, version: number) => reports.get(key(id, version));
  async function open(
    id: string,
    version: number,
    doc: CharacterDocument,
    revision: number,
    prior?: CharacterDocument,
  ) {
    const ticket = generation;
    const cacheKey = key(id, version);
    const cached = reports.get(cacheKey);
    if (cached) return cached;
    const earlier = get(id, version - 1)?.current ?? (prior && (await inspect(prior, revision)));
    const current = await inspect(doc, revision, earlier);
    if (ticket !== generation || cacheKey !== key(id, version))
      throw new Error("The character changed during export review.");
    const report = { current, ...(earlier ? { earlier } : {}) };
    reports.set(cacheKey, report);
    while (reports.size > 9) reports.delete(reports.keys().next().value ?? "");
    return report;
  }
  async function attachments(id: string, version: number) {
    const { current, earlier } = get(id, version) ?? {};
    const images =
      current && earlier
        ? await compareExportViews(earlier.views, current.views)
        : (current?.views ?? []);
    const attachments: BriefDraft["attachments"] = await Promise.all(
      images.map(async (image) => ({
        role: "reference" as const,
        label: image.name.slice(0, 120),
        digest: (await stagePicture(ctx.host, fromBase64(image.jpeg))).digest,
      })),
    );
    return {
      attachments,
      detail: current && {
        ...current.detail,
        ...(earlier ? { previous: earlier.detail } : {}),
        attachments: images.map((v) => v.name),
      },
    };
  }
  return {
    open,
    get,
    attachments,
    reset() {
      generation++;
      reports.clear();
    },
  };
}
