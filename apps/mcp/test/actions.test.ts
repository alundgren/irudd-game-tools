import assert from "node:assert/strict";
import { test } from "node:test";
import { actions, exposedActions } from "@irudd/workshop/actions";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { actionTool, catalogTools, registerActions } from "../src/actions.js";
import { HostConnection } from "../src/connection.js";
import { actionBindings } from "../src/registry.js";

const bindings = actionBindings(
  new HostConnection({ kind: "credential", file: "unused" }, undefined),
);

test("MCP binds every exposed catalog action and rejects pending actions", () => {
  assert.deepEqual(
    catalogTools(bindings).map(({ action }) => action),
    exposedActions("mcp"),
  );
  assert.throws(() => catalogTools(bindings.slice(1)), /no MCP handler/);
  const pending = { ...actions.document, pending: true } as const;
  assert.throws(() => actionTool(pending, async () => ({ content: [] })), /unavailable/);
  const server = new Server(
    { name: "catalog-test", version: "1" },
    { capabilities: { tools: {} } },
  );
  const binding = bindings[0];
  assert.ok(binding);
  assert.throws(() => registerActions(server, [{ ...binding, action: pending }]), /unavailable/);
});

function checkFiniteEnums(value: unknown, path: string): void {
  if (typeof value !== "object" || value === null) return;
  const variants: unknown = Reflect.get(value, "enum");
  if (Array.isArray(variants))
    for (const variant of variants)
      assert.ok(
        variant !== "NaN" && variant !== "Infinity" && variant !== "-Infinity",
        `${path} advertises ${String(variant)}`,
      );
  for (const [key, field] of Object.entries(value)) checkFiniteEnums(field, `${path}.${key}`);
}

test("listed inputs reject nonfinite values and describe each parameter", () => {
  const empty = { type: "object", properties: {}, additionalProperties: false };
  for (const { tool } of catalogTools(bindings)) {
    const schema = tool.inputSchema;
    checkFiniteEnums(schema, tool.name);
    if (!Object.keys(schema.properties ?? {}).length) assert.deepEqual(schema, empty);
    for (const [name, field] of Object.entries(schema.properties ?? {}))
      assert.ok(
        typeof field === "object" &&
          field !== null &&
          "description" in field &&
          typeof field.description === "string",
        `${tool.name}.${name} needs a description`,
      );
  }
  const byName = new Map(bindings.map(({ tool }) => [tool.name, tool]));
  const inspect = byName.get(actions.reviewInspect.name)?.inputSchema;
  assert.ok(inspect);
  assert.match(
    JSON.stringify(inspect.properties?.["shots"]),
    /"time":\{"type":"number","minimum":0,"maximum":1\}/,
  );
  const art = byName.get(actions.artSubmit.name)?.inputSchema;
  assert.ok(art);
  assert.match(JSON.stringify(art.properties?.["height"]), /"minimum":0\.15,"maximum":6/);
  for (const action of [actions.propose, actions.refine])
    assert.match(
      byName.get(action.name)?.description ?? "",
      /exactly one of ops, document or steer/,
    );
  assert.match(byName.get(actions.edit.name)?.description ?? "", /Needs direct-edit permission/);
});
