import { injection } from "../.agents/skills/ui-explorer/scripts/scenarios.ts";
import { gzipSync } from "node:zlib";
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import {
  networkConfig,
  checkBusiness,
  type Metric,
} from "../.agents/skills/ui-explorer/scripts/network.ts";
import { summarizeNetwork } from "../.agents/skills/ui-explorer/scripts/performance.ts";
import type { Run } from "../.agents/skills/ui-explorer/scripts/report.ts";

test("network rules reject ambiguous paths, unsafe flags and bad thresholds", () => {
  for (const path of [
    "*",
    "//else",
    "/q?x",
    "/q/../write",
    "/q%2fwrite",
    "/q#hash",
    "/q/*",
    "https://evil.test",
  ]) {
    assert.throws(() =>
      networkConfig(JSON.stringify({ rules: [{ path, readOnlyPost: true }] })),
    );
  }
  for (const config of [
    { slowMs: 0 },
    { rules: [{ path: "/x", readOnlyPost: "true" }] },
    { rules: [{ path: "/x" }, { path: "/x" }] },
    { rules: [{ path: "/x", successCodes: [] }] },
    { rules: [{ path: "/query", readOnlyPost: true, includeQuery: true }] },
    { unexpected: true },
  ])
    assert.throws(() => networkConfig(JSON.stringify(config)));
  assert.equal(checkBusiness({ code: 500 }), "suspect code");
  assert.equal(checkBusiness({ code: "500" }, [500]), "passed");
  assert.equal(
    checkBusiness({ success: false, code: 200 }, [200]),
    "success=false",
  );
  assert.equal(checkBusiness({ code: 1 }, [0]), "code mismatch");
  assert.equal(checkBusiness({ rows: [] }, [0]), "unchecked");
});

