import { test } from "node:test";
import assert from "node:assert/strict";
import { mergeDiff, mergePatch, rebaseJson, type Json } from "@irudd/document";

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

test("steps computed from one base rebase onto each other, inside lists too", () => {
  const base: Json = {
    style: {
      metal: "Silver",
      tailor: { layers: [{ piece: "trousers", color: "navy", ease: 9 }, { piece: "top" }] },
    },
  };
  const colour: Json = {
    style: {
      metal: "Silver",
      tailor: { layers: [{ piece: "trousers", color: "cream", ease: 9 }, { piece: "top" }] },
    },
  };
  const ease: Json = {
    style: {
      metal: "Silver",
      tailor: { layers: [{ piece: "trousers", color: "navy", ease: 40 }, { piece: "top" }] },
    },
  };
  const metal: Json = {
    style: {
      metal: "Gold",
      tailor: { layers: [{ piece: "trousers", color: "navy", ease: 9 }, { piece: "top" }] },
    },
  };
  let current = rebaseJson(base, base, colour);
  current = rebaseJson(base, current, ease);
  current = rebaseJson(base, current, metal);
  assert.deepEqual(current, {
    style: {
      metal: "Gold",
      tailor: { layers: [{ piece: "trousers", color: "cream", ease: 40 }, { piece: "top" }] },
    },
  });
});

test("a step that resizes a list replaces it, and removed keys stay removed", () => {
  const base: Json = { layers: [1, 2], hat: "Beret", hair: "Bob" };
  const current: Json = { layers: [1, 3], hair: "Bob" };
  assert.deepEqual(rebaseJson(base, current, { layers: [1, 2, 4], hat: "Beret", hair: "Braid" }), {
    layers: [1, 2, 4],
    hair: "Braid",
  });
});
