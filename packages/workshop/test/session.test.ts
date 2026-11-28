import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test, type TestContext } from "node:test";
import { documentJson } from "@irudd/document";
import type { WorkshopClient } from "@irudd/workshop/client";
import {
  sessionStepsBytes,
  viewportLabel,
  type SessionDocumentRequest,
  type SessionView,
} from "@irudd/workshop/wire";
import { readZipDirectory, readZipEntry } from "../src/service/zip.js";
import { docId, request, requestId } from "./support/fixtures.js";
import {
  attachedWindow,
  completed,
  edit,
  makeView,
  marker,
  reply,
  sculptor,
  sessionRig,
  sessionPngBytes,
  stamp,
  tagged,
} from "./support/session.js";

const chat = "Try the side view before drafting.";
const steps = [{ ref: viewportLabel, action: "point", args: ["p-trunk"] }];

test("a document refusal returns a failed act and publishes the reason to the window", async (t) => {
  const { host, agent } = await sessionRig(t);
  let refusal: string | undefined;
  const local = host.registerWindow({
    request(job) {
      return (
        job.kind !== "act" ||
        local.respond(
          reply(job, {
            ...completed([edit("p-missing", "Missing part")]),
            result: { ok: true },
            activity: "Rename part",
          }),
        )
      );
    },
    event({ change }) {
      if (change.kind === "state" && change.state.activity.at(-1)?.kind === "refused")
        refusal = change.state.activity.at(-1)?.label;
    },
  });
  local.publish({ windowId: local.windowId, view: makeView("refusal") });
  const result = await agent.call("session.act", { stamp, steps, intent: "draft" });
  assert.equal(result.status, "failed");
  assert.equal(result.reason?._tag, "SessionEditRefused");
  assert.match(result.reason?.message ?? "", /missing/i);
  assert.equal(Reflect.get(Object(result.result), "ok"), false);
  assert.match(refusal ?? "", /^Rename part was refused: /);
});

test("edit receipts and live reads report affected parts and active operations", async (t) => {
  const { host, agent, person, parts } = await sessionRig(t);
  const part = parts.at(-1);
  assert.ok(part);
  const policy = await person.call("apply", {
    request: request(1, { type: "policy.set", agentDirectEdit: true }),
  });
  assert.equal(policy.kind, "committed");
  const operations = [{ label: "Building GLB", cancellable: true }];
  let view: SessionView = { ...makeView("affected"), operations };
  const local = host.registerWindow({
    request(job) {
      if (job.kind === "read")
        return local.respond(reply(job, { kind: "read", view, snapshot: 1 }));
      if (job.kind !== "act") return true;
      return local.respond(
        reply(
          job,
          completed([
            {
              requestId: requestId("affected"),
              command: {
                type: "edit",
                ops: [{ op: "part.set", part, set: { color: "#7236bf" } }],
              },
            },
          ]),
        ),
      );
    },
    event({ change }) {
      if (change.kind === "state" && change.state.stamp?.documentId === docId)
        view = { ...view, stamp: change.state.stamp };
    },
  });
  local.publish({ windowId: local.windowId, view });
  const result = await agent.call("session.act", { stamp, steps, intent: "draft" });
  const receipt = result.applied[0];
  assert.ok(receipt?.kind === "committed");
  assert.deepEqual(receipt.receipt.affectedParts, [part]);
  const read = await agent.call("session.read", {});
  assert.deepEqual(read.state.stamp, result.stamp);
  assert.deepEqual(read.state.affectedParts, [part]);
  assert.deepEqual(read.state.operations, operations);
  const repeated = await agent.call("session.act", { stamp: result.stamp, steps, intent: "draft" });
  assert.equal(repeated.status, "completed");
  assert.equal(repeated.submitted, false);
  assert.equal(Reflect.get(Object(repeated.result), "unchanged"), true);
});

