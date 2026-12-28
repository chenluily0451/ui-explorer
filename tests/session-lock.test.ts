import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { execFile, spawnSync } from "node:child_process";
import { promisify } from "node:util";
import { join } from "node:path";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { setTimeout as wait } from "node:timers/promises";
import { withSessionLock } from "../.agents/skills/ui-explorer/scripts/session-lock.ts";
import { runCommand } from "../.agents/skills/ui-explorer/scripts/ui.ts";

function setup(t: TestContext) {
  const id = randomUUID();
  const folder = join(import.meta.dirname, "../.ui-explorer/runs", id);
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const lock = join(folder, "session.json.lock");
  const session = join(folder, "session.json");
  const read = (name: string) => readFileSync(join(folder, name), "utf8");
  writeFileSync(
    session,
    JSON.stringify({
      id,
      origin: "https://example.test",
      closed: false,
      started: Date.now(),
      steps: [],
      notes: [],
      attached: "/",
    }),
  );
  return { id, folder, lock, read, session };
}

function deadPid() {
  const dead = spawnSync(process.execPath, ["-e", ""]);
  assert.equal(dead.status, 0);
  return String(dead.pid);
}

test("live and malformed locks are not stolen even if the owner cannot be verified", async (t) => {
  await Promise.all(
    [String(process.pid), "not-a-pid", ""].map(async (owner) => {
      const { folder, lock } = setup(t);
      writeFileSync(lock, owner);
      await assert.rejects(
        withSessionLock(folder, "status", async () =>
          assert.fail("stole lock"),
        ),
        { code: "SESSION_BUSY" },
      );
      assert.equal(readFileSync(lock, "utf8"), owner);
    }),
  );
});

test("FIFO survives failure, cancels queued operations and never releases another lock", async (t) => {
  const { folder, lock, read } = setup(t);
  const other = setup(t);
  const controller = new AbortController();
  const order: number[] = [];
  const first = withSessionLock(folder, "click", async () => {
    order.push(1);
    await withSessionLock(other.folder, "status", async () => order.push(2));
    controller.abort();
    throw Error("secret-page-text");
  });
  const cancelled = withSessionLock(
    folder,
    "type",
    async () => order.push(0),
    controller.signal,
  );
  const last = withSessionLock(folder, "status", async () => {
    order.push(3);
    writeFileSync(lock, "replacement");
  });
  await Promise.all([
    assert.rejects(first, /secret-page-text/),
    assert.rejects(cancelled, /abort/i),
    last,
  ]);
  assert.deepEqual(order, [1, 2, 3]);
  assert.equal(readFileSync(lock, "utf8"), "replacement");
  assert.doesNotMatch(read("session-events.jsonl"), /secret-page-text/);
});

test("legacy dead PID resumes once across competing CLI clients with no lost notes", async (t) => {
  const { folder, lock, id, read } = setup(t);
  writeFileSync(lock, deadPid());
  const entry = join(
    import.meta.dirname,
    "../.agents/skills/ui-explorer/scripts/ui.ts",
  );
  const notes = Array.from({ length: 6 }, (_, i) => "observation-" + i);
  await Promise.all(
    notes.map((note) =>
      promisify(execFile)(process.execPath, [entry, "--cli", "note", id, note]),
    ),
  );
  const saved = JSON.parse(read("session.json"));
  assert.equal(saved.needsRescan, true);
  assert.deepEqual(saved.notes.slice(1).sort(), notes);
  assert.equal(read("session-events.jsonl").match(/"recovered"/g)?.length, 1);
  assert.ok(!existsSync(lock));
});

test("recovery persists before refusing a replay and disconnected finish returns a partial report", async (t) => {
  const { lock, id, read, folder } = setup(t);
  writeFileSync(lock, deadPid());
  await assert.rejects(runCommand(["click", id, "unknown"], "mcp"), /ui_scan/);
  await assert.rejects(
    runCommand(["submit-create", id, "unknown"], "mcp"),
    /ui_scan/,
  );
  await assert.rejects(runCommand(["scan", id], "mcp"), /ENOENT|ECONNREFUSED/);
  const [finish, status] = await Promise.all([
    runCommand(["finish", id], "mcp"),
    runCommand(["status", id], "mcp"),
  ]);
  assert.ok(finish && "ending" in finish);
  assert.partialDeepStrictEqual(finish.ending, { code: "interrupted" });
  assert.ok(status && "closed" in status && status.closed);
  assert.match(read("report.html"), /阶段性报告/);
  assert.match(read("report.md"), /浏览器连接已断开/);
  const original = JSON.parse(read("summary.json"));
  assert.equal(original.closed, true);
  assert.equal(original.steps.length, 0);
  rmSync(join(folder, "report.html"));
  await runCommand(["finish", id], "cli");
  assert.match(read("report.html"), /阶段性报告/);
  assert.deepEqual(JSON.parse(read("summary.json")), original);
  assert.ok(!existsSync(lock));
});

test("a live legacy owner can release while a new command is waiting", async (t) => {
  const { folder, lock } = setup(t);
  writeFileSync(lock, String(process.pid));
  const p = withSessionLock(folder, "status", async (recovered) => recovered);
  await wait(100);
  rmSync(lock);
  assert.equal(await p, false);
  assert.ok(!existsSync(lock));
});

test("a stale 13-step attached run at its limit preserves the evidence without another browser action", async (t) => {
  const { lock, session, id, read } = setup(t);
  const snapshot = JSON.parse(read("session.json"));
  snapshot.deep = true;
  snapshot.guarded = true;
  snapshot.monitoring = true;
  snapshot.limits = { maxSteps: 13, maxScreenshots: 20, maxMinutes: 25 };
  snapshot.steps = Array.from({ length: 13 }, (_, i) => ({
    at: new Date().toISOString(),
    action: i === 12 ? "click 生产" : "复查页面",
    state: String(i),
    screen: "800×600",
    clipped: false,
    alerts: [],
    metrics:
      i === 12
        ? Array.from({ length: 6 }, (_, j) => ({
            step: 13,
            id: j + 1,
            method: "POST",
            path: "/test",
            status: "blocked",
            offsetMs: j,
            slowMs: 1000,
            outcome: "blocked",
          }))
        : [],
  }));
  writeFileSync(session, JSON.stringify(snapshot));
  writeFileSync(lock, deadPid());
  const state = await runCommand(["status", id], "mcp");
  assert.partialDeepStrictEqual(state, {
    step: 13,
    needsRescan: true,
    stop: { action: "finish" },
    budget: { reached: "maxSteps" },
  });
  await assert.rejects(runCommand(["scan", id], "mcp"), /Budget reached/);
  await runCommand(["finish", id], "mcp");
  const { ending, steps } = JSON.parse(read("summary.json"));
  assert.equal(ending.code, "interrupted");
  assert.deepEqual(steps, snapshot.steps);
  assert.match(read("report.html"), /阶段性报告/);
  assert.ok(!existsSync(lock));
});
