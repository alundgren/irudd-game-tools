import { panelFromPixels, panelCanvas } from "@irudd/character/art-fit";
import {
  checkImportedTurnaround,
  turnaroundImportSize,
  turnaroundQuality,
} from "@irudd/character/trace-build";
import { el } from "../dom.js";

export async function importTurnaround(file: File): Promise<Uint8Array> {
  turnaroundImportSize(file.size, 1, 1);
  const image = await createImageBitmap(file);
  try {
    const { width, height } = turnaroundImportSize(file.size, image.width, image.height);
    const canvas = el("canvas");
    canvas.width = width;
    canvas.height = height;
    const c = canvas.getContext("2d");
    if (!c) throw new Error("The sheet needs a 2D canvas.");
    c.drawImage(image, 0, 0, width, height);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/webp", turnaroundQuality),
    );
    checkImportedTurnaround(blob?.size ?? 0);
    if (!blob) throw new Error("Could not encode the turnaround.");
    return new Uint8Array(await blob.arrayBuffer());
  } finally {
    image.close();
  }
}

export function quadrants(image: ImageBitmap) {
  function panel(index: number) {
    const canvas = el("canvas");
    canvas.width = canvas.height = panelCanvas;
    const c = canvas.getContext("2d");
    if (!c) throw new Error("The sheet needs a 2D canvas.");
    c.drawImage(
      image,
      ((index % 2) * image.width) / 2,
      (Math.floor(index / 2) * image.height) / 2,
      image.width / 2,
      image.height / 2,
      0,
      0,
      panelCanvas,
      panelCanvas,
    );
    return {
      canvas,
      panel: panelFromPixels(c.getImageData(0, 0, panelCanvas, panelCanvas).data, panelCanvas),
    };
  }
  return [panel(0), panel(1), panel(2), panel(3)] as const;
}
