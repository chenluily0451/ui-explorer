import { test } from "node:test";
import assert from "node:assert/strict";
import {
  shouldCapture,
  regionsAt,
  validateEvidence,
} from "../.agents/skills/ui-explorer/scripts/evidence.ts";
import type {
  Issue,
  Run,
  Step,
} from "../.agents/skills/ui-explorer/scripts/report.ts";

test("capture transitions, reserve explicit deep shots and cap total", () => {
  const r = { steps: [] } as unknown as Run;
  assert.ok(shouldCapture(r, false, false));
  const shot = { shot: "step-001.png" } as Step;
  r.steps.push(shot);
  assert.equal(shouldCapture(r, false, false), false);
  for (const op of [
    "click",
    "type",
    "pan",
    "hover",
    "resize",
    "escape",
    "scroll",
  ])
    assert.ok(shouldCapture(r, false, false, op));
  assert.ok(shouldCapture(r, false, true));
  r.steps = Array.from({ length: 15 }, (_, i) => ({
    ...shot,
    shot: i + ".png",
  }));
  assert.equal(shouldCapture(r, true, true), false);
  r.deep = true;
  assert.ok(shouldCapture(r, false, false, "pan"));
  r.steps = Array.from({ length: 20 }, (_, i) => ({
    ...shot,
    shot: i + ".png",
  }));
  assert.equal(shouldCapture(r, false, false, "pan"), false);
  assert.ok(shouldCapture(r, true, false));
  r.steps = Array.from({ length: 40 }, (_, i) => ({
    ...shot,
    shot: i + ".png",
  }));
  assert.equal(shouldCapture(r, true, true), false);
});
test("annotations bind to the correct step and top screenshot bounds", () => {
  const steps = [
    { screen: "180×200", canvas: "390×844", shot: "step-001.png" },
    { screen: "1366×773", shot: "step-002.png" },
  ] as Step[];
  const a = {
    step: 1,
    x: 300,
    y: 800,
    width: 90,
    height: 44,
    caption: "narrow",
  };
  const issue = {
    steps: [1, 2],
    regions: [a, { ...a, step: 2, x: 900, y: 100, reference: true }],
  } as Issue;
  validateEvidence(issue, steps);
  assert.equal(regionsAt(issue, steps, 1)[0].color, "#cf3047");
  assert.equal(regionsAt(issue, steps, 2)[0].color, "#047857");
  assert.equal(regionsAt(issue, steps, 1).length, 1);
  a.x++;
  assert.throws(() => validateEvidence(issue, steps), /超出/);
  a.x--;
  delete steps[0].shot;
  assert.throws(() => validateEvidence(issue, steps), /缺少截图/);
});
