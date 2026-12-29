import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { readFileSync } from "node:fs";
import {
  collect,
  feedbackSignals,
  reviewUI,
  simulation,
} from "../.agents/skills/ui-explorer/scripts/signals.ts";

const packet = (
  requestId: number,
  path: string,
  status = "200",
  method = "GET",
  api = true,
) => ({ requestId, method, url: "http://localhost" + path, status, api });
test("duplicate and malformed API candidates keep query data out of reports", () => {
  const first = collect(
    [
      packet(1, "/a?q=secret"),
      packet(2, "/a?q=secret"),
      packet(3, "/a?q=other"),
      packet(4, "/b?x=undefined"),
      packet(5, "/c", "200", "POST"),
      packet(6, "/c", "200", "POST"),
      packet(7, "/image", "404", "GET", false),
    ],
    [],
  );
  assert.equal(first.alerts.filter((a) => a.includes("重复")).length, 1);
  assert.ok(first.alerts.includes("疑似重复请求 · GET /a ×2"));
  assert.ok(first.alerts.some((a) => a.includes("参数疑似无效")));
  assert.ok(!JSON.stringify(first).includes("secret"));
  assert.deepEqual(
    collect([packet(8, "/a?q=secret")], [], first.cursor).alerts,
    [],
  );
});
test("pending → completed, repeated errors and stale successes", () => {
  const pending = collect([packet(3, "/a", "pending")], []);
  const one = collect([packet(3, "/a", "503")], [], pending.cursor);
  assert.equal(one.failures, 1);
  assert.deepEqual(
    collect([packet(3, "/a", "503")], [], one.cursor).alerts,
    [],
  );
  assert.deepEqual(
    collect([packet(4, "/a", "503")], [], one.cursor).alerts,
    one.alerts,
  );
  assert.match(feedbackSignals([], ["成功"], one)[0], /冲突/);
  assert.match(feedbackSignals(["成功"], ["成功"], one)[0], /待核查/);
  assert.deepEqual(feedbackSignals([], ["未成功"], one), []);
  assert.deepEqual(feedbackSignals([], ["成功"], pending), []);
});
test("UI waits require repeated observations and skip blocked, background and fast requests", () => {
  const view = {
    feedback: [],
    visual: { states: { loading: false, error: false, retry: "未发现" } },
  } as unknown as import("../.agents/skills/ui-explorer/scripts/page.ts").View;
  const metric = {
    id: 1,
    step: 3,
    path: "/query",
    method: "GET",
    offsetMs: 0,
    slowMs: 1000,
    status: "200",
    durationMs: 1300,
    outcome: "completed" as const,
  };
  const probe = (
    changes: Partial<
      import("../.agents/skills/ui-explorer/scripts/network.ts").Metric
    >,
    pendingSamples = 2,
    loadingSamples = 0,
  ) =>
    reviewUI(
      view,
      { ...collect([], []), metrics: [{ ...metric, ...changes }] },
      {
        elapsed: 1800,
        samples: 6,
        timeout: false,
        pendingSamples,
        loadingSamples,
      },
      3,
    );
  assert.match(probe({})!.warnings.join(), /采样未发现加载提示/);
  assert.deepEqual(probe({}, 1)?.warnings, []);
  assert.deepEqual(probe({}, 3, 2)?.warnings, []);
  assert.equal(probe({ step: 0 }), undefined);
  assert.equal(probe({ outcome: "blocked" }), undefined);
  assert.equal(probe({ durationMs: 10 }), undefined);
  view.visual.states.loading = true;
  assert.match(probe({}, 3, 2)!.warnings.join(), /仍有加载标记/);
});
test("network simulation accepts specific local paths only", () => {
  for (const path of [
    "//evil.test",
    "/../api",
    "/a*",
    "/api?x=1",
    "https://example.org/path",
    "/a#b",
    "/x\\y",
  ])
    assert.throws(() => simulation("abort", path));
  assert.equal(simulation("abort", "/api/a")?.path, "/api/a");
  assert.throws(() => simulation("slow", "param"));
  assert.equal(simulation("reset", ""), undefined);
});
test(
  "Chrome captures CSS, repeated failures, status beyond prefix, slow network and reset",
  { skip: !process.env.UI_E2E },
  async (t) => {
    let hits = 0,
      adjacentHits = 0;
    const server = createServer((req, res) => {
      if (req.url === "/api/ab") {
        adjacentHits++;
        return res.end("ok");
      }
      if (req.url?.startsWith("/api/")) {
        hits++;
        res.writeHead(503);
        res.end();
        return;
      }
      res.setHeader("content-type", "text/html;charset=utf-8");
      res.end(
        "<!doctype html><style>p{width:60px;white-space:nowrap;overflow:hidden}</style><p>long content here</p><div>" +
          "x ".repeat(400) +
          `<button onclick="fetch('/api/ab')">其他接口</button>` +
          "</div><button onclick=\"Promise.all([fetch('/api/a?q=undefined'),fetch('/api/a?q=undefined')]).then(()=>msg.innerText='更新成功').catch(()=>msg.innerText='')\">查询</button><span role=\"status\" id=\"msg\"></span>",
      );
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    t.after(() => server.close());
    const addr = server.address();
    if (!addr || typeof addr === "string") throw Error("no fixture");
    async function cli(...args: string[]) {
      const { stdout } = await promisify(execFile)(
        process.execPath,
        [".agents/skills/ui-explorer/scripts/ui.ts", "--cli", ...args],
        { timeout: 50000 },
      );
      return JSON.parse(stdout);
    }
    const first = await cli(
      "open",
      "http://127.0.0.1:" + addr.port,
      "--standard",
      "--temporary",
    );
    const run = (op: string, ...args: string[]) => cli(op, first.id, ...args);
    const find = (controls: string[], label: string) =>
      controls.find((s) => s.includes(label))!.split(" ")[0];
    const button = find(first.controls, "查询");
    let report: string;
    try {
      assert.match(first.styles.join(), /60px/);
      const a = await run("click", button);
      assert.equal(a.seen, false);
      assert.ok(a.feedback.includes("更新成功"));
      assert.match(a.alerts.join(), /反馈冲突/);
      assert.match(a.alerts.join(), /重复请求/);
      assert.match(a.alerts.join(), /参数疑似无效/);
      assert.equal(hits, 2);
      assert.deepEqual((await run("scan")).alerts, []);
      await run(
        "network",
        "mock",
        JSON.stringify({ path: "/api/a", method: "GET", body: [] }),
      );
      const empty = await run("click", button);
      assert.equal(empty.pending, false);
      assert.equal(empty.stability.timeout, false);
      assert.deepEqual(
        empty.metrics.map((m: { status: string }) => m.status),
        ["200", "200"],
      );
      assert.equal(hits, 2);
      assert.deepEqual(
        empty.metrics.map((m: { simulated: string }) => m.simulated),
        ["mock", "mock"],
      );
      await run("network", "reset");
      await run("network", "abort", "/api/a");
      const b = await run("click", button);
      assert.equal(hits, 2);
      assert.match(b.alerts.join(), /ERR_|failed/i);
      assert.equal(b.metrics[0].outcome, "network");
      assert.ok(b.metrics[0].durationMs < 30000);
      assert.match((await run("click", button)).alerts.join(), /ERR_|failed/i);
      const adjacent = find(first.controls, "其他接口");
      await run("click", adjacent);
      assert.equal(adjacentHits, 1, "abort must match the exact path");
      await run("network", "reset");
      await run("network", "offline");
      const resized = await run("resize", "900", "700");
      assert.deepEqual(resized.viewport, [900, 700]);
      const resizedButton = find(resized.controls, "查询");
      assert.match(
        (await run("click", resizedButton)).alerts.join(),
        /DISCONNECTED/,
      );
      assert.equal(hits, 2);
      await run("network", "reset");
      await run("network", "slow");
      const slow = await run("click", resizedButton);
      assert.equal(slow.network, "Slow 3G");
      assert.match(slow.uiReview.condition, /Slow 3G/);
      assert.equal(slow.metrics[0].network, "Slow 3G");
      assert.ok(
        slow.metrics[0].durationMs >= 1500,
        "Slow 3G should delay the response",
      );
      assert.equal(hits, 4);
      assert.match(slow.alerts.join(), /503/);
      await run("network", "reset");
      const restored = await run("click", resizedButton);
      assert.deepEqual(restored.viewport, [900, 700]);
      assert.equal(restored.network, "正常网络");
      assert.equal(hits, 6);
      assert.ok(restored.metrics[0].durationMs < slow.metrics[0].durationMs);
    } finally {
      ({ report } = await run("finish"));
    }
    const html = readFileSync(report, "utf8");
    assert.ok(!html.includes("q=undefined"));
    assert.match(html, /Slow 3G/);
  },
);
