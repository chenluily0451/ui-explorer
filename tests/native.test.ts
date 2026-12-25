import { test } from "node:test";
import assert from "node:assert/strict";
import { runInNewContext } from "node:vm";
import { nativeCode } from "../.agents/skills/ui-explorer/scripts/native.ts";
const url = "http://localhost:5002/#/project/239/dashboards/2888";
test("native rejects writes, unsupported actions and invalid distances", () => {
  for (const op of [
    "type",
    "click",
    "network",
    "resize",
    "escape",
    "shot",
    "frame",
  ])
    assert.throws(() => nativeCode(url, true, op));
  for (const px of ["0", "1.5", "10000", "foo"])
    assert.throws(() => nativeCode(url, true, "pan", "ref", px));
});
test("native checks the exact route and top document before scrolling", () => {
  const window = {
    scrollBy: ({ top }: { top: number }) => {
      moved += top;
    },
  };
  let moved = 0;
  const code = nativeCode(url, true, "scroll", "123");
  for (const op of ["scan", "hover", "pan", "scroll"])
    new Function(nativeCode(url, true, op, "123", "200"));
  for (const href of [url + "9", url + "?foo", url.replace("5002", "5003")])
    runInNewContext(code, { window, top: window, location: { href } });
  runInNewContext(code, { window, top: {}, location: { href: url } });
  assert.equal(moved, 0);
  runInNewContext(code, { window, top: window, location: { href: url } });
  assert.equal(moved, 123);
});

import { parseIssue } from "../.agents/skills/ui-explorer/scripts/report.ts";
test("screenshot callouts must reference a reported step and numeric area", () => {
  const data = {
    category: "布局显示",
    severity: "P2",
    title: "分页",
    actual: "裁切",
    expected: "完整",
    steps: [1],
  };
  const box = {
    step: 1,
    x: 0,
    y: 2,
    width: 120,
    height: 45,
    caption: "对照",
    reference: true,
  };
  const parse = (region: unknown) =>
    parseIssue(JSON.stringify({ ...data, regions: [region] }), 2);
  assert.deepEqual(parse(box).regions, [box]);
  for (const bad of [
    { step: 2 },
    { x: -1 },
    { height: 0 },
    { width: "100" },
    { caption: 12 },
  ])
    assert.throws(() => parse({ ...box, ...bad }));
});
