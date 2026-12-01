import assert from "node:assert/strict";
import { test } from "node:test";
import { WorkshopError } from "@irudd/workshop/client";
import {
  type SessionJob,
  type SessionRequest,
  type SessionWindowReply,
} from "@irudd/workshop/wire";
import { docId, rename, requestId } from "./support/fixtures.js";
import {
  attachedWindow,
  completed,
  edit,
  makeView,
  reply,
  sculptor,
  sessionRig,
  sessionPngBytes,
  stamp,
  tagged,
} from "./support/session.js";

test("attached confirmation resolves once as the original agent and only that agent gets the act event", async (t) => {
  const { person, agent, observer, parts, open } = await sessionRig(t);
  const client = await open();
  const view = makeView("confirm");
  const responses: Promise<unknown>[] = [];
  const firstEdit = edit(parts[0], "Approved edit");
  const served = await attachedWindow(client, (job) => {
    if (job.kind === "read")
      responses.push(
        client.call("session.respond", reply(job, { kind: "read", view, snapshot: null })),
      );
    if (job.kind === "act")
      responses.push(
        client.call(
          "session.respond",
          reply(job, {
            kind: "act",
            status: "waiting-for-person",
            result: "waiting",
            confirmLabel: "Refit the wing",
            requests: [firstEdit],
          }),
        ),
      );
  });
  await client.call("session.publish", { windowId: served.windowId, view });
  const waiting = await agent.call("session.act", { stamp, steps: ["confirm"], intent: "edit" });
  assert.equal(waiting.status, "waiting-for-person");
  assert.equal(waiting.confirmId, waiting.actId);
  assert.equal(waiting.applied.length, 0);
  assert.equal("requests" in waiting, false);
  assert.equal(waiting.submitted, false);
  assert.equal((await person.call("inspect", { documentId: docId })).revision, 1);
  const state = (await observer.call("session.read", {})).state;
  assert.deepEqual(state.pendingConfirm, {
    id: waiting.actId,
    actor: sculptor,
    label: "Refit the wing",
  });
  assert.equal(state.participants.find(({ actor }) => actor.id === sculptor.id)?.status, "waiting");
  await assert.rejects(
    observer.call("session.act", { stamp, steps: [] }),
    (error) =>
      error instanceof WorkshopError &&
      error._tag === "SessionBusy" &&
      error.message.includes("Sculptor"),
  );
  const settled = {
    kind: "act-settled",
    windowId: served.windowId,
    actId: waiting.actId,
    decision: "confirmed",
    result: "approved",
    completedSteps: 1,
    requests: [firstEdit, edit(parts[2], "Edit after approval")],
  } as const;
  assert.deepEqual(await person.call("session.respond", settled), { accepted: false });
  const event = agent.call("session.wait", {
    after: waiting.cursor,
    for: ["act"],
    timeoutMs: 1000,
  });
  assert.deepEqual(await client.call("session.respond", settled), { accepted: true });
  assert.deepEqual(await client.call("session.respond", settled), { accepted: false });
  const resolution = (await event).event;
  assert.ok(resolution?.change.kind === "act");
  assert.equal(resolution.change.act.actId, waiting.actId);
  assert.equal(resolution.change.act.status, "completed");
  assert.equal(resolution.change.act.submitted, true);
  assert.equal(resolution.change.act.applied[0]?.kind, "committed");
  const doc = await person.call("inspect", { documentId: docId });
  assert.equal(doc.revision, 3);
  assert.deepEqual(
    doc.history.slice(1).map(({ author }) => author.id),
    [sculptor.id, sculptor.id],
  );
  for (const other of [observer, person]) {
    const unseen = await other.call("session.wait", {
      after: waiting.cursor,
      for: ["act"],
      timeoutMs: 0,
    });
    assert.equal(unseen.event, null);
  }
  const next = await agent.call("session.act", { stamp, steps: ["decline"], intent: "edit" });
  assert.deepEqual(
    await client.call("session.respond", {
      kind: "act-settled",
      windowId: served.windowId,
      actId: next.actId,
      decision: "declined",
    }),
    { accepted: true },
  );
  const declined = await agent.call("session.wait", {
    after: next.cursor,
    for: ["act"],
    timeoutMs: 0,
  });
  assert.ok(declined.event?.change.kind === "act");
  assert.equal(declined.event.change.act.status, "declined");
  assert.equal(declined.event.change.act.submitted, false);
  assert.equal((await person.call("inspect", { documentId: docId })).revision, 3);

  const stale = await agent.call("session.act", {
    stamp: { documentId: docId, revision: 3 },
    steps: ["stale"],
    intent: "edit",
  });
  await person.call("apply", { request: { ...rename(3, parts[1], "Person edited") } });
  await client.call("session.respond", { ...settled, actId: stale.actId });
  const failure = await agent.call("session.wait", {
    after: stale.cursor,
    for: ["act"],
    timeoutMs: 1000,
  });
  assert.ok(failure.event?.change.kind === "act");
  assert.equal(failure.event.change.act.status, "failed");
  assert.equal(failure.event.change.act.reason?._tag, "SessionStale");
  assert.deepEqual(failure.event.change.act.stamp, { documentId: docId, revision: 4 });
  assert.equal((await agent.call("session.read", {})).state.pendingConfirm, null);
  assert.ok(
    (await Promise.all(responses)).every(
      (response) => JSON.stringify(response) === '{"accepted":true}',
    ),
  );
});

