import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, rmSync, readFileSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright-core";
import { chrome, dir } from "../.agents/skills/ui-explorer/scripts/browser.ts";
import {
  save,
  parseIssue,
  type Run,
  type Step,
} from "../.agents/skills/ui-explorer/scripts/report.ts";
import { collect } from "../.agents/skills/ui-explorer/scripts/signals.ts";
import {
  monitor,
  type Metric,
} from "../.agents/skills/ui-explorer/scripts/network.ts";

function fixture() {
  const metric: Metric = {
    step: 1,
    id: 1,
    method: "GET",
    path: "/api/<unsafe>",
    durationMs: 1500,
    slowMs: 1000,
    offsetMs: 20,
    outcome: "completed",
    status: "200",
  };
  const steps: Step[] = [1, 2].map((n) => ({
    at: new Date().toISOString(),
    action: n === 1 ? "打开页面" : "click 筛选",
    state: String(n),
    screen: "800×600",
    shot: "step-00" + n + ".png",
    clipped: false,
    alerts: [
      "Console · <script>bad()</script>",
      "控件中心被遮挡 · 筛选",
      "JavaScript · Error",
    ],
    metrics:
      n === 1
        ? [metric, { ...metric, id: 2, durationMs: 500 }]
        : [
            { ...metric, step: 2, id: 3, path: "/read", durationMs: 100 },
            {
              ...metric,
              step: 2,
              id: 4,
              path: "/bad",
              status: "503",
              outcome: "http",
            },
          ],
  }));
  const issues = ["布局显示", "交互体验", "接口异常", "运行时异常", "其他"].map(
    (category, i) =>
      parseIssue(
        JSON.stringify({
          category,
          steps: [1, 2],
          title: "标题" + i,
          expected: "预期",
          actual: "实际",
          severity: i === 0 ? "P1" : "P2",
        }),
        2,
      ),
  );
  const run: Run = {
    id: randomUUID(),
    origin: "https://example.test",
    tab: "",
    endpoint: "",
    ws: "",
    started: Date.now(),
    steps,
    monitoring: true,
    closed: true,
    issues,
    notes: ["<img src=x>"],
  };
  const folder = dir(run);
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  for (const s of steps)
    writeFileSync(
      join(folder, s.shot!),
      Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
        "base64",
      ),
    );
  return {
    run,
    folder,
    read: (name: string) => readFileSync(join(folder, name), "utf8"),
    clean: () => rmSync(folder, { recursive: true, force: true }),
  };
}
test("reports use five main tabs and six network views and retain legacy categories without assuming business success", (t) => {
  const f = fixture();
  t.after(f.clean);
  save(f.run);
  const html = f.read("report.html");
  assert.equal(html.match(/<a role="tab" id="tab-/g)?.length, 5);
  assert.equal(html.match(/<div role="tabpanel" class="net-pane"/g)?.length, 6);
  assert.ok(html.includes("最快 ms"));
  assert.ok(!html.includes("<script>bad()"));
  assert.ok(!html.includes("<img src=x>"));
  for (const file of ["report.html", "report.md", "summary.json"])
    assert.doesNotMatch(
      f.read(file),
      /p95|保存 WebM|导出报告|\sdownload[ =>]/i,
    );
  const summary = JSON.parse(f.read("summary.json"));
  assert.equal(summary.performance.ranking[0].minMs, 500);
  assert.equal(summary.performance.ranking[0].averageMs, 1000);
  assert.equal(summary.performance.ranking[0].maxMs, 1500);
  assert.equal(summary.performance.ranking[2].minMs, undefined);
  assert.equal(summary.issues.length, 5);
  save({ ...f.run, issues: [] }, true);
  const legacy = f.read("review.html");
  assert.match(legacy, /待核查信号 · 4 条/);
  assert.match(legacy, /旧记录未保存详情/);
  assert.match(legacy, /同一步骤的失败请求，关联性待核查/);
  assert.doesNotMatch(legacy, /观察期间未捕获/);
  const old = {
    ...f.run,
    steps: f.run.steps.map((s) => ({ ...s, alerts: [] })),
    monitoring: false,
    issues: [],
    native: true,
  };
  save(old, true);
  assert.match(f.read("review.html"), /原生模式未采集运行时日志/);
  assert.equal(f.read("report.html"), html);
});
test("legacy functional issues, tail events and unobserved runtime states remain distinct", (t) => {
  const f = fixture();
  t.after(f.clean);
  const run = {
    ...f.run,
    steps: f.run.steps.map((s) => ({ ...s, alerts: [] })),
    issues: [{ ...f.run.issues![0], category: "功能逻辑" }],
  };
  save(run);
  const html = f.read("report.html");
  assert.match(html, /观察期间未捕获/);
  assert.match(
    html.split('id="panel-interaction"')[1].split('id="panel-network"')[0],
    /id="issue-1"/,
  );
  save(
    {
      ...run,
      runtimeTail: [
        {
          kind: "Console",
          step: 2,
          summary: "资源加载失败 · HTTP 503",
          requestId: 4,
        },
      ],
      notes: ["Console · Error"],
    },
    true,
  );
  const tail = f
    .read("review.html")
    .split('id="panel-runtime"')[1]
    .split('id="waterfall"')[0];
  assert.match(tail, /待核查信号 · 1 条/);
  assert.match(tail, /同地址请求.*#request-4/);
  assert.doesNotMatch(tail, /旧记录|观察期间未捕获/);
});
test("script errors and resource load failures are distinct from API failures", () => {
  const obs = collect(
    [
      {
        requestId: 1,
        method: "GET",
        url: "https://example.test/script.js?key=hidden",
        status: "404",
        api: false,
      },
    ],
    [{ id: 1, type: "exception" }],
  );
  assert.equal(obs.failures, 0);
  assert.deepEqual(obs.alerts, [
    "JavaScript · 未捕获异常",
    "资源加载失败 · GET /script.js 404",
  ]);
});
test(
  "offline report navigation, ranking, evidence links and small screens",
  { skip: !process.env.UI_E2E },
  async (t) => {
    const f = fixture();
    t.after(f.clean);
    save(f.run);
    const browser = await chromium.launch({
      executablePath: chrome,
      headless: true,
    });
    t.after(() => browser.close());
    const page = await browser.newPage({
      viewport: { width: 1280, height: 880 },
    });
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => {
      if (m.type() === "error") errors.push(m.text());
    });
    page.setDefaultTimeout(5000);
    const url = pathToFileURL(join(f.folder, "report.html")).href;
    await page.goto(url);
    const tab = (id: string) => page.locator("#tab-" + id);
    const active = async (id: string) => {
      assert.equal(
        await page.locator("main > [role=tabpanel]:visible").count(),
        1,
      );
      assert.equal(
        await page
          .locator("nav [role=tab][aria-selected=true]")
          .getAttribute("id"),
        "tab-" + id,
      );
      assert.ok(await page.locator("#panel-" + id).isVisible());
    };
    await active("overview");
    await page.selectOption("#priority", "P1");
    assert.equal(await page.locator(".finding:visible").count(), 1);
    await page.locator(".finding:visible").click();
    await active("layout");
    await page.locator("#issue-1 .shot").first().click();
    await page.locator("#gallery[open]").waitFor();
    await page.keyboard.press("ArrowRight");
    assert.match(await page.locator("#gallery .count").innerText(), /2 \/ 2/);
    await page.keyboard.press("Escape");
    await tab("interaction").click();
    await active("interaction");
    assert.match(
      await page.locator("#panel-interaction").innerText(),
      /不足以判断筛选生效/,
    );
    await page.keyboard.press("ArrowLeft");
    await active("layout");
    await page.keyboard.press("End");
    await active("exploration");
    assert.equal(await page.locator("#panel-exploration article").count(), 1);
    await tab("network").click();
    await active("network");
    await page.locator("#sub-net-overview").focus();
    await page.keyboard.press("ArrowRight");
    assert.ok(await page.locator("#ranking").isVisible());
    const endpoints = page.locator(".endpoint:visible");
    assert.equal(await endpoints.count(), 3);
    await page.selectOption("#endpoint-sort", "min");
    assert.match(await endpoints.first().innerText(), /\/read/);
    await page.selectOption("#endpoint-filter", "failed");
    assert.equal(await endpoints.count(), 1);
    assert.match(await endpoints.first().innerText(), /\/bad/);
    await page.fill("#endpoint-search", "unsafe");
    assert.equal(await endpoints.count(), 0);
    await page.selectOption("#endpoint-filter", "");
    await endpoints.first().click();
    assert.equal(await page.locator(".calls p:visible").count(), 2);
    await page.locator(".calls a:visible").first().click();
    await active("exploration");
    assert.ok(await page.locator("#step-1").isVisible());
    await page.locator('#step-1 a[href="#request-1"]').click();
    await active("network");
    assert.ok(await page.locator("#waterfall #request-1").isVisible());
    await page.goBack();
    await active("exploration");
    await page.goBack();
    await active("network");
    await page.locator('a[href="#exceptions"]:visible').first().click();
    assert.match(await page.locator("#exceptions").innerText(), /503/);
    await tab("overview").click();
    await page.locator('#panel-overview a[href="#ranking"]').click();
    await active("network");
    assert.ok(await page.locator("#ranking").isVisible());
    await page.goto(url + "#issue-4");
    await page.reload();
    await active("network");
    assert.ok(await page.locator("#panel-runtime").isVisible());
    assert.equal(await page.locator("#panel-runtime .signal").count(), 2);
    for (const width of [1280, 390, 320]) {
      await page.setViewportSize({ width, height: 800 });
      for (const id of [
        "overview",
        "layout",
        "interaction",
        "network",
        "exploration",
      ]) {
        await tab(id).click();
        await active(id);
        if (id === "network") {
          for (const key of [
            "net-overview",
            "ranking",
            "exceptions",
            "repeats",
            "panel-runtime",
            "waterfall",
          ]) {
            await page.locator("#sub-" + key).click();
            assert.ok(await page.locator("#" + key).isVisible());
            assert.equal(await page.locator(".net-pane:visible").count(), 1);
            assert.ok(
              await page.evaluate(
                () => document.documentElement.scrollWidth <= innerWidth,
              ),
              key + " " + width,
            );
          }
        }
        assert.ok(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
          id + " " + width,
        );
      }
    }
    assert.deepEqual(errors, []);
  },
);

test(
  "Chrome reports safe runtime summaries, locations and step links",
  { skip: !process.env.UI_E2E },
  async (t) => {
    const f = fixture();
    t.after(f.clean);
    const browser = await chromium.launch({
      executablePath: chrome,
      headless: true,
    });
    t.after(() => browser.close());
    const page = await browser.newPage();
    const network = monitor(page, { ...f.run, attached: "test" }, () => true);
    await page.route("**/*", (route) =>
      route.request().resourceType() === "script"
        ? route.fulfill({
            contentType: "text/javascript",
            body: "console.error('Failed to fetch private-console');\nthrow new TypeError('Cannot read properties of null private-exception');",
          })
        : route.fulfill({
            contentType: "text/html",
            body: '<script src="/app.js?secret=private-query"></script>',
          }),
    );
    await page.goto(f.run.origin);
    const observation = network.read();
    const events = observation.runtime!;
    assert.equal(events.length, 2);
    assert.equal(events[0].summary, "网络请求失败");
    assert.equal(events[1].summary, "TypeError · 读取空值属性");
    assert.match(events[0].location!, /^app\.js:1:/);
    assert.match(events[1].location!, /^app\.js:2:/);
    assert.deepEqual(network.read(observation.cursor).runtime, []);
    await page.evaluate(() => console.assert(false, "private-assertion"));
    const assertion = network.read(observation.cursor).runtime!;
    assert.equal(assertion.length, 1);
    assert.equal(assertion[0].kind, "Console");
    assert.doesNotMatch(JSON.stringify(assertion), /private-assertion/);
    save({
      ...f.run,
      issues: [],
      steps: [
        { ...f.run.steps[0], alerts: observation.alerts, runtime: events },
      ],
    });
    for (const file of [
      "summary.json",
      "actions.jsonl",
      "report.html",
      "report.md",
      "session.json",
    ])
      assert.doesNotMatch(f.read(file), /private-(console|exception|query)/);
    assert.match(f.read("report.html"), /待核查信号 · 2 条/);
  },
);
