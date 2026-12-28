import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { readFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import {
  budget,
  coverage,
  discover,
  guard,
  mark,
  queue,
  type Exploration,
} from "../.agents/skills/ui-explorer/scripts/explore.ts";
import type { View } from "../.agents/skills/ui-explorer/scripts/page.ts";

test("deep exploration separates candidates, interactions, verification and blocked actions", () => {
  const plan: Exploration = { branches: [] };
  const view = {
    items: [
      { key: "1", id: "r", group: "A", role: "region", label: "表格" },
      {
        key: "2",
        id: "s",
        group: "B",
        role: "switch",
        label: "状态",
        readonly: true,
      },
      { key: "3", id: "t", group: "B", role: "tab", label: "高级配置" },
    ],
  } as View;
  discover(plan, view, 1);
  assert.match(queue(plan, view)[0], /^click t/);
  assert.throws(() => guard(view.items[1], "click", ""));
  assert.throws(() => guard(view.items[0], "type", "foo"));
  assert.throws(() => guard(view.items[0], "pan", "100"));
  assert.throws(() => mark(plan, "3", "checked", "未操作", 1));
  discover(plan, view, 2, view.items[2], "click");
  mark(plan, "3", "checked", "页签选中", 2);
  mark(plan, "2", "skip", "自动保存", 2);
  assert.equal(plan.branches.length, 3);
  assert.equal(coverage(plan)[1].percent, 50);
  assert.equal(coverage(plan)[1].verified, 1);
  assert.deepEqual(queue(plan, view), ["hover r A 表格"]);
  assert.equal(budget().steps, 60);
});
test(
  "deep mode reveals hover actions and scrolls within a drawer",
  { skip: !process.env.UI_E2E },
  async (t) => {
    let writes = 0;
    const server = createServer((req, res) => {
      if (req.method === "POST") {
        writes++;
        res.end();
        return;
      }
      if (req.url === "/session") {
        res.end(req.headers.cookie === "test=ok" ? "已登录" : "未登录");
        return;
      }
      res.setHeader("Set-Cookie", "test=ok; HttpOnly; SameSite=Lax; Path=/");
      res.setHeader("content-type", "text/html;charset=utf-8");
      res.end(`<style>article{width:280px;height:180px}article span{display:none;cursor:pointer}article:hover span{display:inline-block}aside{overflow:auto;width:320px;height:190px}</style>
 <button onclick="setTimeout(()=>fetch('/widget/update',{method:'POST'}).catch(()=>this.innerText='写入已阻止'),650)">关闭弹层</button>
 <article aria-label="表格"><h3>表格</h3><span onclick="document.querySelector('aside').hidden=false">设置</span></article>
 <aside hidden aria-label="详情"><button role="tab" onclick="this.setAttribute('aria-selected','true')">自定义配置</button>
 <input type="checkbox" aria-label="开启"><button>删除</button><div style="height:440px"></div><button>检查结果</button></aside><button id="session" onclick="fetch('/session').then(r=>r.text()).then(x=>this.innerText=x)">检查会话</button>`);
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    t.after(() => server.close());
    async function cli(...args: string[]) {
      const { stdout } = await promisify(execFile)(
        process.execPath,
        [".agents/skills/ui-explorer/scripts/ui.ts", "--cli", ...args],
        { timeout: 45000 },
      );
      return stdout && JSON.parse(stdout);
    }
    const origin = "http://127.0.0.1:" + (server.address() as AddressInfo).port;
    const start = await cli("open", origin + "/#/local", "--temporary");
    const run = (op: string, ...args: string[]) => cli(op, start.id, ...args);
    const find = async (text: string) =>
      (await run("list")).find((s: string) => s.includes(text))?.split(" ")[0];
    let report;
    try {
      assert.equal(start.transport, "cli");
      assert.equal(start.deep, true);
      assert.ok(!(await find("设置")));
      await run("hover", await find("region 表格"));
      await run("click", await find("设置"));
      assert.ok(!(await find("检查结果")));
      await assert.rejects(run("click", await find("开启")), /read-only/);
      await assert.rejects(run("click", await find("删除")), /unsafe/);
      await run("click", await find("自定义配置"));
      const b = (await run("plan")).branches.find(
        (x: any) => x.label === "自定义配置",
      );
      await run("checked", b.key, "激活态可见");
      await run("pan", await find("scrollbox"), "450");
      assert.ok(await find("检查结果"));
      assert.ok(!(await find("自定义配置")));
      await run("click", await find("关闭弹层"));
      await new Promise((resolve) => setTimeout(resolve, 850));
      await run("scan");
      assert.ok(await find("写入已阻止"));
      assert.equal(writes, 0);
      const previous = process.env.UI_EXPLORER_CHROME_DIR;
      process.env.UI_EXPLORER_CHROME_DIR =
        process.cwd() + "/.ui-explorer/runs/" + start.id + "/profile";
      try {
        await assert.rejects(
          cli("attach", origin + "/#/other", "--deep"),
          /Chrome 标签页/,
        );
        const attached = await cli("attach", origin + "/#/local");
        try {
          assert.equal(attached.deep, true);
          const ref = async (label: string) =>
            (await cli("list", attached.id))
              .find((row: string) => row.includes(label))
              .split(" ")[0];
          await cli("pan", attached.id, await ref("scrollbox"), "-450");
          const check = await cli("click", attached.id, await ref("检查会话"));
          assert.equal(attached.navigation, undefined);
          assert.equal(check.metrics[0].path, "/session");
          assert.ok(check.metrics[0].durationMs >= 0);
          assert.ok(
            check.controls.some((row: string) => row.includes("已登录")),
          );
        } finally {
          await cli("finish", attached.id);
        }
      } finally {
        if (previous === undefined) delete process.env.UI_EXPLORER_CHROME_DIR;
        else process.env.UI_EXPLORER_CHROME_DIR = previous;
      }
      assert.ok(
        (await run("scan")).controls.some((row: string) =>
          row.includes("已登录"),
        ),
      );
    } finally {
      report = (await run("finish")).report;
    }
    assert.match(readFileSync(report, "utf8"), /激活态可见/);
    assert.match(readFileSync(report, "utf8"), /深度模式已拦截 POST/);
  },
);

test("native plan diversifies repeated items and prioritizes new child entries", () => {
  const plan: Exploration = { branches: [] };
  const view = {
    items: ["filter", "filter", "筛选器", "发布"].map((label, n) => ({
      key: String(n),
      id: String(n),
      role: "button",
      group: "A",
      label,
      nativeClick: n !== 3,
    })),
  } as unknown as View;
  discover(plan, view, 1);
  assert.deepEqual(
    queue(plan, view, true).map((s) => s.split(" ")[1]),
    ["2", "0", "1"],
  );
  view.items.push({
    ...view.items[0],
    key: "4",
    id: "4",
    label: "其他设置",
    role: "summary",
  });
  discover(plan, view, 2, view.items[2], "click");
  assert.match(queue(plan, view, true)[0], /^click 4 /);
  view.items[1].overlay = true;
  assert.match(queue(plan, view, true)[0], /^click 1 /);
});