test("person input never stops an act, and Hands off cancels it, refuses changes and keeps reads", async (t) => {
  const rig = await sessionRig(t);
  const { host, person, agent, parts } = rig;
  let view = makeView("hands-off");
  const begun = Promise.withResolvers<Extract<SessionJob, { kind: "act" }>>();
  const canceled = Promise.withResolvers<SessionRequest>();
  const local = host.registerWindow({
    request(job) {
      if (job.kind === "read")
        return local.respond(
          reply(job, {
            kind: "read",
            view,
            snapshot: "live",
            ...(job.capture ? { imagePng: sessionPngBytes().toString("base64") } : {}),
          }),
        );
      if (job.kind === "cancel") canceled.resolve(job);
      if (job.kind === "act") {
        if (job.act.steps[0] === "hold") begun.resolve(job);
        else
          return local.respond(
            reply(job, completed(job.act.intent === "edit" ? [edit(parts[0], "Agent edit")] : [])),
          );
      }
      return true;
    },
    event() {},
  });
  local.publish({ windowId: local.windowId, view });
  const pending = agent.call("session.act", { stamp, steps: ["hold", "move"] });
  const job = await begun.promise;
  assert.ok(
    local.respond({
      kind: "act-progress",
      windowId: local.windowId,
      actId: job.actId,
      completedSteps: 1,
      result: "pointed",
    }),
  );
  view = { ...view, camera: { azimuth: 12 }, selection: { partId: parts[1] } };
  local.publish({ windowId: local.windowId, view, activity: "Moved the camera" });
  await person.call("apply", { request: { ...rename(1, parts[2], "Person edit") } });
  const capture = await agent.call("session.read", { capture: true });
  assert.ok(capture.image);
  assert.equal(capture.state.handsOff, false);
  assert.equal(
    capture.state.participants.find(({ actor }) => actor.id === sculptor.id)?.status,
    "pointing",
  );
  const woke = agent.call("session.wait", { after: capture.state.cursor, timeoutMs: 1000 });
  view = { ...view, handsOff: true };
  assert.equal(local.publish({ windowId: local.windowId, view }).handsOff, true);
  const wake = (await woke).event;
  assert.ok(wake?.change.kind === "state");
  assert.equal(wake.change.state.handsOff, true);
  const result = await pending;
  assert.equal(result.status, "canceled");
  assert.equal(result.completedSteps, 1);
  assert.equal(result.result, "pointed");
  assert.equal(result.reason?._tag, "HandsOff");
  assert.equal(result.reason?.message, "The person turned on Hands off.");
  assert.equal(result.submitted, false);
  assert.equal((await canceled.promise).requestId, job.requestId);
  assert.equal(local.respond(reply(job, completed())), false);

  const current = { documentId: docId, revision: 2 };
  for (const intent of ["look", "point", "edit"] as const)
    await assert.rejects(
      agent.call("session.act", { stamp: current, steps: ["turn"], intent }),
      (error: unknown) =>
        error instanceof WorkshopError &&
        error._tag === "HandsOff" &&
        error.message === "The person turned on Hands off.",
    );
  await assert.rejects(
    agent.call("apply", { request: { ...rename(2, parts[0], "Hands off edit") } }),
    tagged("HandsOff"),
  );
  await assert.rejects(
    agent.call("start", {
      documentId: "doc-handsoff",
      requestId: requestId("start"),
      starter: "frame-creature",
    }),
    tagged("HandsOff"),
  );
  assert.equal((await agent.call("session.read", {})).state.handsOff, true);
  assert.equal((await agent.call("current", { documentId: docId })).revision, 2);
  assert.ok((await agent.call("session.read", { capture: true })).image);
  assert.equal((await agent.call("inbox.read", {})).agent, sculptor.id);
  assert.equal((await person.call("documents", {})).length, 1);

  view = { ...view, handsOff: false };
  local.publish({ windowId: local.windowId, view });
  const look = await agent.call("session.act", {
    stamp: { documentId: docId },
    steps: ["look"],
    intent: "look",
  });
  assert.equal(look.status, "completed");
  assert.deepEqual(look.stamp, current);
  await assert.rejects(
    agent.call("session.act", { stamp, steps: ["edit"], intent: "edit" }),
    (error: unknown) => {
      assert.ok(error instanceof WorkshopError);
      assert.equal(error._tag, "SessionStale");
      assert.deepEqual(error.detail["stamp"], current);
      return true;
    },
  );
  const edited = await agent.call("session.act", {
    stamp: current,
    steps: ["edit"],
    intent: "edit",
  });
  assert.equal(edited.status, "completed");
  assert.deepEqual(edited.stamp, { documentId: docId, revision: 3 });
  view = { ...view, stamp: { documentId: "doc-other01", revision: 1 } };
  await agent.call("session.read", {});
  await assert.rejects(agent.call("session.act", { stamp, steps: [] }), (error: unknown) => {
    assert.ok(error instanceof WorkshopError);
    assert.equal(error._tag, "SessionStale");
    assert.deepEqual(error.detail["stamp"], view.stamp);
    return true;
  });
});

