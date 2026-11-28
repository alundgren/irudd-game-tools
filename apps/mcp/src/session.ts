import { actions } from "@irudd/workshop/actions";
import { readSessionImage, type WorkshopClient } from "@irudd/workshop/client";
import type { SessionImage } from "@irudd/workshop/wire";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { actionTool } from "./actions.js";
import type { HostConnection } from "./connection.js";

function sessionResult(value: Record<string, unknown>): CallToolResult {
  return {
    structuredContent: value,
    content: [{ type: "text", text: JSON.stringify(value, null, 2) }],
  };
}

async function withImage(
  client: WorkshopClient,
  value: Record<string, unknown> & { readonly image?: SessionImage },
) {
  const result = sessionResult(value);
  if (value.image) {
    const bytes = await readSessionImage(client, value.image);
    result.content.push({
      type: "image",
      data: bytes.toString("base64"),
      mimeType: value.image.mediaType,
    });
  }
  return result;
}

export function sessionTools(host: HostConnection) {
  return [
    actionTool(actions.sessionRead, async (args) => {
      const client = await host.open();
      return withImage(client, await client.call("session.read", args));
    }),
    actionTool(actions.sessionQuery, async (args) =>
      sessionResult(await host.call("session.query", args)),
    ),
    actionTool(actions.sessionAct, async (args) => {
      const client = await host.open();
      return withImage(client, await client.call("session.act", args));
    }),
    actionTool(actions.sessionWait, async (args, signal) =>
      sessionResult(await host.wait(args, signal)),
    ),
    actionTool(actions.sessionImage, async (args) =>
      sessionResult(await host.call("session.image", args)),
    ),
  ];
}