function sqliteDump(file: string): string {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    const schema = db.prepare("SELECT name, sql FROM sqlite_schema WHERE type = 'table'").all();
    const tables = schema.map(({ name }) => {
      assert.equal(typeof name, "string");
      const identifier = '"' + String(name).replaceAll('"', '""') + '"';
      return db
        .prepare(`SELECT * FROM ${identifier}`)
        .all()
        .map((row) =>
          Object.fromEntries(
            Object.entries(row).map(([key, value]) => [
              key,
              value instanceof Uint8Array ? Buffer.from(value).toString("utf8") : value,
            ]),
          ),
        );
    });
    return JSON.stringify({ schema, tables });
  } finally {
    db.close();
  }
}

function rawFiles(directory: string): ReadonlyArray<string> {
  return fs
    .readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => path.join(entry.parentPath, entry.name));
}

async function removePresence(
  t: TestContext,
  agent: WorkshopClient,
  observer: WorkshopClient,
  mode: string,
) {
  const { state } = await observer.call("session.read", {});
  assert.ok(state.participants.some(({ actor }) => actor.id === sculptor.id));
  const removal = observer.call("session.wait", {
    after: state.cursor,
    for: ["state"],
    timeoutMs: 1_000,
  });
  const started = performance.now();
  agent.close();
  const { event } = await removal;
  const elapsed = performance.now() - started;
  assert.ok(event?.change.kind === "state");
  assert.ok(!event.change.state.participants.some(({ actor }) => actor.id === sculptor.id));
  assert.ok(elapsed < 1_000);
  t.diagnostic(`${mode} presence cleared in ${elapsed.toFixed(1)} ms`);
}

