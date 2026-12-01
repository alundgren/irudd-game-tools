import fs from "node:fs";
import path from "node:path";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { actions } from "@irudd/workshop/actions";
import { actionTool, json } from "./actions.js";
import { decodeWith } from "@irudd/document";
import { newRequestId, readArtFile, sniffArtImage, uploadArt } from "@irudd/workshop/client";
import {
  ArtReply,
  artLimits,
  artReplyFormat,
  traceMapFormat,
  type ArtRequestView,
  type ArtSubmissionView,
} from "@irudd/workshop/wire";
import type { HostConnection } from "./connection.js";

function line(s: ArtSubmissionView): string {
  return `${s.submissionId}: ${s.state}${s.duplicateOf ? ` (duplicate of ${s.duplicateOf})` : ""}${s.edit ? `, edit ${s.edit.requestId} ${s.edit.status}${s.edit.revision === null ? "" : ` in revision ${s.edit.revision}`}` : ""}${s.source.stale ? `, stale: the person moved the head to ${s.source.headAtSubmit}` : ""}${s.diagnostics.length ? `. ${s.diagnostics.map((d) => d.message).join(" ")}` : ""}`;
}

function summary(r: ArtRequestView): string {
  return `${r.artId}: ${r.brief.kind}${r.brief.intent === "build" ? " (build: each region becomes a new part)" : ""} for ${r.brief.documentId} at revision ${r.brief.revision}, ${r.state}${r.stale ? ` (head ${r.head})` : ""}. ${r.brief.direction}`;
}

function picture(args: {
  imageFile?: string | undefined;
  imageBase64?: string | undefined;
}): Uint8Array {
  if ((args.imageFile === undefined) === (args.imageBase64 === undefined))
    throw new Error("Give exactly one of imageFile and imageBase64.");
  let bytes: Uint8Array;
  if (args.imageFile !== undefined) {
    const file = path.resolve(args.imageFile);
    const stat = fs.statSync(file);
    if (!stat.isFile() || stat.size > artLimits.replyBytes)
      throw new Error(`${file} is not a picture file of at most ${artLimits.replyBytes} bytes.`);
    bytes = new Uint8Array(fs.readFileSync(file));
  } else bytes = new Uint8Array(Buffer.from(args.imageBase64 ?? "", "base64"));
  if (!sniffArtImage(bytes)) throw new Error("The picture is not a PNG, JPEG or WebP.");
  return bytes;
}

export function artTools(host: HostConnection) {
  return [
    actionTool(actions.artList, async (args) => {
      const listed = await host.call("art.list", args.all ? { all: true } : {});
      return json(
        listed.requests.length ? listed.requests.map(summary).join("\n") : "No art requests.",
        listed,
      );
    }),
    actionTool(actions.artBrief, async (args) => {
      const view = await host.call("art.get", { artId: args.artId });
      const client = await host.open();
      const images: CallToolResult["content"] = [];
      for (const a of view.attachments) {
        const { bytes, mediaType } = await readArtFile(client, view.artId, a.digest);
        images.push({
          type: "text",
          text: `Attachment ${a.role}${a.label ? ` (${a.label})` : ""}: ${a.digest}, ${a.width}×${a.height}`,
        });
        images.push({
          type: "image",
          data: Buffer.from(bytes).toString("base64"),
          mimeType: mediaType,
        });
      }
      const reply =
        view.brief.kind === "variation"
          ? "operations: an array of document operations against the brief's revision"
          : view.brief.kind === "trace"
            ? `traceMap: an ${traceMapFormat} object`
            : view.brief.paintAction
              ? "imageFile or imageBase64 and the traceMap for the fitted regions; include coverage for a wearable"
              : "imageFile or imageBase64: the picture you generated";
      return {
        content: [
          {
            type: "text",
            text: `${summary(view)}\nReply with ${actions.artSubmit.name} (${reply}).${view.apply.available ? "" : ` This host records but does not apply ${view.brief.kind} replies: ${view.apply.reason ?? ""}`}\n\n${JSON.stringify(view, null, 2)}`,
          },
          ...images,
        ],
      };
    }),
    actionTool(actions.artSubmit, async (args) => {
      const view = await host.call("art.get", { artId: args.artId });
      const header = {
        format: artReplyFormat,
        version: 1,
        summary: args.summary,
        ...(args.attribution ? { attribution: args.attribution } : {}),
      };
      const kind = view.brief.kind;
      let reply: unknown;
      if (kind === "turnaround" || kind === "depth") {
        const stored = await uploadArt(await host.open(), picture(args));
        reply =
          kind === "depth"
            ? { ...header, kind, image: stored.digest }
            : {
                ...header,
                kind,
                image: stored.digest,
                ...(args.height === undefined ? {} : { height: args.height }),
                ...(args.traceMap === undefined ? {} : { traceMap: args.traceMap }),
                ...(args.coverage === undefined ? {} : { coverage: args.coverage }),
              };
      } else if (kind === "trace") reply = { ...header, kind, traceMap: args.traceMap };
      else reply = { ...header, kind, operations: args.operations };
      const checked = decodeWith(ArtReply, reply);
      if (!checked.ok)
        return json(
          `The reply does not fit ${artReplyFormat} v1 for ${kind}.`,
          checked.diagnostics,
          true,
        );
      const result = await host.call("art.submit", {
        artId: args.artId,
        submissionId: args.submissionId ?? newRequestId("mcp-art"),
        reply: checked.value,
      });
      return json(
        `${result.outcome === "replayed" ? "Replayed" : "Submitted"} ${line(result.submission)}`,
        result,
        result.submission.state === "rejected",
      );
    }),
    actionTool(actions.artCapabilities, async () => {
      const caps = await host.call("art.capabilities", {});
      return json(
        caps.kinds
          .flatMap((k) => [
            `${k.kind}: ${k.apply.available ? "applied" : `recorded only (${k.apply.reason ?? ""})`}`,
            ...(k.intents ?? []).map(
              (i) =>
                `${k.kind} ${i.intent}: ${i.apply.available ? "applied" : `recorded only (${i.apply.reason ?? ""})`}`,
            ),
          ])
          .join("\n"),
        caps,
      );
    }),
  ];
}
