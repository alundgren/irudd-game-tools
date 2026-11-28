import { decodeWith, isJsonObject } from "@irudd/document";
import { actions } from "@irudd/workshop/actions";
import { readSessionImage, waitForSession, type WorkshopClient } from "@irudd/workshop/client";
import { methodParams, type SessionImage } from "@irudd/workshop/wire";
import { Schema } from "effect";
import {
  actionVerb,
  exit,
  integer,
  list,
  parseJson,
  positional,
  readJson,
  text,
  UsageError,
  withClient,
  type Context,
  type Verb,
} from "./commands.js";

const subcommands = [
  actions.sessionRead,
  actions.sessionQuery,
  actions.sessionAct,
  actions.sessionWait,
  actions.sessionImage,
].map(actionVerb);

function checked<S extends Schema.Decoder<unknown>>(schema: S, input: unknown): S["Type"] {
  const result = decodeWith(schema, input);
  if (!result.ok)
    throw new UsageError(result.diagnostics.map((diagnostic) => diagnostic.message).join("\n"));
  return result.value;
}

async function inlineImage<T extends { readonly image?: SessionImage }>(
  client: WorkshopClient,
  result: T,
) {
  if (!result.image) return result;
  const bytes = await readSessionImage(client, result.image);
  return { ...result, image: { ...result.image, base64: bytes.toString("base64") } };
}

function savedImage(context: Context) {
  const { id, offset } = checked(methodParams["session.image"], {
    id: positional(context, 1, "capture-id"),
    offset: integer(text(context, "offset") ?? "0", "--offset"),
  });
  const from = text(context, "from");
  if (from === undefined)
    throw new UsageError("Use --from <file> with saved session read or act JSON.");
  const saved = readJson(from, "session result");
  const image = isJsonObject(saved) ? saved["image"] : undefined;
  if (
    !isJsonObject(image) ||
    image["id"] !== id ||
    image["mediaType"] !== "image/png" ||
    typeof image["base64"] !== "string"
  )
    throw new UsageError(`No PNG capture ${id} in ${from}.`);
  const bytes = Buffer.from(image["base64"], "base64");
  if (bytes.length !== image["byteLength"])
    throw new UsageError(`Incomplete PNG capture in ${from}.`);
  if (offset >= bytes.length) throw new UsageError("The offset is outside the viewport image.");
  return {
    id,
    offset,
    mediaType: "image/png",
    byteLength: bytes.length,
    base64: bytes.toString("base64", offset),
    done: true,
  };
}

async function runSession(context: Context, command: string, client: WorkshopClient) {
  switch (command) {
    case "read":
      return inlineImage(
        client,
        await client.call("session.read", { capture: context.options["capture"] === true }),
      );
    case "query":
      return client.call("session.query", {
        query: parseJson(positional(context, 1, "query-json"), "Query"),
      });
    case "act": {
      const documentId = text(context, "document");
      const revision = text(context, "revision");
      const intent = text(context, "intent");
      if (documentId === undefined && revision !== undefined)
        throw new UsageError("--revision needs --document.");
      const stamp =
        documentId === undefined
          ? null
          : {
              documentId,
              ...(revision === undefined ? {} : { revision: integer(revision, "--revision") }),
            };
      const input = checked(methodParams["session.act"], {
        stamp,
        steps: parseJson(positional(context, 1, "steps-json"), "Steps"),
        newDraft: context.options["new-draft"] === true,
        ...(intent === undefined ? {} : { intent }),
      });
      return inlineImage(client, await client.call("session.act", input));
    }
    case "wait": {
      const kinds = list(context, "for");
      const timeout = text(context, "timeout-ms");
      return waitForSession(
        client,
        checked(methodParams["session.wait"], {
          after: positional(context, 1, "cursor"),
          ...(kinds.length ? { for: kinds } : {}),
          ...(timeout === undefined ? {} : { timeoutMs: integer(timeout, "--timeout-ms") }),
        }),
      );
    }
    default:
      throw new UsageError(`Unknown session command ${command}.`);
  }
}

export const sessionVerb: Verb = {
  name: "session",
  args: "<read|query|act|wait|image>",
  summary: "Read, act or wait in the live workshop",
  subcommands,
  details:
    "Session commands print JSON. Save read or act output to use its captured PNG with session image.",
  options: {
    capture: {
      type: "boolean",
      help: "Include the live viewport PNG as base64 with session read.",
    },
    document: { type: "string", value: "id", help: "Set the document ID for session act." },
    revision: { type: "string", value: "rev", help: "Set the document revision for session act." },
    intent: { type: "string", value: "look|point|draft", help: "Set the intent for session act." },
    "new-draft": { type: "boolean", help: "Replace your pending draft with session act." },
    for: {
      type: "string",
      value: "kind",
      multiple: true,
      help: "Filter session wait by event kind (state, steer, takeover, confirm or act). Repeat for more.",
    },
    "timeout-ms": {
      type: "string",
      value: "ms",
      help: "Set the session wait timeout in milliseconds (default and maximum 50000).",
    },
    from: {
      type: "string",
      value: "file",
      help: "Read the capture from saved JSON with session image.",
    },
    offset: {
      type: "string",
      value: "bytes",
      help: "Start reading the capture at this byte offset (default 0).",
    },
  },
  async run(context) {
    const command = positional(context, 0, "session command");
    const action = subcommands.find((entry) => entry.name === `session ${command}`);
    if (!action) throw new UsageError(`Unknown session command ${command}.`);
    if (context.positionals.length > (action.args ? 2 : 1))
      throw new UsageError(`Too many arguments for ${action.name}.`);
    if (command === "image") {
      context.out(JSON.stringify(savedImage(context), null, 2));
      return exit.ok;
    }
    return withClient(context, async (client) => {
      context.out(JSON.stringify(await runSession(context, command, client), null, 2));
      return exit.ok;
    });
  },
};
