import { decodeWith } from "@irudd/document";
import type { ActionDefinition } from "@irudd/workshop/actions";
import { WorkshopError } from "@irudd/workshop/client";
import type { Server } from "@modelcontextprotocol/sdk/server/index.js";
import {
  CallToolRequestSchema,
  ErrorCode,
  ListToolsRequestSchema,
  McpError,
  type CallToolResult,
  type Tool,
} from "@modelcontextprotocol/sdk/types.js";
import { Schema } from "effect";

export const text = (value: string, isError = false): CallToolResult => ({
  content: [{ type: "text", text: value }],
  ...(isError ? { isError: true } : {}),
});

export const json = (summary: string, value: unknown, isError = false): CallToolResult =>
  text(`${summary}\n\n${JSON.stringify(value, null, 2)}`, isError);

interface BoundAction {
  readonly action: ActionDefinition;
  readonly tool: Tool;
  call(input: unknown, signal: AbortSignal): Promise<CallToolResult>;
}

export function actionTool<S extends Schema.Decoder<unknown>>(
  action: ActionDefinition<S>,
  run: (input: S["Type"], signal: AbortSignal) => Promise<CallToolResult>,
): BoundAction {
  const { schema, definitions } = Schema.toJsonSchemaDocument(action.input, {
    onExcessProperty: "error",
  });
  const readOnly = action.permission === "read" || action.permission === "render";
  return {
    action,
    tool: {
      name: action.name,
      title: action.title,
      description: action.description,
      inputSchema: {
        ...schema,
        type: "object",
        ...(Object.keys(definitions).length > 0 ? { $defs: definitions } : {}),
      },
      annotations: {
        readOnlyHint: readOnly,
        openWorldHint: false,
        ...(!readOnly ? { destructiveHint: false } : {}),
        ...(action.permission !== "read" && action.permission !== "session-act"
          ? { idempotentHint: true }
          : {}),
      },
    },
    async call(input, signal) {
      const checked = decodeWith(action.input, input);
      if (!checked.ok)
        return json(
          `Invalid arguments for ${action.name}.`,
          { diagnostics: checked.diagnostics },
          true,
        );
      try {
        return await run(checked.value, signal);
      } catch (error) {
        if (error instanceof WorkshopError) {
          const actions = error.detail["actions"];
          const steps = Array.isArray(actions)
            ? actions.filter((value): value is string => typeof value === "string")
            : [];
          return json(
            `${error._tag}: ${error.message}${steps.length ? `\nWhat a person can do:\n${steps.map((step) => `- ${step}`).join("\n")}` : ""}`,
            error.detail,
            true,
          );
        }
        return text(`Failed: ${error instanceof Error ? error.message : String(error)}`, true);
      }
    },
  };
}

export function registerActions(server: Server, actions: ReadonlyArray<BoundAction>): void {
  const byName = new Map(actions.map((action) => [action.tool.name, action]));
  if (byName.size !== actions.length) throw new Error("Workshop MCP action names must be unique.");
  server.setRequestHandler(ListToolsRequestSchema, () => ({
    tools: actions.map(({ tool }) => tool),
  }));
  server.setRequestHandler(CallToolRequestSchema, ({ params }, { signal }) => {
    const action = byName.get(params.name);
    if (!action) throw new McpError(ErrorCode.InvalidParams, `Tool ${params.name} not found`);
    return action.call(params.arguments ?? {}, signal);
  });
}