test(
  "both registration modes keep live state out of the project, host files and archive",
  { timeout: 15_000 },
  async (t) => {
    const rig = await sessionRig(t);
    const { host, person, observer, parts } = rig;
    const attached = await rig.open();
    const agent = rig.agent;
    let view = makeView("local");
    let reads = 0;
    const png = sessionPngBytes(1_048_600);
    const local = host.registerWindow({
      request(job) {
        if (job.kind === "read")
          return local.respond(
            reply(job, {
              kind: "read",
              view,
              snapshot: ++reads,
              ...(job.capture ? { imagePng: png.toString("base64") } : {}),
            }),
          );
        if (job.kind === "query")
          return local.respond(reply(job, { kind: "query", result: job.query.query }));
        if (job.kind === "act")
          return local.respond(reply(job, completed([edit(parts[0], "Local edit")])));
        return true;
      },
      event() {},
    });
    local.publish({ windowId: local.windowId, view, activity: marker + "local-input" });
    await assert.rejects(attached.call("session.serve", {}), tagged("WindowAlreadyRegistered"));
    await assert.rejects(
      person.call("session.publish", { windowId: local.windowId, view }),
      tagged("Forbidden"),
    );
    await assert.rejects(
      agent.call("session.publish", { windowId: local.windowId, view }),
      tagged("Forbidden"),
    );
    await assert.rejects(agent.call("session.serve", {}), tagged("Forbidden"));
    await assert.rejects(
      agent.call("session.act", { stamp, steps: ["\u00e5".repeat(sessionStepsBytes / 2)] }),
      tagged("InvalidArgument"),
    );
    assert.equal((await agent.call("session.read", {})).snapshot, 1);
    view = { ...view, tool: marker + "live-unpublished-tool" };
    const live = await agent.call("session.read", { capture: true });
    assert.equal(live.snapshot, 2);
    assert.equal(live.state.tool, view.tool);
    assert.ok(live.image);
    await assert.rejects(
      observer.call("session.image", { id: live.image.id, offset: 0 }),
      tagged("SessionImageMissing"),
    );
    const first = await agent.call("session.image", { id: live.image.id, offset: 0 });
    const second = await agent.call("session.image", { id: live.image.id, offset: 1024 * 1024 });
    assert.equal(first.done, false);
    assert.equal(second.done, true);
    assert.deepEqual(
      Buffer.concat([Buffer.from(first.base64, "base64"), Buffer.from(second.base64, "base64")]),
      png,
    );
    const query = { ref: viewportLabel };
    assert.deepEqual(await agent.call("session.query", { query }), { result: query });
    const proposal = await agent.call("session.act", { stamp, steps, intent: "draft" });
    assert.ok(proposal.draftId && proposal.submitted);
    await removePresence(t, agent, observer, "in-process");

    local.close();
    const obsolete = await attached.call("session.serve", {});
    const replacement = await rig.open();
    view = makeView("attached");
    const responses: Promise<unknown>[] = [];
    const served = await attachedWindow(replacement, (job) => {
      if (job.kind === "cancel") return;
      const result =
        job.kind === "read"
          ? ({ kind: "read", view, snapshot: ++reads } as const)
          : job.kind === "query"
            ? ({ kind: "query", result: { received: job.query.query } } as const)
            : completed([edit(parts[1], "Attached edit")]);
      responses.push(replacement.call("session.respond", reply(job, result)));
    });
    assert.notEqual(served.windowId, obsolete.windowId);
    await assert.rejects(
      attached.call("session.publish", { windowId: obsolete.windowId, view }),
      tagged("Forbidden"),
    );
    await replacement.call("session.publish", {
      windowId: served.windowId,
      view,
      activity: marker + "remote-input",
    });
    const nextAgent = await rig.openAgent();
    const remoteRead = await nextAgent.call("session.read", {});
    assert.equal(remoteRead.state.windowId, served.windowId);
    assert.deepEqual(remoteRead.state.pins, view.pins);
    assert.deepEqual(await nextAgent.call("session.query", { query }), {
      result: { received: query },
    });
    const sent = await person.call("steer.send", {
      agent: sculptor.id,
      requestId: requestId("chat"),
      text: chat,
      documentId: docId,
    });
    assert.deepEqual((await nextAgent.call("session.read", {})).steering, {
      messageId: sent.messageId,
      text: chat,
    });
    const afterSteering = (await nextAgent.call("session.read", {})).state.cursor;
    await nextAgent.call("inbox.ack", { messageId: sent.messageId });
    assert.equal((await nextAgent.call("session.read", {})).steering, undefined);
    assert.equal(
      (
        await nextAgent.call("session.wait", {
          after: afterSteering,
          for: ["steer"],
          timeoutMs: 20,
        })
      ).event,
      null,
    );
    assert.equal(
      (await nextAgent.call("session.act", { stamp, steps, intent: "draft" })).draftId,
      proposal.draftId,
    );
    await removePresence(t, nextAgent, observer, "attached");
    const archive = path.join(rig.root, "fixture.irudd-character");
    await person.call("document.save", { documentId: docId, path: archive });
    const oldCursor = (await person.call("session.read", {})).state.cursor;
    assert.ok(
      (await Promise.all(responses)).every(
        (response) => JSON.stringify(response) === '{"accepted":true}',
      ),
    );

    const savedFiles = [...rawFiles(rig.project), ...rawFiles(rig.stateDir)];
    for (const file of savedFiles) {
      const raw = fs.readFileSync(file);
      assert.ok(!raw.includes(marker), `session state persisted to ${path.basename(file)}`);
      assert.ok(!raw.includes(served.windowId), `window ID persisted to ${path.basename(file)}`);
    }
    await rig.close();
    const dumps = [
      sqliteDump(path.join(rig.project, "workshop.sqlite")),
      sqliteDump(path.join(host.files.dir, "steering.sqlite")),
      sqliteDump(path.join(host.files.dir, "art.sqlite")),
    ];
    const bytes = fs.readFileSync(archive);
    const contents = readZipDirectory(bytes).map((entry) =>
      Buffer.from(readZipEntry(bytes, entry)).toString("utf8"),
    );
    assert.ok(dumps[1]?.includes(chat));
    for (const saved of [...dumps, ...contents]) {
      assert.ok(!saved.includes(marker));
      assert.doesNotMatch(
        saved,
        /"(?:windowId|participants|preview|pins|activity|camera|selection|driver|pendingConfirm|controlSince)":/u,
      );
    }
    t.diagnostic(
      `Scanned ${savedFiles.length} live project/state files, all tables in 3 SQLite stores, and ${contents.length} archive entries`,
    );
    const restarted = await rig.restart();
    const after = await restarted.call("session.read", {});
    assert.equal(after.snapshot, null);
    assert.equal(after.state.windowId, null);
    assert.equal(after.state.stage, null);
    assert.deepEqual(after.state.participants, []);
    assert.deepEqual(after.state.activity, []);
    assert.deepEqual(after.state.pins, []);
    assert.equal(after.state.pendingConfirm, null);
    const restored = await restarted.call("draft", {
      documentId: docId,
      proposalId: proposal.draftId,
    });
    assert.ok(restored.ok);
    assert.equal(restored.changes.length, 2);
    await assert.rejects(
      restarted.call("session.wait", { after: oldCursor, timeoutMs: 0 }),
      tagged("SessionCursorExpired"),
    );
  },
);

