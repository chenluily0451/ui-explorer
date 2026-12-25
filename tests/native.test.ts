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

test(
  "native deep resolves safe clicks against live controls and dispatches pointer events",
  { skip: !process.env.UI_E2E },
  async () => {
    const { chromium } = await import("playwright-core");
    const { chrome } =
      await import("../.agents/skills/ui-explorer/scripts/browser.ts");
    const b = await chromium.launch({ executablePath: chrome, headless: true });
    try {
      const p = await b.newPage();
      await p.route(url.split("#")[0], (r) =>
        r.fulfill({
          contentType: "text/html; charset=utf-8",
          body: `<button id="menu" aria-expanded="false" onclick="this.setAttribute('aria-expanded','true')">筛选器</button>
 <button role="tab">分析</button><button aria-expanded="false">保存</button><a href="/other" role="tab">详情</a>
 <button aria-pressed="false">筛选</button><button id="other" onpointerenter="this.title='seen'">帮助</button>
 <button>close</button><nav><button aria-expanded="false">展开</button></nav>
 <div style="height:14px;overflow:hidden"><div class="ant-pagination"><button style="height:24px">1</button></div></div>
 <form><button>展开</button></form><button>未知</button>`,
        }),
      );
      await p.goto(url);
      const scan = async () =>
        JSON.parse(await p.evaluate(nativeCode(url, true, "scan")));
      const view = await scan();
      assert.ok(view.issues.some((x: string) => x.includes("分页控件")));
      const allowed = view.items.filter((i: any) => i.nativeClick);
      assert.deepEqual(
        allowed.map((i: any) => i.label),
        ["筛选器", "分析", "帮助"],
      );
      assert.throws(() => nativeCode(url, false, "click", allowed[0].id));
      const click = nativeCode(url, true, "click", allowed[0].id);
      await p.evaluate(click);
      assert.equal(
        await p.locator("#menu").getAttribute("aria-expanded"),
        "true",
      );
      assert.equal(await p.evaluate(click), "stale-or-blocked");
      const second = await scan();
      const other = second.items.find((i: any) => i.label === "帮助");
      await p.evaluate(nativeCode(url, true, "hover", other.id));
      assert.equal(await p.locator("#other").getAttribute("title"), "seen");
      const unknown = second.items.find((i: any) => i.label === "未知");
      assert.equal(
        await p.evaluate(nativeCode(url, true, "click", unknown.id)),
        "stale-or-blocked",
      );
    } finally {
      await b.close();
    }
  },
);
