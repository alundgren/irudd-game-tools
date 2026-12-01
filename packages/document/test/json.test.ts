import { test } from "node:test";
import assert from "node:assert/strict";
import { mergeDiff, mergePatch, type Json } from "@irudd/document";

test("a merge diff carries only what changed and rebuilds the target", () => {
  const from: Json = {
    style: { necklace: "None", metal: "Silver" },
    body: { height: 1, waist: -0.4 },
    hair: "Bob",
    tags: ["a", "b"],
  };
  const to: Json = {
    style: { necklace: "Teardrop", metal: "Silver" },
    body: { height: 1 },
    hair: "Braid",
    tags: ["a"],
  };
  const patch = mergeDiff(from, to);
  assert.deepEqual(patch, {
    style: { necklace: "Teardrop" },
    body: { waist: null },
    hair: "Braid",
    tags: ["a"],
  });
  assert.deepEqual(mergePatch(from, patch ?? null), to);
});

test("two diffs from one base stack instead of reverting each other", () => {
  const base: Json = { necklace: "None", metal: "Silver", cloth: "Wool" };
  const first = mergeDiff(base, { ...base, necklace: "Teardrop" });
  const second = mergeDiff(base, { ...base, metal: "Gold" });
  assert.deepEqual(mergePatch(mergePatch(base, first ?? null), second ?? null), {
    necklace: "Teardrop",
    metal: "Gold",
    cloth: "Wool",
  });
});

test("a target that holds null has no merge diff", () => {
  assert.equal(mergeDiff({ colour: "red" }, { colour: null }), undefined);
  assert.equal(mergeDiff({ a: { b: 1 } }, { a: { b: 1 }, c: { d: null } }), undefined);
});
