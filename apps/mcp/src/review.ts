import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import {
  actions,
  reviewInlineDefault,
  reviewPixelRatioDefault,
  reviewPresetDefault,
  reviewWidthDefault,
} from "@irudd/workshop/actions";
import { readArtifact } from "@irudd/workshop/client";
import type { InspectReviewView } from "@irudd/workshop/wire";
import { actionTool, json, text } from "./actions.js";
import type { HostConnection } from "./connection.js";

function gpuLine(gpu: { renderer: string; software: boolean }): string {
  return `${gpu.renderer}${gpu.software ? " (SOFTWARE FALLBACK)" : ""}`;
}

function manifest(
  view: InspectReviewView,
  images: InspectReviewView["images"],
  inline: ReadonlyArray<string>,
) {
  return {
    format: view.format,
    version: view.version,
    source: view.source,
    glb: view.glb,
    preset: view.preset,
    metrics: view.metrics,
    gpu: view.gpu,
    images: images.map((i) => ({
      name: i.name,
      kind: i.kind,
      width: i.width,
      height: i.height,
      sha256: i.sha256,
      inline: inline.includes(i.sha256),
    })),
  };
}

export function reviewTools(host: HostConnection) {
  return [
    actionTool(actions.reviewCapabilities, async () => {
      const caps = await host.call("review.capabilities", {});
      return json(
        caps.renderer
          ? `Renderer ready on ${gpuLine(caps.renderer.info.gpu)} (${caps.renderer.via}).`
          : `No renderer: ${caps.reason ?? "none registered"}`,
        caps,
        !caps.available,
      );
    }),
    actionTool(actions.reviewExport, async (args) => {
      const view = await host.call("review.export", {
        documentId: args.documentId,
        preset: args.preset ?? reviewPresetDefault,
        ...(args.revision === undefined ? {} : { revision: args.revision }),
        ...(args.wardrobe ? { wardrobe: true } : {}),
      });
      return json(
        `Exported ${view.source.documentId} revision ${view.source.revision} at ${view.preset}${view.wardrobe ? ` with every saved outfit as its own scene (${view.wardrobe.looks.join(", ")})` : ""}: GLB sha256 ${view.glb.sha256} (${view.glb.byteLength} bytes) on ${gpuLine(view.gpu)}.${view.source.headMoved ? ` The head moved to ${view.source.head.atCompletion} meanwhile; this is still revision ${view.source.revision}.` : ""}`,
        view,
      );
    }),
    actionTool(actions.reviewInspect, async (args) => {
      const width = args.width ?? reviewWidthDefault;
      const view = await host.call("review.inspect", {
        documentId: args.documentId,
        preset: args.preset ?? reviewPresetDefault,
        ...(args.revision === undefined ? {} : { revision: args.revision }),
        ...(args.sheets ? { sheets: args.sheets } : {}),
        ...(args.shots?.length ? { shots: args.shots } : {}),
        width,
        height: args.height ?? width,
        pixelRatio: args.pixelRatio ?? reviewPixelRatioDefault,
        ...(args.light === undefined ? {} : { light: args.light }),
      });
      const unique = new Set<string>();
      const images = view.images.filter(({ sha256 }) => {
        if (unique.has(sha256)) return false;
        unique.add(sha256);
        return true;
      });
      const shown = images.slice(0, args.inline ?? reviewInlineDefault);
      const content: CallToolResult["content"] = [];
      for (const image of shown) {
        const { bytes, mediaType } = await readArtifact(host, image.sha256);
        content.push({
          type: "text",
          text: `${image.name} (${image.kind}, ${image.width}×${image.height}, sha256 ${image.sha256})`,
        });
        content.push({
          type: "image",
          data: Buffer.from(bytes).toString("base64"),
          mimeType: mediaType,
        });
      }
      const rest = images.length - shown.length;
      const summary = [
        `Inspected ${view.source.documentId} revision ${view.source.revision} (digest ${view.source.documentDigest}) at ${view.preset} on ${gpuLine(view.gpu)}.`,
        `GLB sha256 ${view.glb.sha256}: ${view.metrics.geometry.triangles} triangles, ${view.metrics.textures.images} textures, ${view.metrics.rig.joints} joints, ${view.metrics.rig.clips} clips, ${view.metrics.rig.morphTargets} morph targets.`,
        `${images.length} unique images, ${shown.length} inline${rest ? ` and ${rest} more by SHA-256 with ${actions.reviewImage.name}` : ""}.`,
        ...view.notes.map((n) => `Note: ${n}`),
        ...(view.source.headMoved
          ? [
              `The head moved to ${view.source.head.atCompletion} meanwhile; every image is still revision ${view.source.revision}.`,
            ]
          : []),
      ].join("\n");
      return {
        content: [
          {
            type: "text",
            text: `${summary}\n\n${JSON.stringify(
              manifest(
                view,
                images,
                shown.map((i) => i.sha256),
              ),
            )}`,
          },
          ...content,
        ],
      };
    }),
    actionTool(actions.reviewImage, async (args) => {
      const { bytes, mediaType } = await readArtifact(host, args.sha256);
      if (!mediaType.startsWith("image/"))
        return text(`${args.sha256} is ${mediaType}, not an image.`, true);
      return {
        content: [
          { type: "text", text: `sha256 ${args.sha256}, ${bytes.byteLength} bytes` },
          { type: "image", data: Buffer.from(bytes).toString("base64"), mimeType: mediaType },
        ],
      };
    }),
  ];
}
