import assert from "node:assert/strict";
import { test } from "node:test";
import { characterOpenTickets } from "../../src/main/character-open-ticket.js";

test("a file pick is single use and belongs to the project that opened the picker", async () => {
  const original = {};
  let project = original;
  const tickets = characterOpenTickets(
    () => project,
    async () => "Juniper.irudd-character",
  );
  const first = await tickets.pick();
  assert.equal(first?.name, "Juniper.irudd-character");
  assert.throws(() => tickets.take("a path from the renderer"), /Choose a character file/);
  assert.equal(tickets.take(first?.ticket).project, original);
  assert.throws(() => tickets.take(first?.ticket), /Choose a character file/);
  const next = await tickets.pick();
  project = {};
  assert.throws(() => tickets.take(next?.ticket), /current project/);
});

test("a cancelled or superseded picker cannot leave an import ticket", async () => {
  const project = {};
  const first = Promise.withResolvers<string>();
  const second = Promise.withResolvers<string | undefined>();
  const choices = [first.promise, second.promise];
  const tickets = characterOpenTickets(
    () => project,
    async () => choices.shift(),
  );
  const older = tickets.pick();
  const newer = tickets.pick();
  first.resolve("Juniper.irudd-character");
  second.resolve(undefined);
  assert.equal(await older, null);
  assert.equal(await newer, null);
  assert.throws(() => tickets.take(undefined), /Choose a character file/);
});