test("ranking deduplicates polling, excludes failures, splits simulations and handles latency boundaries", () => {
  const samples = [499, 500, 1000, 3000, 5000].map((durationMs, i): Metric => ({
    durationMs,
    id: i + 1,
    step: 1,
    offsetMs: 10,
    method: "GET",
    path: "/same",
    outcome: "completed",
    status: "200",
    slowMs: 1000,
  }));
  const base = samples[0];
  const metrics: Metric[] = [
    ...samples,
    { ...base, id: 6, outcome: "business" },
    { ...base, id: 7, outcome: "blocked" },
    { ...base, id: 8, network: "Slow 3G", durationMs: 6000 },
    { ...base, id: 9, method: "POST" },
    { ...base, id: 10, outcome: "pending", durationMs: undefined },
    { ...base, id: 11, outcome: "network", path: "/failed" },
  ];
  const result = summarizeNetwork({
    monitoring: true,
    steps: [{ metrics, elapsedMs: 8000 }],
    tail: [{ ...base, id: 10, path: "/late" }],
  } as Run)!;
  assert.equal(result.total, 11);
  assert.deepEqual(Object.values(result.distribution), [3, 1, 1, 1, 2]);
  assert.equal(result.ranking[0].network, "Slow 3G");
  assert.equal(result.ranking[0].rank, 1);
  assert.equal(result.ranking.at(-1)?.rank, null);
  const row = result.ranking[1];
  assert.deepEqual(
    [
      row.samples,
      row.count,
      row.averageMs,
      row.minMs,
      row.maxMs,
      row.failures,
      row.blocked,
    ],
    [5, 7, 1999.8, 499, 5000, 1, 1],
  );
  assert.equal(result.ranking.at(-1)?.averageMs, undefined);
  assert.equal(result.actions[0].afterResponseMs, 1990);
  assert.equal(result.pending, 0);
  assert.equal(result.slow, 4);
});
test(
  "Chrome tracks first load, POST timings, guarded redirects, business errors and private artifacts",
  { skip: !process.env.UI_E2E },
  async (t) => {
    let writes = 0,
      queries = 0;
    const server = createServer((req, res) => {
      const path = req.url!.split("?")[0];
      if (path === "/") {
        res.setHeader("content-type", "text/html;charset=utf-8");
        res.end(`<!doctype html><button onclick="go()">查询</button>
      <script>
      fetch("/first?token=private-query");
      const post=(url,body)=>fetch(url,{method:"POST",body});
      function go(){
        Promise.allSettled([post('/query','private-body'),post('/query','private-body'),post('/query','different'),
        post('/query?write=true','ignored'),post('/query/write','ignored'),post('/redirect','ignored'),
        fetch('/contract'),fetch('/error'),fetch('/suspect'),fetch('/http'),fetch('/large')]);
      }
      </script>`);
        return;
      }
      if (path === "/redirect") {
        res.writeHead(307, { location: "/write" });
        res.end();
        return;
      }
      if (req.method === "POST" && req.url !== "/query") writes++;
      if (req.url === "/query") queries++;
      res.setHeader("content-type", "application/json");
      if (path === "/large") {
        res.end(JSON.stringify({ success: false, value: "x".repeat(262144) }));
        return;
      }
      if (path === "/http") res.statusCode = 503;
      const data =
        path === "/contract"
          ? { code: "FAIL" }
          : path === "/error"
            ? { success: false }
            : path === "/suspect"
              ? { code: 500 }
              : { code: 0, success: true };
      const body = JSON.stringify({ ...data, msg: "private-response" });
      if (path === "/contract") res.setHeader("content-encoding", "gzip");
      setTimeout(
        () => res.end(path === "/contract" ? gzipSync(body) : body),
        path === "/query" ? 260 : 15,
      );
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    t.after(() => server.close());
    const address = server.address();
    if (!address || typeof address === "string") throw Error("no local port");
    const dir = mkdtempSync(join(tmpdir(), "ui-diagnostic-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const siteFile = join(dir, "network.json");
    const origin = "http://127.0.0.1:" + address.port;
    writeFileSync(
      siteFile,
      JSON.stringify({
        sites: {
          [origin]: { allow: ["POST /query"], deny: ["POST /query/write"] },
        },
      }),
    );
    const file = join(dir, "rules.json");
    writeFileSync(
      file,
      JSON.stringify({
        slowMs: 3000,
        rules: [
          {
            path: "/query",
            slowMs: 150,
            successCodes: [0],
          },
          { path: "/redirect", readOnlyPost: true },
          { path: "/query/write", readOnlyPost: true },
          { path: "/contract", successCodes: ["OK"] },
        ],
      }),
    );
    async function cli(...args: string[]) {
      const { stdout } = await promisify(execFile)(
        process.execPath,
        [".agents/skills/ui-explorer/scripts/ui.ts", "--cli", ...args],
        {
          timeout: 50000,
          env: {
            ...process.env,
            UI_EXPLORER_NO_UPDATE_CHECK: "1",
            UI_EXPLORER_NETWORK_FILE: siteFile,
          },
        },
      );
      return JSON.parse(stdout);
    }
    const first = await cli(
      "open",
      "http://127.0.0.1:" + address.port,
      "--temporary",
      "--deep",
      "--network-config",
      file,
    );
    const run = (op: string, ...args: string[]) => cli(op, first.id, ...args);
    let report;
    try {
      assert.deepEqual(first.readOnlyPostPaths.sort(), ["/query", "/redirect"]);
      assert.deepEqual(first.sitePolicy.deny, ["POST /query/write"]);
      assert.equal(first.metrics[0].path, "/first");
      assert.ok(first.navigation.domMs > 0);
      const click = await run("click", first.controls[0].split(" ")[0]);
      assert.equal(writes, 0);
      assert.equal(queries, 3);
      assert.equal(click.prevented, 3);
      assert.match(click.alerts.join(), /重复请求 · POST .*×2/);
      assert.match(click.alerts.join(), /慢请求 · POST/);
      assert.match(click.alerts.join(), /业务失败/);
      assert.match(click.alerts.join(), /HTTP · GET \/http 503/);
      await run("scan");
    } finally {
      report = (await run("finish")).report;
      t.diagnostic(report);
    }
    const artifact = (name: string) =>
      readFileSync(join(dirname(report), name), "utf8");
    for (const name of [
      "summary.json",
      "actions.jsonl",
      "session.json",
      "report.html",
      "report.md",
    ])
      assert.ok(
        !/private-(query|body|response)|write=true/.test(artifact(name)),
        name,
      );
    assert.match(artifact("report.html"), /请求瀑布图/);
    assert.match(artifact("report.md"), /接口速度排名/);
    const data = JSON.parse(artifact("summary.json")).performance;
    assert.deepEqual(
      [
        data.total,
        data.http,
        data.network,
        data.business,
        data.suspect,
        data.blocked,
        data.duplicates,
        data.slow,
      ],
      [12, 1, 0, 2, 1, 3, 1, 3],
    );
    assert.equal(data.unchecked, 1);
    const rank = data.ranking[0];
    assert.equal(rank.path, "/query");
    assert.equal(rank.samples, 3);
    assert.equal(rank.slowestStep, 2);
    assert.ok(rank.averageMs >= 240 && rank.maxMs < 10000);
  },
);

test("endpoint simulation validates one bounded, method-specific JSON rule without persisting its body", () => {
  const request = { path: "/query", method: "POST" };
  const parse = (mode: string, fields = {}) =>
    injection(mode, JSON.stringify({ ...request, ...fields }));
  assert.deepEqual(parse("timeout").scenario, {
    ...request,
    mode: "timeout",
    timeoutMs: 3000,
  });
  assert.equal(
    parse("http", { status: 500, includeQuery: true }).scenario.includeQuery,
    true,
  );
  assert.deepEqual(parse("timeout", { includeQuery: false }), parse("timeout"));
  for (const includeQuery of [1, "true", null, {}])
    assert.throws(() => parse("timeout", { includeQuery }));
  assert.throws(() =>
    parse("mock", { method: "GET", includeQuery: true, body: [] }),
  );
  for (const timeoutMs of [1, 0, 30001, -1, 150.5, "1000", null])
    assert.throws(() => parse("timeout", { timeoutMs }));
  for (const status of [200, 399, 600, 500.1, "503", null])
    assert.throws(() => parse("http", { status }));
  for (const path of [
    "/",
    "//else",
    "/a/%2f",
    "/a/..",
    "/a?x",
    "/a#foo",
    "/a/*",
    "https://example.test/query",
  ])
    assert.throws(() => parse("mock", { path, body: [] }));
  for (const body of [
    null,
    undefined,
    "<script>",
    true,
    0,
    { text: "空".repeat(22000) },
    Array(17)
      .fill(null)
      .reduce((x) => [x], []),
  ])
    assert.throws(() => parse("mock", { body }));
  assert.throws(() => parse("mock", { method: "DELETE", body: [] }));
  assert.throws(() =>
    parse("mock", { body: [], headers: { "set-cookie": "foo" } }),
  );
  assert.throws(() => parse("reset"));
  const { scenario, json } = parse("mock", { body: { rows: [] } });
  assert.deepEqual(scenario, { ...request, mode: "mock" });
  assert.equal(json, '{"rows":[]}');
});

test("simulation diagnostics group only same-path misses, deduplicate observations and distinguish idle rules", () => {
  const miss: Metric = {
    id: 7,
    step: 2,
    simulationStep: 1,
    method: "POST",
    path: "/query",
    simulationMiss: "请求与页面不同源",
    offsetMs: 0,
    slowMs: 1000,
    outcome: "blocked",
    status: "blocked",
  };
  const result = summarizeNetwork({
    monitoring: true,
    simulationRules: [1, 3, 5].map((step) => ({
      step,
      label: "模拟 HTTP 500 · POST /query",
    })),
    steps: [
      {
        metrics: [
          miss,
          { ...miss, id: 8 },
          {
            ...miss,
            id: 9,
            simulationStep: 3,
            path: "/other",
            simulationMiss: undefined,
          },
        ],
      },
    ],
    tail: [miss],
  } as Run)!;
  const [filtered, other, idle] = result.simulationChecks;
  assert.deepEqual(filtered.reasons, [
    { reason: miss.simulationMiss, count: 2, firstRequest: 7, step: 2 },
  ]);
  assert.equal(filtered.noMatch, undefined);
  assert.match(other.noMatch!, /1 个 Fetch\/XHR 请求，均未匹配目标路径/);
  assert.match(idle.noMatch!, /未观察到 Fetch\/XHR/);
});
