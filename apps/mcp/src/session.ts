import { isJsonObject } from "@irudd/document";
import { actions } from "@irudd/workshop/actions";
import { readSessionImage, type WorkshopClient } from "@irudd/workshop/client";
import type { SessionImage } from "@irudd/workshop/wire";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { actionTool } from "./actions.js";
import type { HostConnection } from "./connection.js";

const maxInlineImageBytes = 3_750_000;
const nextWait = (cursor: string) =>
  `${actions.sessionWait.name} ${JSON.stringify({ after: cursor })}`;

function sessionResult(value: Record<string, unknown>, isError = false): CallToolResult {
  return {
    structuredContent: value,
    content: [{ type: "text", text: JSON.stringify(value) }],
    ...(isError ? { isError: true } : {}),
  };
}

async function withImage(
  client: WorkshopClient,
  value: Record<string, unknown> & { readonly image?: SessionImage },
  isError = false,
) {
  if (!value.image) return sessionResult(value, isError);
  const { id, byteLength, mediaType } = value.image;
  if (byteLength > maxInlineImageBytes)
    return sessionResult(
      {
        ...value,
        imageError: `Capture exceeds the MCP inline limit. Use irudd session image ${id} with this pairing's credential to save the PNG.`,
      },
      isError,
    );
  try {
    const { bytes } = await readSessionImage(client, id);
    const result = sessionResult(value, isError);
    if (value.image.caption) result.content.push({ type: "text", text: value.image.caption });
    result.content.push({
      type: "image",
      data: bytes.toString("base64"),
      mimeType: mediaType,
    });
    return result;
  } catch (error) {
    return sessionResult(
      {
        ...value,
        imageError: error instanceof Error ? error.message : String(error),
      },
      isError,
    );
  }
}

export function sessionTools(host: HostConnection) {
  let introducedWindow: string | null = null;
  return [
    actionTool(actions.sessionRead, async (args) => {
      const client = await host.open();
      const result = await client.call("session.read", args);
      const window = result.state.windowId;
      const first = window !== null && introducedWindow !== window;
      introducedWindow = window;
      return withImage(
        client,
        first && !result.steering
          ? {
              ...result,
              next: `If you are listening for the person's next instruction, call ${nextWait(result.state.cursor)}.`,
            }
          : result,
      );
    }),
    actionTool(actions.sessionQuery, async (args) =>
      sessionResult(await host.call("session.query", args)),
    ),
    actionTool(actions.sessionAct, async (args) => {
      const client = await host.open();
      const result = await client.call("session.act", args);
      const failed =
        result.status === "failed" ||
        result.status === "canceled" ||
        result.status === "declined" ||
        result.applied.some(
          (item) =>
            item.kind === "rejected" &&
            (!item.diagnostics.length || item.diagnostics.some(({ code }) => code !== "no-change")),
        ) ||
        (result.status === "completed" &&
          isJsonObject(result.result) &&
          result.result["ok"] === false);
      const next = failed
        ? "Read the failure before retrying."
        : result.status === "waiting-for-person"
          ? `Call ${nextWait(result.cursor)} for the confirmation event.`
          : result.draftId
            ? `Show ${result.draftId} with Viewport.showDraft.`
            : undefined;
      return withImage(
        client,
        {
          ...result,
          ...(next ? { next } : {}),
        },
        failed,
      );
    }),
    actionTool(actions.sessionWait, async (args, signal) => {
      const result = await host.wait(args, signal);
      const event = result.event;
      if (!event)
        return sessionResult({
          ...result,
          next: `Call ${actions.sessionWait.name} again with the returned cursor to keep listening in the workshop.`,
        });
      return sessionResult(
        event.kind === "steer" && "delivered" in event && event.delivered
          ? {
              ...result,
              next: "Message delivered. Read the live view for selection and the document for its edit policy.",
            }
          : result,
      );
    }),
  ];
}
