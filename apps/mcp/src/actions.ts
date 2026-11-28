import { decodeWith } from "@irudd/document";
import { exposedActions, mcpDescription, type ActionDefinition } from "@irudd/workshop/actions";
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

export interface BoundAction {
  readonly action: ActionDefinition;
  readonly tool: Tool;
  call(input: unknown, signal: AbortSignal): Promise<CallToolResult>;
}

function propertyDescriptions(properties: object): Record<string, object> {
  return Object.fromEntries(
    Object.entries(properties).map(([key, property]: [string, unknown]): [string, object] => {
      if (typeof property !== "object" || property === null)
        throw new Error(`Expected an object schema for MCP parameter ${key}.`);
      const field =
        "type" in property && property.type === "array" && !("items" in property)
          ? { ...property, items: {} }
          : property;
      if (!("allOf" in field) || !Array.isArray(field.allOf)) return [key, field];
      const { allOf, ...shape } = field;
      const annotation = allOf.find(
        (branch: unknown): branch is { readonly description: string } =>
          typeof branch === "object" &&
          branch !== null &&
          "description" in branch &&
          typeof branch.description === "string" &&
          Object.keys(branch).length === 1,
      );
      if (!annotation) return [key, field];
      const constraints = allOf.filter((branch: unknown) => branch !== annotation);
      return [
        key,
        {
          ...shape,
          description: annotation.description,
          ...(constraints.length ? { allOf: constraints } : {}),
        },
      ];
    }),
  );
}

export function actionTool<S extends Schema.Decoder<unknown>>(
  action: ActionDefinition<S>,
  run: (input: S["Type"], signal: AbortSignal) => Promise<CallToolResult>,
): BoundAction {
  assertMcpAction(action);
  const { schema, definitions } = Schema.toJsonSchemaDocument(action.mcpInput ?? action.input, {
    onExcessProperty: "error",
  });
  const properties = schema["properties"];
  const readOnly = action.permission === "read" || action.permission === "render";
  return {
    action,
    tool: {
      name: action.name,
      title: action.title,
      description: mcpDescription(action),
      inputSchema: {
        ...(schema["type"] === "object" ? schema : { properties: {}, additionalProperties: false }),
        type: "object",
        ...(typeof properties === "object" && properties !== null
          ? { properties: propertyDescriptions(properties) }
          : {}),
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

function assertMcpAction(action: ActionDefinition): void {
  if (action.pending || !action.mcp) throw new Error(`${action.name} is unavailable on MCP.`);
}

export function catalogTools(bindings: ReadonlyArray<BoundAction>): ReadonlyArray<BoundAction> {
  const byAction = new Map(bindings.map((binding) => [binding.action, binding]));
  if (byAction.size !== bindings.length) throw new Error("Workshop MCP actions must be unique.");
  const listed = exposedActions("mcp").map((action) => {
    const binding = byAction.get(action);
    if (!binding) throw new Error(`${action.name} has no MCP handler.`);
    byAction.delete(action);
    return binding;
  });
  if (byAction.size !== 0) throw new Error("Found an MCP handler outside the exposed catalog.");
  return listed;
}

export function registerActions(server: Server, bindings: ReadonlyArray<BoundAction>): void {
  for (const { action } of bindings) assertMcpAction(action);
  const actions = catalogTools(bindings);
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
