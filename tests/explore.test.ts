import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { Worker } from "node:worker_threads";
import { once } from "node:events";
import {
  escapeHtml,
  firstSignals,
  parseIssue,
  actionName,
  type Step,
} from "../.agents/skills/ui-explorer/scripts/report.ts";
import { root } from "../.agents/skills/ui-explorer/scripts/browser.ts";

test("report escapes page text", () => {
  assert.equal(
    escapeHtml('<script>"&</script>'),
    "&lt;script&gt;&quot;&amp;&lt;/script&gt;",
  );
});
const scripts = join(root, ".agents/skills/ui-explorer/scripts");
function cli(...args: string[]) {
  const out = execFileSync(
    process.execPath,
    [join(scripts, "ui.ts"), "--cli", ...args],
    { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
  );
  return out ? JSON.parse(out) : null;
}
test("reject conflicting mode flags before connecting to a browser", () => {
  for (const op of ["open", "attach"]) {
    assert.throws(
      () => cli(op, "http://127.0.0.1/", "--deep", "--standard"),
      /either --deep or --standard/,
    );
  }
});
test("refuse URL credentials and non-HTTP schemes before browser startup", () => {
  for (const url of [
    "file:///tmp/example",
    "https://person:password@localhost",
  ])
    assert.throws(() => cli("open", url), /HTTP/);
});
test(
  "separate invocations share a tab, reject unsafe and stale controls, and clean up",
  { skip: !process.env.UI_E2E },
  async () => {
    const server = new Worker(join(scripts, "fixture.ts"));
    try {
      const [url] = await once(server, "message");
      const recording = process.env.UI_RECORD_E2E === "1";
      const initial = cli(
        "open",
        url,
        "--standard",
        "--temporary",
        ...(recording ? ["--record"] : []),
      );
      const id = initial.id;
      const run = (action: string, ...args: string[]) =>
        cli(action, id, ...args);
      const target = (name: string) =>
        run("list")
          .find((v: string) => v.includes(name))
          .split(" ")[0];
      try {
        assert.throws(() => run("click", target("查看详情")), /unsafe/);
        assert.throws(() => run("click", target("删除报表")), /unsafe/);
        const old = target("更多筛选");
        run("hover", old);
        const resized = run("resize", "410", "680");
        assert.equal(resized.viewport[0], 410);
        assert.throws(() => run("click", old), /unsafe/);
        const expanded = run("click", target("更多筛选"));
        assert.ok(
          expanded.controls.some((c: string) => c.includes("搜索地区")),
        );
        run("type", target("搜索地区"), "example");
        const result = run("click", target("查询"));
        assert.ok(result.alerts.includes("HTTP · GET /stats 503"));
        assert.ok(existsSync(result.shot));
        assert.ok(run("scan").seen);
        run("note", "<test>");
        run(
          "issue",
          JSON.stringify({
            category: "接口异常",
            severity: "P1",
            title: "<test>查询失败",
            steps: [3, 4, 5],
            regions: [
              {
                step: 5,
                x: 10,
                y: 20,
                width: 120,
                height: 40,
                caption: "查询区域",
              },
            ],
            path: ["展开筛选", "输入测试地区并查询"],
            expected: "展示结果",
            actual: "查询返回 503",
          }),
        );
      } finally {
        const { report } = run("finish");
        const html = readFileSync(report, "utf8");
        assert.ok(!html.includes("<test>"));
        assert.match(html, /输入测试地区并查询/);
        assert.match(html, /&lt;test&gt;查询失败/);
        assert.equal(html.includes('src="issue-1.webm"'), recording);
        assert.ok(!existsSync(join(root, ".ui-explorer/runs", id, ".frames")));
        assert.match(html, /截图回放/);
        assert.match(html, /查询区域/);
        if (recording) {
          const meta = JSON.parse(
            readFileSync(
              join(root, ".ui-explorer/runs", id, "summary.json"),
              "utf8",
            ),
          );
          const keys = meta.issues[0].keyframes;
          assert.deepEqual(
            keys.map((k: { step: number }) => k.step),
            [3, 4, 5],
          );
          for (const k of keys) {
            assert.equal(k.end - k.start, 1.5);
            assert.ok(meta.steps[k.step - 1].shot);
          }

          const bytes = readFileSync(
            join(root, ".ui-explorer/runs", id, "issue-1.webm"),
          );
          assert.equal(bytes.subarray(0, 4).toString("hex"), "1a45dfa3");
          assert.ok(bytes.length > 1024);
        }

        assert.ok(!existsSync(join(root, ".ui-explorer/runs", id, "profile")));
        assert.throws(() => run("scan"), /closed/);
      }
    } finally {
      await server.terminate();
    }
  },
);

test("translated steps, issue evidence validation and cumulative diagnostics", () => {
  assert.equal(actionName("scroll -440"), "向上滚动 440 px");
  assert.equal(actionName("click 筛选"), "点击「筛选」");
  const input = {
    category: "功能逻辑",
    severity: "P1",
    title: "重复",
    expected: "唯一",
    actual: "重复",
    steps: [1, 3],
    video: "../other",
  };
  const parse = (patch: object) =>
    parseIssue(JSON.stringify({ ...input, ...patch }), 3);
  assert.equal(parse({}).video, undefined);
  for (const patch of [
    { steps: [1, 4] },
    { steps: [2, 1] },
    { steps: [] },
    { steps: [1, 1] },
    { path: [12] },
    { category: "unknown" },
    { severity: "unknown" },
  ])
    assert.throws(() => parse(patch));
  const steps = [["HTTP 503"], ["HTTP 503", "文字截断"], ["HTTP 503"]].map(
    (alerts) => ({ alerts }) as Step,
  );
  assert.deepEqual(firstSignals(steps), [["HTTP 503"], ["文字截断"], []]);
});
test("do not record manual login", () => {
  assert.throws(
    () => cli("open", "http://127.0.0.1/", "--record", "--visible"),
    /登录/,
  );
});
