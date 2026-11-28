import { randomBytes } from "node:crypto";
import { commandFormat, commandVersion, isJson, type Json, type Operation } from "@irudd/document";
import type { CurrentView } from "../contract/project.js";

export function newRequestId(prefix = "req"): string {
  return `${prefix}-${randomBytes(12).toString("hex")}`;
}

export function envelope(
  documentId: string,
  expectedRevision: number,
  command: Record<string, Json>,
  requestId: string,
): Record<string, Json> {
  return {
    format: commandFormat,
    version: commandVersion,
    requestId,
    documentId,
    expectedRevision,
    command,
  };
}

const isObject = (value: Json | undefined): value is { readonly [key: string]: Json } =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export function mergePatch(target: Json, patch: Json): Json {
  if (!isObject(patch)) return patch;
  const result: Record<string, Json> = isObject(target) ? { ...target } : {};
  for (const [key, value] of Object.entries(patch)) {
    if (value === null) delete result[key];
    else result[key] = mergePatch(result[key] ?? null, value);
  }
  return result;
}

export function steerOperation(
  head: CurrentView,
  patch: Json,
): Extract<Operation, { op: "generation.steer" }> | undefined {
  const generation = head.document?.generation;
  return generation && { op: "generation.steer", params: mergePatch(generation.params, patch) };
}

export function assignmentsPatch(assignments: ReadonlyArray<string>): Json {
  let patch: Json = {};
  for (const assignment of assignments) {
    const equals = assignment.indexOf("=");
    if (equals <= 0) throw new Error(`Use key.path=value, not ${assignment}.`);
    const keys = assignment.slice(0, equals).split(".");
    if (keys.some((k) => k.length === 0)) throw new Error(`${assignment} has an empty key.`);
    const raw = assignment.slice(equals + 1);
    let value: Json = raw;
    try {
      const parsed: unknown = JSON.parse(raw);
      if (isJson(parsed)) value = parsed;
    } catch {}
    const nested = keys.reduceRight<Json>((inner, key) => ({ [key]: inner }), value);
    patch = mergePatch(patch, nested);
  }
  return patch;
}
