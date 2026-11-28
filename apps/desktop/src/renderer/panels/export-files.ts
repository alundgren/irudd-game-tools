import { outfitLooks } from "@irudd/document";
import type { DesktopApi } from "../../shared/api.js";
import type { Workshop } from "../bridge.js";
import type { WindowState, WindowStore } from "../window-state.js";
import { failure } from "./context.js";

export async function artifactBytes(host: Workshop, sha256: string): Promise<Uint8Array> {
  const parts: Uint8Array[] = [];
  let offset = 0;
  for (;;) {
    const chunk = await host.call("review.read", { sha256, offset });
    const bytes = Uint8Array.from(atob(chunk.base64), (char) => char.charCodeAt(0));
    parts.push(bytes);
    offset += bytes.byteLength;
    if (chunk.done || bytes.byteLength === 0) break;
  }
  const result = new Uint8Array(offset);
  let at = 0;
  for (const part of parts) {
    result.set(part, at);
    at += part.byteLength;
  }
  return result;
}

export const outfitCount = (state: WindowState) =>
  state.document ? (outfitLooks.read(state.document.features)?.looks.length ?? 0) : 0;

export async function exportGlb({
  host,
  store,
  api,
}: {
  host: Workshop;
  store: WindowStore;
  api: DesktopApi;
}) {
  const state = store.read();
  const {
    documentId,
    inspect,
    document,
    project,
    exportOptions: { preset, includeMotion, allOutfits },
  } = state;
  if (!documentId || !inspect || !document || state.exporting) return;
  const wardrobe = allOutfits && outfitCount(state) > 0;
  const staticMesh = !includeMotion;
  store.set({ exporting: true, status: `Exporting revision ${inspect.revision} at ${preset}…` });
  try {
    const exported = await host.call("review.export", {
      documentId,
      revision: inspect.revision,
      preset,
      ...(wardrobe ? { wardrobe: true } : {}),
      ...(staticMesh ? { staticMesh: true } : {}),
    });
    const bytes = await artifactBytes(host, exported.glb.sha256);
    if (store.read().project !== project) throw new Error("The project changed during export.");
    const entry = await api.saveExport({
      documentId,
      label: document.label,
      revision: exported.source.revision,
      preset,
      bytes,
      ...(exported.wardrobe ? { wardrobe: true } : {}),
      ...(staticMesh ? { staticMesh: true } : {}),
    });
    if (store.read().project !== project) return;
    store.markExported(documentId);
    store.set({
      libraryOpen: true,
      libraryFile: { entry, bytes },
      status: `Exported ${entry.name}${exported.wardrobe ? ` with outfits ${exported.wardrobe.looks.join(", ")}` : ""} · ${exported.gpu.renderer}${exported.gpu.software ? " (software fallback)" : ""}`,
    });
  } catch (error) {
    store.set({ status: `Export failed: ${failure(error)}` });
  } finally {
    store.set({ exporting: false });
  }
}
