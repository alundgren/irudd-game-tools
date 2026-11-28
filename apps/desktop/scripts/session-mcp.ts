import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isJson, isJsonArray, isJsonObject, type Json } from "@irudd/document";
import { sessionCaptureLongEdge } from "@irudd/workshop/wire";

export function openMcp(
  credential: string,
  env: Record<string, string>,
  name = "workshop-viewport-qa",
  packagedMcp?: string,
) {
  const root = fileURLToPath(new URL("../../../", import.meta.url));
  const child = spawn(
    process.execPath,
    [
      "--import",
      pathToFileURL(join(root, "packages/document/test/support/register.ts")).href,
      packagedMcp ?? join(root, "apps/mcp/src/main.ts"),
      "--credential",
      credential,
    ],
    { env, stdio: ["pipe", "pipe", "inherit"], windowsHide: true },
  );
  const closed = once(child, "close");
  const lines = createInterface({ input: child.stdout });
  const responses = lines[Symbol.asyncIterator]();
  let last = 0;

  async function responseFor(id: number) {
    for (let next = await responses.next(); !next.done; next = await responses.next()) {
      const response: unknown = JSON.parse(next.value);
      if (!isJson(response) || !isJsonObject(response) || response["id"] !== id) continue;
      assert.equal(response["error"], undefined, JSON.stringify(response));
      assert.ok(isJsonObject(response["result"]));
      return response["result"];
    }
    throw new Error("The MCP server closed its output.");
  }

  async function request(method: string, params: object) {
    const id = ++last;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
      return await Promise.race([
        responseFor(id),
        new Promise<never>((_resolve, reject) => {
          timer = setTimeout(() => reject(new Error(`No MCP response for ${method}.`)), 60_000);
        }),
      ]);
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    async start() {
      const result = await request("initialize", {
        protocolVersion: "2025-11-25",
        capabilities: {},
        clientInfo: { name, version: "1" },
      });
      child.stdin.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\n');
      return result;
    },
    tools: () => request("tools/list", {}),
    async call(name: string, args: object = {}, allowError = false) {
      const result = await request("tools/call", { name, arguments: args });
      if (!allowError) assert.ok(!result["isError"], JSON.stringify(result));
      return result;
    },
    async close() {
      lines.close();
      child.stdin.end();
      const timer = setTimeout(() => child.kill(), 3_000);
      try {
        await closed;
      } finally {
        clearTimeout(timer);
      }
    },
  };
}

export function inlineCapture(response: Record<string, Json>): Buffer {
  const content = response["content"];
  assert.ok(isJsonArray(content));
  const image = content.find((item) => isJsonObject(item) && item["type"] === "image");
  assert.ok(isJsonObject(image) && typeof image["data"] === "string");
  assert.equal(image["mimeType"], "image/png");
  const bytes = Buffer.from(image["data"], "base64");
  assert.ok(bytes.length <= 3_750_000);
  assert.ok(Math.max(bytes.readUInt32BE(16), bytes.readUInt32BE(20)) <= sessionCaptureLongEdge);
  return bytes;
}
