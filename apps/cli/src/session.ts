import { randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { decodeWith } from "@irudd/document";
import { actions } from "@irudd/workshop/actions";
import { readSessionImage, waitForSession, type WorkshopClient } from "@irudd/workshop/client";
import { methodParams, sessionWaitMs, type SessionWaitRequest } from "@irudd/workshop/wire";
import type { Schema } from "effect";
import {
  actionVerb,
  exit,
  integer,
  list,
  parseJson,
  positional,
  text,
  UsageError,
  withClient,
  type Context,
  type Verb,
} from "./commands.js";

const captureFile = {
  "capture-file": { type: "string", value: "png", help: "Write the capture to a new PNG file." },
} as const;

const subcommands = [
  {
    ...actionVerb(actions.sessionRead),
    options: {
      ...captureFile,
      capture: {
        type: "boolean",
        help: "Capture the live viewport to a PNG file. Includes overlays while the window is visible.",
      },
      "capture-scene": {
        type: "boolean",
        help: "Capture the rendered scene without window overlays.",
      },
    },
  },
  { ...actionVerb(actions.sessionQuery), options: {} },
  {
    ...actionVerb(actions.sessionAct),
    options: {
      ...captureFile,
      document: { type: "string", value: "id", help: "Use the document ID from the latest read." },
      revision: {
        type: "string",
        value: "rev",
        help: "Use the revision from the latest read to submit edits.",
      },
      intent: {
        type: "string",
        value: "look|point|draft",
        help: "Use look for the camera and view, point for pins and pointing, or draft to submit edits.",
      },
      "new-draft": { type: "boolean", help: "Replace your pending draft." },
    },
  },
  {
    ...actionVerb(actions.sessionWait),
    options: {
      for: {
        type: "string",
        value: "kind",
        multiple: true,
        help: "Filter by event kind. Repeat for more.",
      },
      timeout: {
        type: "string",
        value: "seconds",
        help: "Stop waiting after this many whole seconds and exit 2. The default is to wait for an event.",
      },
    },
  },
  { ...actionVerb(actions.sessionImage), options: captureFile },
] as const;

function checked<S extends Schema.Decoder<unknown>>(schema: S, input: unknown): S["Type"] {
  const result = decodeWith(schema, input);
  if (!result.ok)
    throw new UsageError(result.diagnostics.map((diagnostic) => diagnostic.message).join("\n"));
  return result.value;
}

async function saveImage(context: Context, client: WorkshopClient, id: string) {
  const { image, bytes } = await readSessionImage(client, id);
  const file = path.resolve(
    text(context, "capture-file") ?? path.join(os.tmpdir(), `irudd-session-${randomUUID()}.png`),
  );
  fs.writeFileSync(file, bytes, { flag: "wx", mode: 0o600 });
  return { ...image, path: file };
}

async function waitUntilEvent(
  client: WorkshopClient,
  input: SessionWaitRequest,
  timeout: string | undefined,
) {
  const deadline =
    timeout === undefined ? Infinity : performance.now() + 1000 * integer(timeout, "--timeout");
  if (timeout !== undefined && !Number.isSafeInteger(Math.floor(deadline)))
    throw new UsageError("--timeout is too large.");
  let after = input.after;
  for (;;) {
    const timeoutMs = Math.min(sessionWaitMs, Math.max(0, Math.ceil(deadline - performance.now())));
    const result = await waitForSession(client, { ...input, after, timeoutMs });
    if (result.event || performance.now() >= deadline) return result;
    after = result.cursor;
  }
}

async function runSession(
  context: Context,
  command: string,
  client: WorkshopClient,
): Promise<number> {
  const output = (value: unknown) => context.out(JSON.stringify(value));
  switch (command) {
    case "read": {
      const result = await client.call("session.read", {
        capture:
          context.options["capture-scene"] === true
            ? "scene"
            : context.options["capture"] === true || text(context, "capture-file") !== undefined,
      });
      output(
        result.image
          ? { ...result, image: await saveImage(context, client, result.image.id) }
          : result,
      );
      return exit.ok;
    }
    case "query":
      output(
        await client.call("session.query", {
          query: parseJson(positional(context, 1, "query-json"), "Query"),
        }),
      );
      return exit.ok;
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
      const result = await client.call("session.act", input);
      output(
        result.image
          ? { ...result, image: await saveImage(context, client, result.image.id) }
          : result,
      );
      return exit.ok;
    }
    case "wait": {
      const kinds = list(context, "for");
      const input = checked(methodParams["session.wait"], {
        after: positional(context, 1, "cursor"),
        ...(kinds.length ? { for: kinds } : {}),
      });
      const result = await waitUntilEvent(client, input, text(context, "timeout"));
      output(result);
      return result.event ? exit.ok : exit.usage;
    }
    case "image": {
      const { id } = checked(methodParams["session.image"], {
        id: positional(context, 1, "capture-id"),
        offset: 0,
      });
      output(await saveImage(context, client, id));
      return exit.ok;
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
  options: Object.fromEntries(subcommands.flatMap(({ options }) => Object.entries(options))),
  async run(context) {
    const command = positional(context, 0, "session command");
    const action = subcommands.find((entry) => entry.name === `session ${command}`);
    if (!action) throw new UsageError(`Unknown session command ${command}.`);
    if (context.positionals.length > (action.args ? 2 : 1))
      throw new UsageError(`Too many arguments for ${action.name}.`);
    for (const key of Object.keys(sessionVerb.options))
      if (context.options[key] !== undefined && !Object.hasOwn(action.options, key))
        throw new UsageError(`--${key} is unavailable for ${action.name}.`);
    return withClient(context, (client) => runSession(context, command, client));
  },
};
