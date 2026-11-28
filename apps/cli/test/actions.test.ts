import assert from "node:assert/strict";
import { test } from "node:test";
import { actions, exposedActions } from "@irudd/workshop/actions";
import { actionVerb } from "../src/commands.js";
import { validateCliBindings, verbs } from "../src/verbs.js";

test("the CLI binds every exposed catalog action and no pending action", () => {
  validateCliBindings(verbs);
  const bound = verbs.flatMap((verb) => [
    verb.action,
    ...(verb.subcommands ?? []).map(({ action }) => action),
  ]);
  assert.deepEqual(
    new Set(bound.filter((action) => action !== undefined)),
    new Set(exposedActions("cli")),
  );
  assert.throws(() => actionVerb({ ...actions.document, pending: true }), /unavailable/);
});
