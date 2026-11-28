import { actions, liveEditInstructions } from "@irudd/workshop/actions";
import { readSessionImage, type WorkshopClient } from "@irudd/workshop/client";
import type { SessionImage } from "@irudd/workshop/wire";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { actionTool } from "./actions.js";
import type { HostConnection } from "./connection.js";

const maxInlineImageBytes = 3_750_000;
const nextWait = (cursor: string) =>
  `${actions.sessionWait.name} ${JSON.stringify({ after: cursor })}`;

function sessionResult(value: Record<string, unknown>): CallToolResult {
  return {
    structuredContent: value,
    content: [{ type: "text", text: JSON.stringify(value) }],
  };
}

async function withImage(
  client: WorkshopClient,
  value: Record<string, unknown> & { readonly image?: SessionImage },
) {
  if (!value.image) return sessionResult(value);
  const { id, byteLength, mediaType } = value.image;
  if (byteLength > maxInlineImageBytes)
    return sessionResult({
      ...value,
      imageError: `Capture exceeds the MCP inline limit. Use irudd session image ${id} with this pairing's credential to save the PNG.`,
    });
  try {
    const { bytes } = await readSessionImage(client, id);
    const result = sessionResult(value);
    if (value.image.caption) result.content.push({ type: "text", text: value.image.caption });
    result.content.push({
      type: "image",
      data: bytes.toString("base64"),
      mimeType: mediaType,
    });
    return result;
  } catch (error) {
    return sessionResult({
      ...value,
      imageError: error instanceof Error ? error.message : String(error),
    });
  }
}

export function sessionTools(host: HostConnection) {
  return [
    actionTool(actions.sessionRead, async (args) => {
      const client = await host.open();
      const result = await client.call("session.read", args);
      return withImage(
        client,
        result.window === "closed"
          ? result
          : {
              next: `If no edit is requested, call ${nextWait(result.state.cursor)} now to receive the person's instruction. Keep this turn open in the workshop. Never use a chat question or a final reply to wait for them.`,
              ...result,
            },
      );
    }),
    actionTool(actions.sessionQuery, async (args) =>
      sessionResult(await host.call("session.query", args)),
    ),
    actionTool(actions.sessionAct, async (args) => {
      const client = await host.open();
      const result = await client.call("session.act", args);
      const event =
        result.status === "waiting-for-person"
          ? " for the confirmation event"
          : " for the person's next instruction";
      const applied = result.applied.findLast(({ kind }) => kind !== "rejected");
      const requestId = applied && applied.kind !== "rejected" ? applied.receipt.requestId : null;
      return withImage(client, {
        ...result,
        next:
          result.draftId && requestId
            ? `Show ${result.draftId} with Viewport.showDraft. For a steering reply, acknowledge its messageId once, then call report_applied once with requestId ${requestId} from this act. Wait again using the latest cursor.`
            : `Call ${nextWait(result.cursor)} to wait${event} after completing the current steering request.`,
      });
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
              next: `Message delivered. Read with capture: true before editing a pin or selection. ${liveEditInstructions("mcp")} After replying, call ${actions.sessionWait.name} again.`,
            }
          : result,
      );
    }),
  ];
}
