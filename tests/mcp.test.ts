import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { execFile, execFileSync, spawnSync } from "node:child_process";
import { setTimeout as wait } from "node:timers/promises";
import { promisify } from "node:util";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createServer } from "node:http";
import { once } from "node:events";
import {
  existsSync,
  readFileSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { fixture } from "../.agents/skills/ui-explorer/scripts/fixture.ts";

const root = join(import.meta.dirname, "..");
const ui = join(root, ".agents/skills/ui-explorer/scripts/ui.ts");
const config = JSON.parse(
  execFileSync(process.execPath, [join(root, "install.mjs"), "mcp-config"], {
    encoding: "utf8",
  }),
).mcpServers["ui-explorer"];

async function connect(
  t: TestContext,
  limitsFile?: string,
  chromeDir?: string,
  policyFile?: string,
) {
  const client = new Client({ name: "ui-explorer-tests", version: "1.0.0" });
  const transport = new StdioClientTransport({
    ...config,
    cwd: tmpdir(),
    // Chrome inherits the server environment. A fake HOME can hide the macOS login keychain.
    env: {
      UI_EXPLORER_NO_UPDATE_CHECK: "1",
      ...(policyFile ? { UI_EXPLORER_NETWORK_FILE: policyFile } : {}),
      ...(chromeDir ? { UI_EXPLORER_CHROME_DIR: chromeDir } : {}),
      ...(limitsFile ? { UI_EXPLORER_LIMITS_FILE: limitsFile } : {}),
    },
  });
  t.after(() => client.close());
  await client.connect(transport);
  const invoke = async (name: string, params: Record<string, unknown> = {}) => {
    const res = await client.callTool({ name, arguments: params });
    assert.ok(Array.isArray(res.content));
    assert.equal(res.content[0].type, "text");
    if (res.isError) throw Error(res.content[0].text);
    return {
      data: JSON.parse(res.content[0].text),
      image: res.content.find((v) => v.type === "image")?.data,
    };
  };
  return { client, invoke, transport };
}

test("implicit CLI cannot start, resume or close a test even without an MCP client", () => {
  const run = "f8788a8c-4591-46b7-8488-a11650741265";
  for (const args of [
    ["open", "https://example.test", "--network-config", "missing.json"],
    ["attach", "invalid"],
    ["status", run],
    ["finish", run],
  ]) {
    const result = spawnSync(process.execPath, [ui, ...args], {
      encoding: "utf8",
      timeout: 5000,
    });
    assert.equal(result.status, 1);
    assert.equal(result.stdout, "");
    assert.match(result.stderr, /默认仅使用 MCP.*ui_status.*禁止自动回退 CLI/);
    assert.doesNotMatch(result.stderr, /ENOENT|HTTP|invalid session/i);
  }
});

test("MCP stdio lists scoped tools, rejects extra arguments and keeps stdout clean", async (t) => {
  const { client, invoke } = await connect(t);
  assert.match(client.getInstructions() ?? "", /禁止自动回退 CLI.*ui_status/);
  const { tools } = await client.listTools();
  const names = new Set(tools.map((tool) => tool.name));
  assert.equal(names.size, tools.length);
  for (const op of [
    "doctor",
    "open",
    "attach",
    "status",
    "plan",
    "hover",
    "click",
    "scan",
    "issue",
    "fill",
    "preflight",
    "submit_create",
    "finish",
  ])
    assert.ok(names.has("ui_" + op));
  assert.ok(
    tools.every((tool) => tool.inputSchema.additionalProperties === false),
  );
  assert.equal(
    tools.find((tool) => tool.name === "ui_click")?.annotations?.readOnlyHint,
    false,
  );
  assert.equal(
    tools.find((tool) => tool.name === "ui_plan")?.annotations?.readOnlyHint,
    true,
  );
  await assert.rejects(
    invoke("ui_doctor", { command: "pwd" }),
    /Unrecognized key/,
  );
  await assert.rejects(invoke("ui_open", { url: "file:///tmp" }), /HTTP/);
  await assert.rejects(
    invoke("ui_open", {
      url: "https://example.test",
      flags: ["--dashboard-create"],
    }),
    /Unrecognized key/,
  );
  for (const op of ["ui_open", "ui_attach"]) {
    const schema = tools.find((tool) => tool.name === op)!.inputSchema;
    for (const key of ["maxSteps", "maxMinutes", "maxScreenshots"]) {
      assert.ok(Object.hasOwn(schema.properties!, key));
      await assert.rejects(
        invoke(op, { url: "https://example.test", [key]: 0 }),
        /Invalid|Too small/,
      );
    }
  }
  await assert.rejects(invoke("ui_status", { run: "../bad" }), /Invalid/);
  await assert.rejects(
    invoke("ui_resize", {
      run: "f8788a8c-4591-46b7-8488-a11650741265",
      width: 100,
      height: 500,
    }),
    /Invalid/,
  );
  const cli = execFileSync(process.execPath, [ui, "--cli", "doctor"], {
    encoding: "utf8",
  });
  const checks = (await invoke("ui_doctor")).data;
  assert.deepEqual(checks, JSON.parse(cli));
  assert.deepEqual(
    checks.map((c: { name: string }) => c.name),
    ["chrome", "frames"],
  );
});

test(
  "MCP and CLI share a guarded Chrome run, screenshots, network data and report",
  { skip: !process.env.UI_E2E },
  async (t) => {
    const { invoke } = await connect(t);
    const { server, url } = await fixture();
    t.after(() => {
      server.close();
    });
    const { data: start, image } = await invoke("ui_open", {
      url,
      temporary: true,
    });
    const run = start.id;
    const call = async (op: string, params: Record<string, unknown> = {}) =>
      (await invoke("ui_" + op, { run, ...params })).data;
    const observe = async (
      op: string,
      params: Record<string, unknown> = {},
    ) => {
      const { data, image } = await invoke("ui_" + op, { run, ...params });
      assert.match(image, /^iVBOR/, op);
      assert.equal(data.imageAttached, true, op);
      assert.match(data.shot, /step-\d+\.png$/, op);
      assert.equal(readFileSync(data.shot).toString("base64"), image, op);
      return data;
    };
    const cli = (op: string) =>
      JSON.parse(
        execFileSync(process.execPath, [ui, "--cli", op, run], {
          encoding: "utf8",
        }),
      );
    const find = async (name: string) => {
      const item = (await call("list")).find((s: string) => s.includes(name));
      assert.ok(item, name);
      return item.split(" ")[0];
    };
    let result;
    try {
      assert.match(image, /^iVBOR/);
      assert.equal(start.imageAttached, true);
      assert.match(start.shot, /step-001\.png$/);
      assert.equal(start.transport, "mcp");
      assert.equal(start.deep, true);
      assert.equal(cli("status").transport, "cli");
      const status = await call("status");
      assert.equal(status.transport, "mcp");
      assert.equal(status.deep, true);
      assert.equal(status.step, 1);
      assert.ok((await call("plan")).branches.length);
      const scroll = await observe("scroll", { pixels: 200 });
      assert.equal(scroll.step, 2);
      await assert.rejects(
        call("click", { ref: await find("删除报表") }),
        /unsafe/,
      );
      await assert.rejects(
        call("click", { ref: await find("查看详情") }),
        /unsafe/,
      );
      const ref = await find("更多筛选");
      await observe("hover", { ref });
      const opened = await observe("click", { ref: await find("更多筛选") });
      await call("checked", { key: ref, reason: "筛选区已展开" });
      assert.ok(cli("list").some((line: string) => line.includes("搜索地区")));
      await assert.rejects(
        call("fill", { ref: await find("搜索地区"), value: "测试" }),
        /ordinary CDP/,
      );
      await assert.rejects(
        call("network", { mode: "offline" }),
        /deep request protection/,
      );
      const query = await call("click", { ref: await find("查询") });
      assert.ok(
        query.metrics.some((m: { status: string }) => m.status === "503"),
      );
      await observe("shot");
      const issue = {
        category: "接口异常",
        severity: "P2",
        title: "查询失败",
        expected: "返回数据",
        actual: "接口返回 503",
        steps: [opened.step, query.step],
      };
      await assert.rejects(call("issue", { ...issue, steps: [999] }), /steps/);
      await call("issue", issue);
      await call("note", { text: "同一会话的 MCP 验证" });
    } finally {
      result = await call("finish");
    }
    assert.equal(result.performance.http, 1);
    assert.equal(result.stats["已确认问题"], 1);
    assert.equal(result.findings[0].title, "查询失败");
    assert.ok(result.progress.states > 0);
    assert.match(readFileSync(result.report, "utf8"), /同一会话的 MCP 验证/);
    const saved = JSON.parse(readFileSync(result.summary, "utf8"));
    assert.equal(saved.closed, true);
    assert.equal(
      readFileSync(
        join(root, ".ui-explorer", "runs", run, saved.steps[0].shot),
      ).toString("base64"),
      image,
    );
    await assert.rejects(call("scan"), /closed session/);
  },
);

test(
  "MCP disconnect releases its temporary Chrome and finalizes evidence",
  { skip: !process.env.UI_E2E },
  async (t) => {
    const { client, invoke } = await connect(t);
    const { server, url } = await fixture();
    t.after(() => {
      server.close();
    });
    const { data } = await invoke("ui_open", {
      url,
      temporary: true,
      deep: false,
    });
    assert.equal(data.deep, false);
    assert.equal(data.transport, "mcp");
    const folder = join(root, ".ui-explorer", "runs", data.id);
    assert.ok(existsSync(join(folder, "profile")));
    await client.close();
    assert.equal(existsSync(join(folder, "profile")), false);
    assert.equal(
      JSON.parse(readFileSync(join(folder, "summary.json"), "utf8")).closed,
      true,
    );
  },
);

test(
  "CLI-created ordinary session accepts MCP form tools without granting submit",
  { skip: !process.env.UI_E2E },
  async (t) => {
    const { invoke, client } = await connect(t);
    const { server, url } = await fixture();
    t.after(() => {
      server.close();
    });
    const { id: run, controls } = JSON.parse(
      (
        await promisify(execFile)(
          process.execPath,
          [
            ui,
            "--cli",
            "open",
            url,
            "--standard",
            "--temporary",
            "--max-steps",
            "30",
            "--max-screenshots",
            "2",
            "--max-minutes",
            "60",
          ],
          {
            encoding: "utf8",
            env: { ...process.env, UI_EXPLORER_NO_UPDATE_CHECK: "1" },
          },
        )
      ).stdout,
    );
    try {
      const status = (await invoke("ui_status", { run })).data;
      assert.equal(status.transport, "mcp");
      assert.equal(status.deep, false);
      assert.deepEqual(status.limits, {
        maxSteps: 30,
        maxScreenshots: 2,
        maxMinutes: 60,
      });
      assert.equal(status.id, run);
      const ref = controls
        .find((s: string) => s.includes("更多筛选"))
        .split(" ")[0];
      const opened = await invoke("ui_click", { run, ref });
      const field = opened.data.controls
        .find((s: string) => s.includes("搜索地区"))
        .split(" ")[0];
      const args = { run, ref: field, value: "模拟 A $(test)" };
      await invoke("ui_fill", args);
      assert.equal((await invoke("ui_expect", args)).data.form.matches, true);
      await invoke("ui_clear", { run, ref: field });
      assert.equal(
        (await invoke("ui_expect", { ...args, value: "" })).data.form.matches,
        true,
      );
      await assert.rejects(
        invoke("ui_submit_create", { run, ref: field }),
        /authorization/,
      );
      await client.close();
    } finally {
      execFileSync(process.execPath, [ui, "--cli", "finish", run]);
    }
  },
);

test(
  "MCP enforces custom budgets, keeps evidence open and recommends a stable early finish",
  { skip: !process.env.UI_E2E },
  async (t) => {
    const folder = mkdtempSync(join(tmpdir(), "ui-limits-"));
    t.after(() => rmSync(folder, { recursive: true, force: true }));
    const file = join(folder, "config.json");
    writeFileSync(file, '{"maxSteps":8,"maxScreenshots":1,"maxMinutes":3}');
    const { invoke } = await connect(t, file);
    const server = createServer((_req, res) => {
      res.setHeader("Content-Type", "text/html");
      res.end("<!doctype html><p>Static page</p>");
    });
    server.listen(0, "127.0.0.1");
    t.after(() => {
      server.close();
    });
    await once(server, "listening");
    const addr = server.address();
    assert.ok(addr && typeof addr !== "string");
    const url = "http://127.0.0.1:" + addr.port;
    for (const maxSteps of [2, 8]) {
      const { data, image } = await invoke("ui_open", {
        url,
        temporary: true,
        maxSteps,
      });
      const run = data.id;
      const call = async (op: string, args = {}) =>
        (await invoke("ui_" + op, { run, ...args })).data;
      let end;
      try {
        assert.ok(image);
        assert.deepEqual(data.limits, {
          maxSteps,
          maxScreenshots: 1,
          maxMinutes: 3,
        });
        assert.equal(data.budget.shotsLeft, 0);
        assert.equal(data.stop.action, "rescan");
        writeFileSync(file, '{"maxSteps":1,"maxMinutes":1}');
        assert.deepEqual((await call("status")).limits, data.limits);
        const next = await call("shot");
        assert.equal(next.shot, undefined);
        assert.equal(next.explore.remaining, maxSteps - 2);
        assert.equal(next.stop.action, "finish");
        const plan = await call("plan");
        assert.equal(plan.stop.action, "finish");
        if (maxSteps === 2) {
          assert.equal(plan.budget.reached, "maxSteps");
          await assert.rejects(call("scan"), /Budget reached.*maxSteps/);
        } else {
          assert.equal(plan.budget.reached, undefined);
          assert.match(plan.stop.reason, /复查后页面稳定/);
        }
        await call("note", { text: "收尾时仍可记录证据" });
      } finally {
        end = await call("finish");
        writeFileSync(file, '{"maxSteps":8,"maxScreenshots":1,"maxMinutes":3}');
      }
      assert.equal(end.ending.code, maxSteps === 2 ? "maxSteps" : "explored");
      const summary = JSON.parse(readFileSync(end.summary, "utf8"));
      assert.deepEqual(summary.limits, data.limits);
      assert.equal(summary.ending.reason, end.ending.reason);
      assert.ok(readFileSync(end.report, "utf8").includes(end.ending.reason));
    }
  },
);

test(
  "MCP recovers the same Chrome run after the lock owner is killed mid-scan",
  { skip: !process.env.UI_E2E },
  async (t) => {
    const first = await connect(t);
    const next = await connect(t);
    const { server, url } = await fixture();
    t.after(() => {
      server.close();
    });
    const { data: start } = await first.invoke("ui_open", {
      url,
      temporary: true,
    });
    const run = start.id;
    const folder = join(root, ".ui-explorer", "runs", run);
    const lock = join(folder, "session.json.lock");
    try {
      const pid = first.transport.pid;
      assert.ok(pid);
      const pending = first.invoke("ui_scan", { run }).catch(() => null);
      for (let i = 0; i < 400 && !existsSync(lock); i++) await wait(5);
      assert.ok(readFileSync(lock, "utf8").startsWith(pid + " "));
      process.kill(pid, "SIGKILL");
      assert.equal(await pending, null);
      const { data: resumed } = await next.invoke("ui_status", { run });
      assert.equal(resumed.step, 1);
      assert.equal(resumed.needsRescan, true);
      assert.equal(resumed.stop.action, "rescan");
      assert.ok(existsSync(resumed.report));
      await assert.rejects(
        next.invoke("ui_scroll", { run, pixels: 100 }),
        /ui_scan/,
      );
      const { data: fresh } = await next.invoke("ui_scan", { run });
      assert.equal(fresh.step, 2);
      const results = await Promise.all([
        next.invoke("ui_scroll", { run, pixels: 100 }),
        next.invoke("ui_status", { run }),
      ]);
      assert.equal(results[0].data.step, 3);
      assert.equal(results[1].data.step, 3);
      assert.ok(!results[1].data.needsRescan);
    } finally {
      const { data } = await next.invoke("ui_finish", { run });
      assert.ok(existsSync(data.report));
      assert.ok(!existsSync(lock));
      assert.ok(!existsSync(join(folder, "profile")));
      assert.equal(data.ending.code, "explicit");
    }
  },
);

test(
  "MCP visual viewport sweep compares narrow-only findings, restores the page and links evidence",
  { skip: !process.env.UI_E2E },
  async (t) => {
    const { invoke } = await connect(t);
    const server = createServer((_req, res) => {
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      res.end(
        `<!doctype html><style>body{display:flex;gap:8px}button{width:60px;height:32px;background:white;color:black;font:14px Arial}@media(max-width:500px){button:last-child{height:40px;color:red;font-size:18px}}</style><button>一月</button><button>二月</button><button>三月</button><button>四月</button>`,
      );
    });
    server.listen(0, "127.0.0.1");
    t.after(() => {
      server.close();
    });
    await once(server, "listening");
    const addr = server.address();
    assert.ok(addr && typeof addr !== "string");
    const { data } = await invoke("ui_open", {
      url: "http://127.0.0.1:" + addr.port,
      temporary: true,
      maxSteps: 10,
      maxScreenshots: 8,
      maxMinutes: 3,
    });
    const run = data.id;
    let end;
    try {
      assert.deepEqual(data.visual.findings, []);
      const {
        data: { viewportPlan },
      } = await invoke("ui_plan", { run });
      const resize = async ([width, height]: number[]) =>
        invoke("ui_resize", { run, width, height });
      assert.deepEqual(viewportPlan.targets.slice(0, 2), [
        [390, 844],
        [768, 1024],
      ]);
      const phone = await resize(viewportPlan.targets[0]);
      assert.ok(phone.image);
      const png = Buffer.from(phone.image, "base64");
      assert.deepEqual(
        [png.readUInt32BE(16), png.readUInt32BE(20)],
        phone.data.viewport,
      );
      assert.equal(phone.data.layoutChange.to, "390×844");
      for (const kind of ["尺寸不一致", "字体不一致", "颜色不一致"])
        assert.ok(
          phone.data.layoutChange.added.some((v: string) => v.includes(kind)),
          JSON.stringify(phone.data.layoutChange),
        );
      const tablet = await resize(viewportPlan.targets[1]);
      assert.deepEqual(
        tablet.data.layoutChange.absent,
        phone.data.layoutChange.added,
      );
      const restored = await resize(viewportPlan.restore);
      assert.equal(
        restored.data.layoutChange.to,
        viewportPlan.restore.join("×"),
      );
    } finally {
      end = (await invoke("ui_finish", { run })).data;
    }
    const summary = JSON.parse(readFileSync(end.summary, "utf8"));
    assert.equal(end.layout.comparisons, 3);
    assert.deepEqual(summary.layout, end.layout);
    assert.deepEqual(summary.issues, []);
    assert.ok(summary.steps[1].visual.findings.length >= 3);
    const report = readFileSync(end.report, "utf8");
    assert.match(report, /视口与布局信号/);
    assert.match(report, /href="#step-2">#2 调整后/);
    assert.match(report, /未再观察到 · 视觉待核/);
    t.diagnostic(end.report);
  },
);

test("MCP restricts read-only POST grants to exact paths at session start", async (t) => {
  const { invoke, client } = await connect(t);
  const { tools } = await client.listTools();
  const url = "https://example.test";
  for (const op of ["ui_open", "ui_attach"]) {
    assert.ok(
      tools.find((x) => x.name === op)!.inputSchema.properties!
        .readOnlyPostPaths,
    );
    for (const paths of [
      ["/api/*"],
      ["/query?delete=true"],
      ["/x", "/x"],
      ["/x/../save"],
      ["https://evil.test/q"],
    ])
      await assert.rejects(
        invoke(op, { url, readOnlyPostPaths: paths }),
        /Invalid network config/,
      );
    await assert.rejects(
      invoke(op, { url, deep: false, readOnlyPostPaths: ["/query"] }),
      /requires --deep/,
    );
  }
  await assert.rejects(
    invoke("ui_attach", { url, native: true, readOnlyPostPaths: ["/query"] }),
    /require CDP/,
  );
});

test(
  "MCP endpoint simulations take precedence over the allowlist without disabling deep protection",
  { skip: !process.env.UI_E2E },
  async (t) => {
    const { invoke } = await connect(t);
    const path = "/api/v3/customDashboard/widget/getData";
    const received: string[] = [];
    const server = createServer((req, res) => {
      if (req.url === "/") {
        res.setHeader("content-type", "text/html; charset=utf-8");
        res.end(`<!doctype html><button onclick="query()">查询</button><div role="status"></div>
      <script>
      const post=url=>fetch(url,{method:'POST'}),path='${path}';
      post('/save').catch(()=>{});
      post(path);
      async function query(){
        const status=document.querySelector('[role=status]');
        await Promise.allSettled([post('/save'),post(path+'?write=1'),fetch(path),post(path).then(async res=>{
          const data=await res.json();
          status.textContent=!res.ok?'HTTP '+res.status:data.rows.length?'真实数据':'暂无数据';
        }).catch(()=>{status.textContent='请求超时，请重试'})]);
      }
      </script>`);
        return;
      }
      if (req.url !== "/favicon.ico") received.push(req.method + " " + req.url);
      res.setHeader("content-type", "application/json");
      res.end('{"rows":[1]}');
    });
    server.listen(0, "127.0.0.1");
    t.after(() => {
      server.close();
    });
    await once(server, "listening");
    const addr = server.address();
    assert.ok(addr && typeof addr !== "string");
    const { data: start } = await invoke("ui_open", {
      url: "http://127.0.0.1:" + addr.port,
      temporary: true,
      readOnlyPostPaths: [path],
      maxSteps: 12,
      maxMinutes: 3,
    });
    const run = start.id;
    const call = async (name: string, args = {}) =>
      (await invoke("ui_" + name, { run, ...args })).data;
    const set = (mode: string, opts = {}) =>
      call("network", { mode, method: "POST", path, ...opts });
    const click = async () => {
      const ref = (await call("list"))
        .find((s: string) => s.includes("查询"))
        .split(" ")[0];
      const result = await call("click", { ref });
      assert.equal(result.prevented, 2);
      assert.equal(
        result.metrics.find((m: any) => m.method === "GET").network,
        undefined,
      );
      return result;
    };
    let end;
    try {
      assert.deepEqual(start.readOnlyPostPaths, [path]);
      assert.deepEqual(received, ["POST " + path]);
      assert.equal(start.prevented, 1);
      assert.deepEqual((await call("status")).readOnlyPostPaths, [path]);
      await assert.rejects(set("mock"), /Expected method/);
      await assert.rejects(set("http", { status: 301 }), /Too small|Invalid/);
      await assert.rejects(set("timeout", { body: [] }), /Expected method/);
      await assert.rejects(
        set("mock", { path: "/*", body: {} }),
        /Expected method/,
      );
      const reset = async () =>
        assert.equal(
          (await call("network", { mode: "reset" })).network,
          "正常网络",
        );
      for (const [mode, opts, status, feedback] of [
        ["http", { status: 503 }, "503", "HTTP 503"],
        [
          "mock",
          { body: { rows: [], extra: "synthetic-field-never-visible" } },
          "200",
          "暂无数据",
        ],
        ["timeout", { timeoutMs: 350 }, "ERR_TIMED_OUT", "请求超时，请重试"],
      ] as const) {
        await set(mode, opts);
        await assert.rejects(
          set("http", { status: 500 }),
          /Reset the previous/,
        );
        const result = await click();
        const hit = result.metrics.find((m: any) => m.simulated === mode);
        assert.ok(hit, JSON.stringify(result.metrics));
        assert.equal(hit.status, status);
        assert.doesNotMatch(result.alerts.join(), /接口失败，未检测到/);
        assert.match((await call("status")).network, /模拟/);
        assert.ok(
          result.feedback.includes(feedback),
          JSON.stringify(result.feedback),
        );
        if (mode === "timeout")
          assert.ok(hit.durationMs >= 300, JSON.stringify(hit));
        assert.equal(received.filter((s) => s.startsWith("POST")).length, 1);
        await reset();
      }
      const real = await click();
      assert.ok(real.feedback.includes("真实数据"));
      assert.equal(real.metrics.find((m: any) => m.forwarded).status, "200");
      assert.deepEqual(received.sort(), [
        ...Array(4).fill("GET " + path),
        "POST " + path,
        "POST " + path,
      ]);
      const last = await set("mock", { body: [] });
      assert.equal(last.budget.reached, "maxSteps");
      await reset();
      assert.equal((await call("status")).step, 12);
    } finally {
      end = await call("finish");
    }
    const perf = end.performance;
    assert.equal(perf.simulated, 3);
    assert.equal(perf.forwarded, 2);
    assert.equal(perf.blocked, 9);
    assert.ok(!perf.slowestAction?.simulated);
    assert.equal(perf.network + perf.http + perf.business, 0);
    assert.equal(
      perf.ranking.reduce((n: number, r: any) => n + r.samples, 0),
      6,
    );
    for (const file of [
      "summary.json",
      "session.json",
      "report.html",
      "report.md",
      "actions.jsonl",
    ]) {
      const contents = readFileSync(join(end.report, "..", file), "utf8");
      assert.doesNotMatch(contents, /synthetic-field-never-visible|write=1/);
      if (file.startsWith("report."))
        assert.match(contents, /接口模拟命中记录/);
    }
    t.diagnostic(end.report);
  },
);

test("MCP attach rejects unsupported modes and invalid simulation grants before connecting", async (t) => {
  const { invoke } = await connect(t);
  const url = "https://example.test/";
  const simulationTargets = [{ method: "POST", path: "/api/getData" }];
  for (const options of [{ native: true }, { deep: false }]) {
    await assert.rejects(
      invoke("ui_attach", { url, simulationTargets, ...options }),
      /deep CDP/,
    );
  }
  await assert.rejects(
    invoke("ui_open", { url, simulationTargets }),
    /Unrecognized/,
  );
  await assert.rejects(
    invoke("ui_attach", {
      url,
      simulationTargets: [{ method: "GET", path: "/api/*" }],
    }),
    /exact path/,
  );
});

test(
  "MCP attached simulations isolate one tab, retain write protection and clean up after navigation and finish",
  { skip: !process.env.UI_E2E },
  async (t) => {
    const { chromium } = await import("playwright-core");
    const home = mkdtempSync(join(tmpdir(), "ui-attach-test-"));
    t.after(() => rmSync(home, { recursive: true, force: true }));
    const hits: string[] = [];
    const server = createServer((req, res) => {
      if (req.url?.startsWith("/api/")) {
        hits.push(req.method + " " + req.url);
        res.setHeader("Content-Type", "application/json");
        return res.end('{"value":"real"}');
      }
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      res.end(`<button onclick="query()">查询</button><span role="status"></span><iframe src="about:blank"></iframe>
      <script>async function query(){
        const status=document.querySelector('span');
        try{const response=await fetch('/api/v3/customDashboard/widget/getData?obId=metric-private-42&fromShare=false',{method:'POST'});
          status.textContent=response.ok?(await response.json()).value:'HTTP '+response.status;
        }catch{status.textContent='请求超时或失败';}
      }</script>`);
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    t.after(() => server.close());
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    const base = "http://127.0.0.1:" + address.port;
    const url = base + "/#/dashboard/2097";
    const context = await chromium.launchPersistentContext(home, {
      ...(process.env.CHROME_PATH
        ? { executablePath: process.env.CHROME_PATH }
        : { channel: "chrome" }),
      args: ["--remote-debugging-port=0"],
      headless: true,
    });
    t.after(() => context.close());
    const page = context.pages()[0];
    await page.goto(url);
    const other = await context.newPage();
    await other.goto(base + "/#/dashboard/999");
    const policyFile = join(home, "network.json");
    writeFileSync(
      policyFile,
      JSON.stringify({ sites: { [base]: { deny: ["GET /api/protected"] } } }),
    );
    const { invoke } = await connect(t, undefined, home, policyFile);
    const target = {
      method: "POST",
      path: "/api/v3/customDashboard/widget/getData",
    };
    const rule = { mode: "http", ...target, status: 500 };
    const bare = (await invoke("ui_attach", { url })).data.id;
    const readProtected = () =>
      fetch("/api/protected")
        .then((r) => r.status)
        .catch(() => 0);
    try {
      assert.equal(await page.evaluate(readProtected), 0);
      assert.deepEqual(hits, []);
      assert.equal(await other.evaluate(readProtected), 200);
      assert.deepEqual(hits.splice(0), ["GET /api/protected"]);
      await assert.rejects(
        invoke("ui_network", { run: bare, ...rule }),
        /not authorized/,
      );
    } finally {
      await invoke("ui_finish", { run: bare });
    }
    assert.equal(await page.evaluate(readProtected), 200);
    assert.deepEqual(hits.splice(0), ["GET /api/protected"]);
    writeFileSync(policyFile, JSON.stringify({ sites: {} }));
    const start = (
      await invoke("ui_attach", { url, simulationTargets: [target] })
    ).data;
    const run = start.id;
    const call = async (op: string, args = {}) =>
      (await invoke("ui_" + op, { run, ...args })).data;
    const query = async () => {
      const ref = (await call("list"))
        .find((s: string) => s.includes("查询"))
        .split(" ")[0];
      return call("click", { ref });
    };
    const real = () =>
      fetch("/api/v3/customDashboard/widget/getData", { method: "POST" })
        .then((r) => r.status)
        .catch(() => 0);
    let end;
    try {
      assert.deepEqual(start.simulationTargets, [target]);
      assert.deepEqual((await call("status")).simulationTargets, [target]);
      await assert.rejects(
        call("network", { ...rule, path: "/api/else" }),
        /not authorized/,
      );
      await assert.rejects(
        call("network", { ...rule, method: "GET" }),
        /not authorized/,
      );
      await call("network", rule);
      const strict = await query();
      const denied = strict.metrics.find((m: any) => m.method === "POST");
      assert.equal(denied.outcome, "blocked");
      assert.match(denied.simulationMiss, /POST 带查询参数/);
      assert.match(strict.alerts.join(), /模拟未命中/);
      await call("network", { mode: "reset" });
      await call("network", {
        mode: "timeout",
        ...target,
        includeQuery: true,
        timeoutMs: 300,
      });
      const timeout = await query();
      assert.ok(
        timeout.metrics.some(
          (m: any) => m.simulated === "timeout" && m.status === "ERR_TIMED_OUT",
        ),
      );
      // The preceding blocked request produced identical UI feedback.
      assert.equal(
        await page.getByRole("status").textContent(),
        "请求超时或失败",
      );
      await call("network", { mode: "reset" });
      await call("network", { ...rule, includeQuery: true });
      const http = await query();
      assert.ok(
        http.metrics.some(
          (m: any) => m.simulated === "http" && m.status === "500",
        ),
      );
      assert.ok(http.feedback.includes("HTTP 500"));
      assert.deepEqual(hits, []);
      assert.equal(await other.evaluate(real), 200);
      assert.equal(
        await page.evaluate(() =>
          fetch("/api/v3/customDashboard/widget/getData").then((r) => r.status),
        ),
        200,
      );
      assert.equal(await page.frames()[1].evaluate(real), 0);
      assert.equal(
        await page.evaluate(() =>
          fetch("/api/v3/customDashboard/widget/getData/other?x=1", {
            method: "POST",
          })
            .then((r) => r.status)
            .catch(() => 0),
        ),
        0,
      );
      assert.deepEqual(hits, [
        "POST /api/v3/customDashboard/widget/getData",
        "GET /api/v3/customDashboard/widget/getData",
      ]);
      await call("network", { mode: "reset" });
      assert.equal(await page.evaluate(real), 0);
      await call("network", {
        mode: "mock",
        ...target,
        includeQuery: true,
        body: { value: "mocked" },
      });
      assert.ok((await query()).feedback.includes("mocked"));
      await page.goto(base + "/#/outside");
      assert.equal((await call("status")).network, "正常网络");
      assert.equal(
        (await call("network", { mode: "reset" })).targetUnavailable,
        true,
      );
      await page.goto(url);
      assert.equal(await page.evaluate(real), 0);
      await call("network", { mode: "timeout", ...target, timeoutMs: 30000 });
      const requested = page.waitForRequest(
        "**/api/v3/customDashboard/widget/getData",
      );
      const pending = page.evaluate(real);
      await requested;
      assert.equal(
        (await call("network", { mode: "reset" })).network,
        "正常网络",
      );
      assert.equal(await pending, 0);
      assert.deepEqual(hits, [
        "POST /api/v3/customDashboard/widget/getData",
        "GET /api/v3/customDashboard/widget/getData",
      ]);
      await call("network", rule);
    } finally {
      end = await call("finish");
    }
    const checks = end.performance.simulationChecks;
    assert.deepEqual(
      checks.map((r: any) => r.hits),
      [0, 1, 1, 1, 1, 0],
    );
    assert.match(checks.at(-1).noMatch, /未观察到/);
    assert.match(checks[0].reasons[0].reason, /POST 带查询参数/);
    assert.match(JSON.stringify(checks[2].reasons), /请求方法不符/);
    assert.match(JSON.stringify(checks[2].reasons), /iframe/);
    for (const file of [
      "summary.json",
      "session.json",
      "actions.jsonl",
      "report.html",
      "report.md",
    ]) {
      const contents = readFileSync(join(end.report, "..", file), "utf8");
      assert.doesNotMatch(contents, /metric-private-42|fromShare=false/);
      if (file.startsWith("report.")) {
        assert.match(contents, /接口模拟诊断/);
        assert.match(contents, /POST 带查询参数/);
      }
    }
    assert.equal(end.performance.simulated, 4);
    assert.equal(end.performance.http + end.performance.network, 0);
    assert.equal(page.isClosed(), false);
    assert.equal(await page.evaluate(real), 200);
  },
);

test(
  "MCP site policies cover initial requests, survive reset, isolate origins and reload only on new runs",
  { skip: !process.env.UI_E2E },
  async (t) => {
    const home = mkdtempSync(join(tmpdir(), "ui-policy-"));
    t.after(() => rmSync(home, { recursive: true, force: true }));
    const file = join(home, "network.json");
    const { invoke } = await connect(t, undefined, undefined, file);
    const received: string[] = [];
    const server = createServer((req, res) => {
      if (req.url === "/") {
        res.setHeader("content-type", "text/html; charset=utf-8");
        return res.end(`<!DOCTYPE html><button onclick="query()">查询</button><div role="status"></div>
        <script>
        async function query(){
          const calls=[["GET","/items?x=1"],["GET","/private?secret=redacted42"],["HEAD","/head"],
            ["GET","/redirect"],["POST","/query"],["POST","/query?write=1"],
            ["POST","/save"],["POST","/other"],["DELETE","/items"]];
          await Promise.allSettled(calls.map(([method,path])=>fetch(path,{method})));
          document.querySelector("div").textContent="完成"
        }
        query()
        </script>`);
      }
      if (req.url !== "/favicon.ico") received.push(req.method + " " + req.url);
      if (req.url === "/redirect") {
        res.writeHead(302, { location: "/private" });
        return res.end();
      }
      res.setHeader("content-type", "application/json");
      res.end('{"ok":true}');
    });
    server.listen(0, "127.0.0.1");
    t.after(() => {
      server.close();
    });
    await once(server, "listening");
    const addr = server.address();
    assert.ok(addr && typeof addr !== "string");
    const url = "http://127.0.0.1:" + addr.port;
    const configure = (rule: object) =>
      writeFileSync(
        file,
        JSON.stringify({
          sites: {
            [url]: rule,
            "unrelated.example.org": { allow: ["POST /not-visible"] },
          },
        }),
      );
    const rule = {
      allowedMethods: ["GET"],
      allow: ["POST /query", "GET /private"],
      deny: ["GET /private", "POST /save"],
    };
    configure(rule);
    for (const op of ["ui_open", "ui_attach"])
      await assert.rejects(invoke(op, { url, deep: false }), /深度 CDP/);
    await assert.rejects(
      invoke("ui_attach", { url, native: true }),
      /深度 CDP/,
    );
    const open = async () =>
      (
        await invoke("ui_open", {
          url,
          temporary: true,
          readOnlyPostPaths: ["/save", "/other"],
        })
      ).data;
    const start = await open();
    const call = async (op: string, args = {}) =>
      (await invoke("ui_" + op, { run: start.id, ...args })).data;
    let end;
    try {
      assert.deepEqual(start.sitePolicy, {
        origin: url,
        ...rule,
        allowOnly: false,
      });
      assert.deepEqual(start.readOnlyPostPaths.sort(), ["/other", "/query"]);
      const normal = [
        "GET /items?x=1",
        "GET /redirect",
        "POST /other",
        "POST /query",
      ];
      assert.deepEqual(received.splice(0).sort(), normal);
      for (const reason of [
        "命中站点黑名单",
        "站点未允许该请求方法",
        "真实 POST 不允许查询参数",
        "禁止接口重定向",
      ])
        assert.ok(
          start.metrics.some((m: any) => m.blockReason === reason),
          JSON.stringify(start.metrics),
        );
      configure({ allowOnly: true, allow: ["GET /items"] });
      assert.deepEqual((await call("status")).sitePolicy, start.sitePolicy);
      const click = async () => {
        const ref = (await call("list"))
          .find((s: string) => s.includes("查询"))
          .split(" ")[0];
        return call("click", { ref });
      };
      await call("network", {
        mode: "mock",
        method: "GET",
        path: "/private",
        body: [],
      });
      const denied = await click();
      assert.ok(
        denied.metrics.some(
          (m: any) =>
            m.simulationMiss === "命中站点黑名单" && m.outcome === "blocked",
        ),
      );
      assert.deepEqual(received.splice(0).sort(), normal);
      await call("network", { mode: "reset" });
      await click();
      assert.deepEqual(received.splice(0).sort(), normal);
    } finally {
      end = await call("finish");
    }
    assert.equal(end.performance.simulated, 0);
    // Three rounds of nine requests. The redirect origin receives the GET, but its 302 is blocked.
    assert.equal(end.performance.blocked, 18);
    assert.equal(end.performance.forwarded, 6);
    for (const file of [
      "report.html",
      "report.md",
      "summary.json",
      "session.json",
    ]) {
      const content = readFileSync(join(end.report, "..", file), "utf8");
      assert.match(content, /命中站点黑名单/);
      assert.doesNotMatch(content, /redacted42|not-visible|unrelated.example/);
    }
    const next = await open();
    try {
      assert.equal(next.sitePolicy.allowOnly, true);
      assert.deepEqual(next.readOnlyPostPaths, []);
      assert.deepEqual(received, ["GET /items?x=1"]);
      assert.equal(next.prevented, 8);
    } finally {
      await invoke("ui_finish", { run: next.id });
    }
  },
);

test(
  "MCP links transient loading layout, inline errors, retry and extreme mock data to the matching steps",
  { skip: !process.env.UI_E2E },
  async (t) => {
    const { invoke } = await connect(t);
    let hits = 0;
    const server = createServer((req, res) => {
      if (req.url === "/query") hits++;
      res.setHeader("content-type", "text/html;charset=utf-8");
      res.end(`<!doctype html><button onclick="query()">查询</button><section id="card"></section>
        <script>
          const card=document.querySelector('#card');
          async function query(){
            card.innerHTML='<div style="width:65px;line-height:22px;height:22px;overflow:hidden">加载中<br>请稍候</div><div role="progressbar">加载中</div>';
            try {
              const result=await fetch('/query');
              if(!result.ok){
                card.innerHTML='<h3>加载失败</h3><p>Request failed with status code 500</p><button disabled>重试</button>';
                return;
              }
              const data=await result.json();
              card.replaceChildren();
              for(const value of data.rows) {
                const el=document.createElement('div');
                el.style.width='48px';el.textContent=String(value);card.append(el);
              }
              if(!data.rows.length)card.textContent='暂无数据';
            }catch{
              card.innerHTML='<h3>加载失败</h3><p>timeout of 0ms exceeded</p><button onclick="query()">重新加载</button>';
            }
          }
        </script>`);
    });
    server.listen(0, "127.0.0.1");
    t.after(() => {
      server.close();
    });
    await once(server, "listening");
    const addr = server.address();
    assert.ok(addr && typeof addr !== "string");
    const { data: start } = await invoke("ui_open", {
      url: "http://127.0.0.1:" + addr.port,
      temporary: true,
    });
    const call = async (tool: string, args = {}) =>
      (await invoke("ui_" + tool, { run: start.id, ...args })).data;
    async function simulate(mode: string, args: object, label = "查询") {
      await call("network", { mode, method: "GET", path: "/query", ...args });
      const ref = (await call("list"))
        .find((x: string) => x.includes(label))
        .split(" ")[0];
      const result = await call("click", { ref });
      assert.equal(result.metrics[0].simulated, mode);
      assert.doesNotMatch(result.alerts.join(), /接口失败，未检测到/);
      await call("network", { mode: "reset" });
      return result;
    }
    let end;
    try {
      const slow = await simulate("timeout", { timeoutMs: 1600 });
      assert.ok(slow.stability.loadingSamples >= 2);
      assert.match(slow.uiReview.condition, /超时 1600 ms/);
      assert.match(slow.uiReview.summary, /有错误提示.*重试入口中心可命中/);
      assert.match(slow.alerts.join(), /界面待核 .*显示 0ms/);
      assert.match(slow.alerts.join(), /等待期间多次出现.*文字裁切/);
      const failed = await simulate("http", { status: 500 }, "重新加载");
      assert.match(failed.uiReview.condition, /HTTP 500/);
      assert.match(failed.uiReview.summary, /有错误提示/);
      assert.match(failed.alerts.join(), /重试入口已禁用/);
      const mock = await simulate("mock", {
        body: { rows: ["A".repeat(45), 987654321, 0, null] },
      });
      assert.match(
        mock.uiReview.summary,
        /可见零值 1 处，大数值 1 处，长文本 1 处，异常占位值 1 处/,
      );
      assert.match(mock.alerts.join(), /数据越界/);
      const empty = await simulate("mock", { body: { rows: [] } });
      assert.match(empty.uiReview.summary, /有空状态/);
      assert.equal(empty.visual.states.invalid, 0);
      assert.equal(hits, 0);
    } finally {
      end = await call("finish");
    }
    const html = readFileSync(end.report, "utf8");
    assert.match(html, /请求与界面状态 · 4 步/);
    assert.match(html, /界面待核 · 失败后重试入口已禁用/);
    assert.match(
      readFileSync(join(end.report, "..", "report.md"), "utf8"),
      /界面观察 · 模拟 超时/,
    );
    assert.equal(end.performance.simulated, 4);
    assert.equal(end.performance.network + end.performance.http, 0);
    assert.deepEqual(end.findings, []);
    t.diagnostic(end.report);
  },
);

test(
  "component strategies and four interaction checks travel through MCP to the report",
  { skip: !process.env.UI_E2E },
  async (t) => {
    const { invoke } = await connect(t);
    const server = createServer((_req, res) => {
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      res.end(`<style>
        button {font-size:16px;width:120px;height:40px}
        #wide:hover{width:146px;font-size:19px}
        #parent {position:absolute;left:20px;top:130px;width:120px}
        [role=menu]{display:none;position:absolute;top:0;left:230px}
        #parent:hover [role=menu]{display:block}
        #mask{position:fixed;inset:0;background:#0005}
        [role=dialog]{position:fixed;top:80px;left:30%;padding:20px;background:white}
        #jump{position:absolute;top:240px;left:20px}
        #blink{position:absolute;top:310px;left:20px}
      </style>
      <button id=wide>样式</button><button id=stable>正常</button>
      <button aria-haspopup="dialog" onclick="mask.hidden=box.hidden=false">查看详情</button>
      <button id=animate>刷新视图</button>
      <div id=parent><button aria-haspopup="menu">展开菜单</button><div role=menu><button role=menuitem>子项</button></div></div>
      <button id=jump>位置</button><button id=blink>可见性</button>
      <button disabled>禁用</button><button>删除</button>
      <div id=mask class=mask hidden></div><div id=box role=dialog hidden>
        <button onclick="document.querySelector('#nested').hidden=false">查看说明</button>
        <div id=nested role=dialog hidden><button>说明内容</button></div>
      </div>
      <script>
      document.onkeydown=e=>{
        if(e.key!=='Escape')return;
        const nested=document.querySelector('#nested');
        if(!nested.hidden){nested.hidden=true;return;}
        box.hidden=true;
        mask.style.opacity="0";
      };
      document.querySelector("#animate").onclick=()=>{
        jump.style.left="60px";blink.style.visibility="hidden";
        const btn=document.querySelector("#animate");
        btn.setAttribute("aria-busy","true");btn.disabled=true;btn.style.width="136px";
        setTimeout(()=>{btn.removeAttribute("aria-busy");btn.disabled=false;btn.style.width="120px"},180);
        setTimeout(()=>{jump.style.left="20px";blink.style.visibility="visible"},180);
      };
      </script>`);
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    t.after(() => server.close());
    const url =
      "http://127.0.0.1:" + (server.address() as { port: number }).port;
    const { data: start } = await invoke("ui_open", { url, temporary: true });
    const call = async (name: string, label?: string) => {
      let ref;
      if (label) {
        const { data: list } = await invoke("ui_list", { run: start.id });
        const found = list.find((x: string) => x.includes(label));
        assert.ok(found, label + " missing");
        ref = found.split(" ")[0];
      }
      return (
        await invoke("ui_" + name, { run: start.id, ...(ref ? { ref } : {}) })
      ).data;
    };
    let result;
    try {
      const plan = await call("plan");
      assert.ok(
        plan.strategies.some(
          (s: { component: string; action: string }) =>
            s.component === "菜单" && s.action === "hover",
        ),
      );
      assert.doesNotMatch(plan.next.join(" "), /禁用|删除/);
      const stable = await call("hover", "正常");
      assert.deepEqual(stable.interaction.warnings, []);
      const wide = await call("hover", "样式");
      assert.match(wide.interaction.warnings.join(" "), /宽高变化最多 26 px/);
      assert.match(wide.interaction.summary, /悬停/);
      const menu = await call("hover", "展开菜单");
      assert.match(menu.explore.next[0], /^hover .*子项/);
      const lost = await call("hover", "子项");
      assert.equal(lost.result.status, "UNEXPECTED");
      assert.ok(lost.interaction.path.segments > 1);
      assert.match(lost.interaction.warnings.join(" "), /段消失/);
      const shift = await call("click", "刷新视图");
      assert.match(shift.interaction.summary, /禁用.*加载.*136×40.*120×40/);
      assert.match(shift.interaction.warnings.join(" "), /位移后复位（40 px/);
      assert.match(shift.interaction.warnings.join(" "), /消失后重现/);
      const opened = await call("click", "查看详情");
      assert.match(opened.interaction.summary, /弹窗 0 → 1/);
      assert.ok(opened.explore.layerCheck);
      const nested = await call("click", "查看说明");
      assert.match(nested.interaction.summary, /弹窗 1 → 2/);
      const firstClose = await call("escape");
      assert.match(firstClose.interaction.summary, /弹窗 2 → 1/);
      assert.deepEqual(firstClose.interaction.warnings, []);
      const closed = await call("escape");
      assert.match(closed.interaction.warnings.join(" "), /遮罩/);
    } finally {
      result = await call("finish");
    }
    const html = readFileSync(result.report, "utf8");
    assert.match(html, /悬停路径、浮层与控件状态/);
    assert.match(html, /交互待核/);
    assert.equal(result.findings.length, 0);
  },
);
