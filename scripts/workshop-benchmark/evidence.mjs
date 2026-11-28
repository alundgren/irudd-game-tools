import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

export function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

function usage(freshInputTokens, cacheWriteInputTokens, cacheReadInputTokens, outputTokens) {
  const input = [freshInputTokens, cacheWriteInputTokens, cacheReadInputTokens];
  return {
    freshInputTokens,
    cacheWriteInputTokens,
    cacheReadInputTokens,
    inputTokens: input.every(Number.isSafeInteger)
      ? input.reduce((left, right) => left + right)
      : null,
    outputTokens,
  };
}

function modelUsage(value) {
  return usage(
    value.inputTokens,
    value.cacheCreationInputTokens ?? 0,
    value.cacheReadInputTokens ?? 0,
    value.outputTokens,
  );
}

export function readTrace(path) {
  const bytes = readFileSync(path);
  const lines = bytes.toString("utf8").split(/\r?\n/);
  const events = [];
  for (const [index, line] of lines.entries()) {
    if (!line.trim()) continue;
    try {
      events.push(JSON.parse(line));
    } catch (error) {
      if (index !== lines.length - 1) throw error;
    }
  }
  const calls = new Map();
  const results = new Map();
  const assistantModels = new Set();
  for (const event of events) {
    if (event.type === "assistant") assistantModels.add(event.message.model);
    for (const block of event.message?.content ?? []) {
      if (event.type === "assistant" && block.type === "tool_use") calls.set(block.id, block);
      if (event.type === "user" && block.type === "tool_result")
        results.set(block.tool_use_id, block);
    }
  }
  const result = events.findLast((event) => event.type === "result");
  return {
    transcriptSha256: sha256(bytes),
    calls: [...calls.values()],
    results,
    assistantModels: [...assistantModels],
    mcpStatus:
      events
        .find((event) => event.subtype === "init")
        ?.mcp_servers?.find((server) => server.name === "irudd")?.status ??
      "missing from the init event",
    answer: result?.result ?? "",
    error:
      result?.errors?.join("\n") || (result?.is_error ? result.result || result.subtype : null),
    result,
  };
}

export function measure(trace, model) {
  const { result, assistantModels, calls } = trace;
  assert.equal(trace.mcpStatus, "connected", `Claude Code MCP: ${trace.mcpStatus}`);
  assert.ok(result, "Claude Code transcript lacks a final result.");
  assert.deepEqual(assistantModels, [model], "All assistant turns must use the task model.");
  const reported = result.usage;
  assert.ok(reported && result.modelUsage?.[model], "Claude Code did not report task model usage.");
  const tokens = usage(
    reported.input_tokens,
    reported.cache_creation_input_tokens ?? 0,
    reported.cache_read_input_tokens ?? 0,
    reported.output_tokens,
  );
  assert.ok(
    Object.values(tokens).every((value) => Number.isSafeInteger(value) && value >= 0) &&
      tokens.inputTokens > 0 &&
      tokens.outputTokens > 0,
    "Task model tokens must be valid counts.",
  );
  assert.deepEqual(
    tokens,
    modelUsage(result.modelUsage[model]),
    "Final usage must match the task model.",
  );
  assert.ok(
    Number.isFinite(result.total_cost_usd) && result.total_cost_usd >= 0,
    "Missing Claude Code cost.",
  );
  const auxiliaryUsage = Object.fromEntries(
    Object.entries(result.modelUsage)
      .filter(([name]) => name !== model)
      .map(([name, value]) => [name, modelUsage(value)]),
  );
  return {
    transcriptSha256: trace.transcriptSha256,
    assistantModels,
    resultSubtype: result.subtype,
    toolCalls: calls.length,
    toolNames: calls.map(({ name }) => name),
    ...tokens,
    auxiliaryUsage,
    totalCostUsd: result.total_cost_usd,
  };
}

function median(values) {
  if (!values.length) return null;
  const ordered = [...values].sort((left, right) => left - right);
  return (
    (ordered[Math.floor((ordered.length - 1) / 2)] + ordered[Math.floor(ordered.length / 2)]) / 2
  );
}

function sum(rows, key) {
  return rows.length && rows.every((row) => Number.isFinite(row[key]))
    ? rows.reduce((total, row) => total + row[key], 0)
    : null;
}

export function summarize(summary, setupOnly) {
  const runs = summary.tasks.flatMap((task) => task.runs);
  summary.roundTimings = Array.from({ length: summary.repetitions }, (_, index) => {
    const rows = runs.filter((run) => run.repetition === index + 1);
    return {
      repetition: index + 1,
      profile: index === 0 ? "cold" : "warm",
      ...Object.fromEntries(
        ["setupMs", "claudeMs", "wallMs"].map((key) => [
          key,
          rows.length === summary.tasks.length ? sum(rows, key) : null,
        ]),
      ),
    };
  });
  if (setupOnly) return;
  const tokenFields = [
    "freshInputTokens",
    "cacheWriteInputTokens",
    "cacheReadInputTokens",
    "inputTokens",
    "outputTokens",
  ];
  summary.totals = Object.fromEntries(
    [...tokenFields, "totalCostUsd"].map((key) => [key, sum(runs, key)]),
  );
  for (const task of summary.tasks) {
    const scored = task.runs.filter((run) => run.verified);
    task.medians = Object.fromEntries(
      ["toolCalls", ...tokenFields, "totalCostUsd", "setupMs", "claudeMs", "wallMs", "completed", "drafted"].map((key) => [
        key,
        scored.length === summary.repetitions &&
        scored.every((run) =>
          key === "completed" || key === "drafted" ? typeof run[key] === "boolean" : Number.isFinite(run[key]),
        )
          ? median(scored.map((run) => Number(run[key])))
          : null,
      ]),
    );
    const criteria = new Set(scored.flatMap((run) => Object.keys(run.verified)));
    task.medians.criteria = Object.fromEntries(
      [...criteria].map((key) => [
        key,
        {
          passed: scored.filter((run) => run.verified[key] === true).length,
          trials: scored.length,
        },
      ]),
    );
    task.completions = scored.filter((run) => run.completed).length;
    task.draftedForReview = scored.filter((run) => run.drafted).length;
  }
}