test("Hands off during document submission keeps the receipt already committed", async (t) => {
  const { host, person, agent, parts } = await sessionRig(t);
  const view = makeView("partial");
  const local = host.registerWindow({
    request(job) {
      return (
        job.kind !== "act" ||
        local.respond(
          reply(
            job,
            completed([
              edit(parts[0], "First edit committed"),
              edit(parts[1], "Second edit canceled"),
            ]),
          ),
        )
      );
    },
    event() {},
  });
  local.publish({ windowId: local.windowId, view });
  const off = host.onCommit((event) => {
    if (event.actor.id === sculptor.id && event.command === "edit")
      local.publish({ windowId: local.windowId, view: { ...view, handsOff: true } });
  });
  t.after(off);
  const act = await agent.call("session.act", { stamp, steps: ["edit", "edit"], intent: "edit" });
  assert.equal(act.status, "canceled");
  assert.equal(act.reason?._tag, "HandsOff");
  assert.equal(act.submitted, true);
  assert.equal(act.applied.length, 1);
  assert.equal(act.applied[0]?.kind, "committed");
  assert.deepEqual(act.stamp, { documentId: docId, revision: 2 });
  const after = await person.call("inspect", { documentId: docId });
  assert.equal(after.revision, 2);
  assert.equal(after.history.at(-1)?.actor.id, sculptor.id);
});

test("viewport progress credits one activity per act and publishes the live highlight", async (t) => {
  const { host, agent, observer, parts } = await sessionRig(t);
  const held = Promise.withResolvers<Extract<SessionJob, { kind: "act" }>>();
  const local = host.registerWindow({
    request(job) {
      if (job.kind === "act") held.resolve(job);
      if (job.kind === "read")
        return local.respond(reply(job, { kind: "read", view, snapshot: null }));
      return true;
    },
    event() {},
  });
  const highlight = { partId: parts[0], author: sculptor, createdAt: 10 };
  const view = { ...makeView("viewport"), highlight };
  local.publish({ windowId: local.windowId, view });
  const result = agent.call("session.act", { stamp, steps: ["turn", "point"] });
  const job = await held.promise;
  const camera = { azimuth: 90 };
  const progress = {
    kind: "act-progress",
    windowId: local.windowId,
    actId: job.actId,
    completedSteps: 1,
    activity: { label: "Turned camera to Side", targetPartId: null, camera },
  } as const;
  assert.ok(local.respond(progress));
  assert.ok(local.respond(progress));
  assert.ok(
    local.respond({
      ...progress,
      completedSteps: 2,
      activity: { label: "Highlighted tail", targetPartId: parts[0], camera },
    }),
  );
  assert.ok(local.respond(reply(job, { ...completed(), completedSteps: 2 })));
  assert.equal((await result).completedSteps, 2);
  const { state } = await agent.call("session.read", {});
  assert.deepEqual(state.highlight, highlight);
  assert.ok(!state.activity.some(({ actor }) => actor.id === sculptor.id));
  const observed = await observer.call("session.read", {});
  const activity = observed.state.activity.filter(({ actor }) => actor.id === sculptor.id);
  assert.equal(activity.length, 1);
  assert.equal(activity[0]?.label, "Turned camera to Side · Highlighted tail");
  assert.deepEqual(activity[0]?.camera, camera);
  assert.equal(activity[0]?.targetPartId, parts[0]);
});

