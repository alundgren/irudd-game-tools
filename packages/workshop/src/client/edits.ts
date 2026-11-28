import { randomBytes } from "node:crypto";
import {
  commandFormat,
  commandVersion,
  isJson,
  mergePatch,
  type Json,
  type Operation,
} from "@irudd/document";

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

export { mergePatch };

export function steerOperation(patch: Json): Extract<Operation, { op: "generation.steer" }> {
  return { op: "generation.steer", params: patch, merge: true };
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