test("two acts accumulate into a pre-existing draft and newDraft explicitly replaces its content", async (t) => {
  const { host, person, agent, parts, document } = await sessionRig(t);
  const [first, second, third] = parts;
  const draftId = "prop-prior-draft";
  const prior = await agent.call("apply", {
    request: {
      ...request(1, {
        type: "proposal.create",
        proposal: draftId,
        summary: "Earlier draft",
        content: {
          kind: "replace",
          document: documentJson({
            ...document,
            parts: document.parts.map((part) =>
              part.id === first ? { ...part, label: "Earlier edit" } : part,
            ),
          }),
        },
      }),
    },
  });
  assert.equal(prior.kind, "committed");
  const view: SessionView = makeView("drafts");
  let edits: ReadonlyArray<SessionDocumentRequest> = [edit(second, "Second edit")];
  const local = host.registerWindow({
    request(job) {
      return job.kind !== "act" || local.respond(reply(job, completed(edits)));
    },
    event() {},
  });
  local.publish({ windowId: local.windowId, view });
  await assert.rejects(
    agent.call("session.act", { stamp, steps, intent: "look" }),
    tagged("Forbidden"),
  );
  const one = await agent.call("session.act", { stamp, steps, intent: "draft" });
  assert.equal(one.draftId, draftId);
  assert.equal(one.replaced, false);
  edits = [edit(third, "Third edit")];
  const two = await agent.call("session.act", { stamp: one.stamp, steps, intent: "draft" });
  assert.equal(two.draftId, draftId);
  assert.equal(two.replaced, false);
  assert.notEqual(two.actId, one.actId);
  assert.notEqual(two.cursor, one.cursor);
  const before = await person.call("draft", { documentId: docId, proposalId: draftId });
  assert.ok(before.ok);
  assert.equal(before.proposal.version, 3);
  assert.equal(before.proposal.author.id, sculptor.id);
  assert.deepEqual(
    before.preview.parts.slice(0, 3).map(({ label }) => label),
    ["Earlier edit", "Second edit", "Third edit"],
  );
  edits = [edit(third, "Other edit"), edit(second, "One more edit")];
  await person.call("apply", {
    request: { ...request(1, { type: "policy.set", agentDirectEdit: true }) },
  });
  const replaced = await agent.call("session.act", {
    stamp,
    steps,
    intent: "draft",
    newDraft: true,
  });
  assert.equal(replaced.draftId, draftId);
  assert.equal(replaced.replaced, true);
  assert.equal(replaced.applied.length, 2);
  const current = await person.call("inspect", { documentId: docId });
  assert.equal(current.proposals.filter(({ status }) => status === "draft").length, 1);
  const after = await person.call("draft", { documentId: docId, proposalId: draftId });
  assert.ok(after.ok);
  assert.deepEqual(
    after.preview.parts.slice(0, 3).map(({ label }) => label),
    [document.parts[0]?.label, "One more edit", "Other edit"],
  );
  await person.call("apply", {
    request: { ...request(1, { type: "proposal.discard", proposal: draftId }) },
  });
  await person.call("apply", {
    request: { ...request(1, { type: "policy.set", agentDirectEdit: false }) },
  });
  edits = [edit(third, "Fresh draft after discard")];
  const fresh = await agent.call("session.act", { stamp, steps, intent: "draft" });
  assert.ok(fresh.draftId);
  assert.notEqual(fresh.draftId, draftId);
  assert.equal(fresh.replaced, false);
});