test(
  "timeouts, attached disconnects and revocation clean up outstanding actions",
  { timeout: 8000 },
  async (t) => {
    const rig = await sessionRig(t, 300);
    const { agent, person, observer } = rig;
    const window = await rig.open();
    const view = makeView("disconnect");
    let begun = Promise.withResolvers<SessionJob>();
    let canceled = Promise.withResolvers<SessionRequest>();
    let response: Promise<{ readonly accepted: boolean }> | undefined;
    const active = await attachedWindow(window, (job) => {
      if (job.kind === "cancel") canceled.resolve(job);
      else if (job.kind === "act" && job.act.steps[0] === "confirm")
        response = window.call(
          "session.respond",
          reply(job, { kind: "act", status: "waiting-for-person", requests: [], result: null }),
        );
      else begun.resolve(job);
    });
    const timedOut = await agent.call("session.act", { stamp, steps: ["timeout"] });
    assert.equal(timedOut.status, "canceled");
    assert.equal(timedOut.reason?._tag, "SessionTimeout");
    assert.equal(timedOut.submitted, false);
    assert.equal((await canceled.promise).requestId, (await begun.promise).requestId);

    begun = Promise.withResolvers<SessionJob>();
    canceled = Promise.withResolvers<SessionRequest>();
    const pending = assert.rejects(
      agent.call("session.act", { stamp, steps: ["disconnect"] }),
      tagged("ConnectionLost"),
    );
    const job = await begun.promise;
    agent.close();
    await pending;
    assert.equal((await canceled.promise).requestId, job.requestId);
    const forged: SessionWindowReply = reply(job, completed());
    assert.deepEqual(await window.call("session.respond", forged), { accepted: false });
    const noAgent = (
      await observer.call("session.wait", {
        after: active.state.cursor,
        for: ["state"],
        timeoutMs: 0,
      })
    ).event;
    assert.ok(noAgent?.change.kind === "state");
    assert.ok(!noAgent.change.state.participants.some(({ actor }) => actor.id === sculptor.id));

    const paired = await rig.openAgent();
    const waiting = await paired.call("session.act", {
      stamp,
      steps: ["confirm"],
      intent: "edit",
    });
    assert.deepEqual(await response, { accepted: true });
    canceled = Promise.withResolvers<SessionRequest>();
    await person.call("pair.revoke", { agent: sculptor.id });
    assert.equal((await canceled.promise).requestId, waiting.actId);
    await assert.rejects(paired.call("session.read", {}), tagged("CredentialRejected"));
    assert.deepEqual(
      await window.call("session.respond", {
        kind: "act-settled",
        windowId: active.windowId,
        actId: waiting.actId,
        decision: "confirmed",
      }),
      { accepted: false },
    );
    await window.call("session.publish", { windowId: active.windowId, view });
    begun = Promise.withResolvers<SessionJob>();
    const awaiting = observer.call("session.act", { stamp, steps: ["window disconnect"] });
    await begun.promise;
    window.close();
    const gone = await awaiting;
    assert.equal(gone.status, "canceled");
    assert.equal(gone.reason?._tag, "WindowLost");
    assert.equal(gone.submitted, false);
  },
);

test(
  "state churn coalesces while steering remains ordered and private",
  { timeout: 15_000 },
  async (t) => {
    const { host, person, agent, observer } = await sessionRig(t);
    const local = host.registerWindow({ request: () => true, event() {} });
    const view = makeView("churn");
    const initial = local.publish({ windowId: local.windowId, view });
    const steering = Promise.withResolvers<string>();
    let pushes = 0;
    agent.onEvent((event) => {
      if (event.event === "steer") assert.fail("Raw steering duplicates the session event.");
      if (event.event === "session" && event.change.kind === "steer") {
        pushes++;
        steering.resolve(event.change.steer.messageId);
      }
    });
    await agent.call("subscribe", {});
    const waiting = agent.call("session.wait", { after: initial.cursor, timeoutMs: 1000 });
    for (let i = 0; i < 80; i++)
      local.publish({ windowId: local.windowId, view: { ...view, camera: { azimuth: i } } });
    const steer = () =>
      person.call("steer.send", {
        agent: sculptor.id,
        requestId: requestId("chat"),
        text: "Look at this pin.",
      });
    const sent = await steer();
    const filtered = await waiting;
    assert.ok(filtered.event?.change.kind === "steer");
    assert.equal(filtered.event.change.steer.messageId, sent.messageId);
    assert.equal(await steering.promise, sent.messageId);
    assert.equal(pushes, 1);
    const noSteer = await observer.call("session.wait", { after: initial.cursor, timeoutMs: 10 });
    assert.equal(noSteer.event, null);
    const latest = await observer.call("session.wait", {
      after: initial.cursor,
      for: ["state"],
      timeoutMs: 0,
    });
    assert.ok(latest.event?.change.kind === "state");
    assert.deepEqual(latest.event.change.state.camera, { azimuth: 79 });
    for (let i = 0; i < 64; i++) await steer();
    await assert.rejects(
      agent.call("session.wait", { after: initial.cursor, for: ["steer"], timeoutMs: 0 }),
      tagged("SessionCursorExpired"),
    );
    assert.equal(
      (await observer.call("session.wait", { after: initial.cursor, for: ["steer"], timeoutMs: 0 }))
        .event,
      null,
    );
  },
);
