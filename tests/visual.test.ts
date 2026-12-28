import { test } from "node:test";
import assert from "node:assert/strict";
import {
  compareLayout,
  viewportPlan,
  layoutSummary,
} from "../.agents/skills/ui-explorer/scripts/layout.ts";
import {
  inspectSource,
  type View,
} from "../.agents/skills/ui-explorer/scripts/page.ts";
import type {
  Run,
  Step,
} from "../.agents/skills/ui-explorer/scripts/report.ts";

test("viewport comparisons use same-page resizes only and keep frame counts separate", () => {
  const alert = "视觉待核 · 对齐偏差";
  const a = {
    viewport: [1366, 860],
    path: "/",
    dialogs: 0,
    routeHash: "home",
    issues: [alert, "HTTP 404"],
  } as View;
  const b = { ...a, viewport: [390, 844], issues: ["页面横向溢出"] };
  assert.deepEqual(compareLayout(a, b, "resize"), {
    from: "1366×860",
    to: "390×844",
    added: ["页面横向溢出"],
    absent: [alert],
  });
  for (const other of [
    a,
    { ...b, path: "/else" },
    { ...b, dialogs: 1 },
    { ...b, routeHash: "other" },
  ])
    assert.equal(compareLayout(a, other, "resize"), undefined);
  assert.equal(compareLayout(a, b, "scan"), undefined);
  const step = { screen: "1366×860", alerts: a.issues } as Step;
  assert.deepEqual(
    layoutSummary([step, step, { ...step, frame: "1" }]).screens,
    [
      { screen: "1366×860", candidates: 1 },
      { screen: "iframe 1 · 1366×860", candidates: 1 },
    ],
  );
});

test("viewport plan reserves restoration and avoids live tabs, overlays and spent budgets", () => {
  const run = {
    deep: true,
    steps: [{ screen: "1366×860" }],
    last: { viewport: [1366, 860], items: [] },
  } as unknown as Run;
  const budget = { stepsLeft: 5, secondsLeft: 100, shotsLeft: 3 };
  assert.deepEqual(viewportPlan(run, budget)?.targets, [
    [390, 844],
    [768, 1024],
  ]);
  assert.deepEqual(viewportPlan(run, budget)?.restore, [1366, 860]);
  assert.equal(
    viewportPlan(run, { ...budget, stepsLeft: 2 })?.targets.length,
    1,
  );
  for (const options of [
    { attached: true },
    { native: true },
    { deep: false },
    { needsRescan: true },
    { scopes: [{}] },
    { last: { dialogs: 1 } },
    { last: { items: [{ overlay: true }] } },
    { last: { loading: true } },
  ])
    assert.equal(
      viewportPlan({ ...run, ...options } as Run, budget),
      undefined,
    );
  for (const options of [
    { secondsLeft: 8 },
    { stepsLeft: 1 },
    { shotsLeft: 0 },
  ])
    assert.equal(viewportPlan(run, { ...budget, ...options }), undefined);
});

test(
  "visual audit measures spacing, alignment, size, typography, color and blank regions in Chrome",
  { skip: !process.env.UI_E2E },
  async (t) => {
    const { chromium } = await import("playwright-core");
    const { chrome } =
      await import("../.agents/skills/ui-explorer/scripts/browser.ts");
    const browser = await chromium.launch({
      executablePath: chrome,
      headless: true,
    });
    t.after(() => browser.close());
    const page = await browser.newPage({
      viewport: { width: 1200, height: 900 },
    });
    const row = (css: string, attr = "", style = "") =>
      `<div class="row" style="${style}"><button>A</button><button>B</button><button>C</button><button ${attr} style="${css}">D</button></div>`;
    async function inspect(html: string) {
      await page.setContent(
        `<!doctype html><style>.row{display:flex;gap:10px;align-items:center;margin-bottom:10px}button{flex-shrink:0;width:72px;height:32px;font:14px Arial;color:#111;background:white}article{width:300px;height:180px}</style>${html}`,
      );
      const view = await page.evaluate<View>(
        "(" + inspectSource + ")('null','','',false,true)",
      );
      assert.ok(view.visual);
      return view.visual;
    }
    const result = await inspect(
      row("position:relative;top:7px") +
        row("margin-left:20px") +
        row("height:38px") +
        row("font-size:18px;color:red") +
        row("margin-left:150px") +
        `<article></article><section style="text-align:center"><h3>加载失败</h3><p style="text-align:left">Network Error</p><button>重试</button></section>`,
    );
    assert.equal(result.truncated, false);
    const match = (kind: string, detail: RegExp) =>
      assert.ok(
        result.findings.some((f) => f.kind === kind && detail.test(f.detail)),
        JSON.stringify(result),
      );
    match("对齐偏差", /偏移 7 px/);
    match("对齐偏差", /文字中心/);
    match("间距不一致", /30 px.*10 px/);
    match("尺寸不一致", /38 px.*32 px/);
    match("字体不一致", /18px.*14px/);
    match("颜色不一致", /255, 0, 0/);
    match("异常留白", /160 px.*10 px/);
    match("异常留白", /空容器/);
    assert.ok(result.findings.every((f) => f.box.length === 4));
    const vertical = await inspect(
      row("margin-top:22px", "", "flex-direction:column"),
    );
    assert.match(vertical.findings[0].detail, /纵向间距 32 px/);
    const neutral = await inspect(
      [
        "disabled",
        'aria-selected="true"',
        'class="primary"',
        "hidden",
        'aria-busy="true"',
      ]
        .map((a) => row("color:blue;font-weight:bold", a))
        .join("") +
        row("width:100px", "", "width:200px;flex-wrap:wrap") +
        row("margin-left:auto") +
        row("color:red", "", "width:280px;overflow:hidden") +
        row("color:blue", "", "position:relative").replace(
          "</div>",
          '<span style="position:absolute;inset:0;background:white"></span></div>',
        ) +
        `<article><canvas></canvas></article><article aria-busy="true"></article>`,
    );
    assert.deepEqual(neutral.findings, []);
    const bounded = await inspect(row("height:48px").repeat(6));
    assert.equal(bounded.truncated, true);
    assert.equal(bounded.findings.length, 3);
  },
);
