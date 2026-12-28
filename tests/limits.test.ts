import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  limitFlags,
  limitsFor,
  minuteCeiling,
  remaining,
  resolveLimits,
  takeLimits,
} from "../.agents/skills/ui-explorer/scripts/limits.ts";
import { shouldCapture } from "../.agents/skills/ui-explorer/scripts/evidence.ts";
import type {
  Run,
  Step,
} from "../.agents/skills/ui-explorer/scripts/report.ts";

test("limits merge by field and stay fixed for resumed and legacy runs", (t) => {
  const folder = mkdtempSync(join(tmpdir(), "ui-limits-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const file = join(folder, "config.json");
  assert.deepEqual(resolveLimits(true, {}, file), {
    maxSteps: 120,
    maxScreenshots: 40,
    maxMinutes: 25,
  });
  assert.deepEqual(resolveLimits(false, {}, file), {
    maxSteps: 60,
    maxScreenshots: 15,
    maxMinutes: 10,
  });
  writeFileSync(file, JSON.stringify({ maxSteps: 10, maxMinutes: 60 }));
  const args = ["--temporary", ...limitFlags({ maxSteps: 300 })];
  const limits = resolveLimits(true, takeLimits(args), file);
  assert.deepEqual(args, ["--temporary"]);
  assert.deepEqual(limits, {
    maxSteps: 300,
    maxScreenshots: 40,
    maxMinutes: 60,
  });
  writeFileSync(file, '{"maxSteps":11}');
  assert.equal(resolveLimits(false, {}, file).maxSteps, 11);
  assert.equal(limitsFor({ deep: true, limits }).maxSteps, 300);
  assert.equal(limitsFor({ deep: true }).maxSteps, 120);
  for (const input of [
    "[]",
    "null",
    "2",
    '{"maxMinutes":0}',
    '{"maxSteps":-2}',
    '{"maxScreenshots":1.8}',
    '{"maxSteps":"2"}',
    '{"maxStep":1}',
    "{",
  ]) {
    writeFileSync(file, input);
    assert.throws(() => resolveLimits(true, {}, file), /config.json/);
  }
});

test("CLI validates explicit limits and timeout is enforced at the boundary", () => {
  const limits = { maxSteps: 300, maxMinutes: 60, maxScreenshots: 100 };
  assert.deepEqual(takeLimits(limitFlags(limits)), limits);
  for (const args of [
    ["--max-steps"],
    ["--max-steps", "0"],
    ["--max-steps", "2", "--max-steps", "3"],
    ["--max-minutes", String(minuteCeiling + 1)],
    ["--max-minutes", "1.2"],
    ["--max-screenshots", "--standard"],
    ["--max-screenshots", "1e2"],
  ])
    assert.throws(() => takeLimits(args));
  assert.equal(remaining(limits, 299, 100, 3600099).secondsLeft, 1);
  assert.equal(remaining(limits, 299, 100, 3600099).reached, undefined);
  assert.equal(remaining(limits, 299, 100, 3600100).reached, "maxMinutes");
  assert.equal(remaining(limits, 300, 100, 101).reached, "maxSteps");
});

test("small screenshot limits cap both automatic and forced shots; duplicates count once", () => {
  const r = {
    deep: true,
    steps: [],
    limits: { maxScreenshots: 2, maxSteps: 10, maxMinutes: 1 },
  } as unknown as Run;
  const shot = { shot: "same.png" } as Step;
  r.steps.push(shot, shot);
  assert.ok(shouldCapture(r, false, true));
  r.steps.push({ shot: "new.png" } as Step);
  assert.equal(shouldCapture(r, false, true, "click"), false);
  assert.equal(shouldCapture(r, true, true), false);
});
