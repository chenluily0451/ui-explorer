import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { join, dirname } from "node:path";
import { tmpdir } from "node:os";
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { createPolicy } from "../.agents/skills/ui-explorer/scripts/forms.ts";

test("dashboard approval requires exact scope and name", () => {
  const url = "https://test.example/share.html#/share/workbench-new",
    name = "UI验收-12";
  const policy = createPolicy(JSON.stringify({ name, url }));
  assert.equal(policy.url, url);
  assert.ok(!JSON.stringify(policy).includes(name));
  for (const bad of [
    { url, name: "  " },
    { url, name: " X" },
    { url, name: "a".repeat(65) },
    { url, name: "x\n" },
    { url, name, extra: 1 },
    { url: url + "?x=1", name },
    { url: "https://x:y@host/", name },
    { url: "file:///tmp", name },
  ]) {
    assert.throws(() => createPolicy(JSON.stringify(bad)));
  }
});

const html = `<meta charset=utf-8><style>
label{display:inline-block;position:relative;padding:8px}label input{position:absolute;opacity:0}
[role=dialog]{padding:24px;border:1px solid #ddd}button{margin:6px}
</style>
<button onclick="menu.hidden=false">添加入口</button>
<button>保 存</button><button>确 定</button><button>新建仪表盘</button>
<div id="menu" hidden role=menu><div role=menuitem onclick="modal.hidden=false;menu.hidden=true;form.reset();link.hidden=true;">
<span data-testid="workbench-sidebar-v2-create-dashboard-menu-item">新建仪表盘</span></div></div>
<div id="modal" role=dialog hidden>
<h2 class=ant-modal-title>新建仪表盘</h2>
<form id=form onsubmit="return false">
<div class="ant-form-item"><div class="ant-form-item-label"><label>仪表盘名称</label></div>
<input id=n maxlength=64 placeholder="请输入仪表盘名称" data-testid="workbench-dashboard-v2-create-name-input"></div>
<div>是否外链网页
<label><input type=radio name=external checked onchange="link.hidden=true">否</label>
<label><input type=radio name=external onchange="link.hidden=false">是</label>
<input id=link placeholder="网页链接" hidden></div>
</form>
<button onclick="modal.hidden=true">取 消</button>
<button type=button data-testid="workbench-dashboard-v2-create-confirm" onmouseenter="if(!window.changed){window.changed=true;n.value='UI验收-新建仪表盘-456'}" onclick="save()">确 定</button>
<button>交给 AI 搭建</button></div>
<div role=status id=result></div>
<label><input type=checkbox>模拟项</label>
<label><input type=checkbox disabled>不可用项</label>
<select aria-label="类型"><option>默认</option><option>自定义</option></select>
<input type=password placeholder="机密">
<script>
async function save(){
 await fetch('/save',{method:'POST',body:n.value});
 result.textContent="新建仪表盘成功";
 const item=document.createElement("span");item.className="ant-tree-node-selected";item.textContent=n.value;document.body.appendChild(item);
 modal.hidden=true;
}
</script>`;
const cli = async (...args: string[]) => {
  const { stdout } = await promisify(execFile)(
    process.execPath,
    [".agents/skills/ui-explorer/scripts/ui.ts", "--cli", ...args],
    {
      timeout: 45000,
      env: { ...process.env, UI_EXPLORER_NO_UPDATE_CHECK: "1" },
    },
  );
  return stdout && JSON.parse(stdout);
};

test(
  "CLI alone handles cross-origin dashboard form, cancel, checks, and exactly one authorized click",
  { skip: !process.env.UI_E2E },
  async (t) => {
    const folder = mkdtempSync(join(tmpdir(), "ui-create-"));
    t.after(() => rmSync(folder, { recursive: true, force: true }));
    const saved: string[] = [];
    let child = "";
    const server = createServer((req, res) => {
      if (req.url === "/save") {
        let body = "";
        req.on("data", (c) => (body += c));
        req.on("end", () => {
          saved.push(body);
          res.end("ok");
        });
        return;
      }
      res.setHeader("Content-Type", "text/html;charset=utf-8");
      res.end(
        req.url === "/"
          ? `<iframe width=950 height=650 src="${child}/share.html#/workbench"></iframe>`
          : html,
      );
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    t.after(() => server.close());
    const a = server.address();
    if (!a || typeof a === "string") throw Error();
    const top = "http://127.0.0.1:" + a.port;
    child = "http://localhost:" + a.port;
    const name = "UI验收-新建仪表盘-123",
      file = join(folder, "create.json");
    writeFileSync(
      file,
      JSON.stringify({ url: child + "/share.html#/workbench", name }),
    );
    await assert.rejects(
      cli("open", top, "--deep", "--dashboard-create", file),
      /ordinary/,
    );
    // The temporary Chrome stands in for an already open workbench.
    const host = await cli("open", top, "--standard", "--temporary");
    t.after(async () => {
      await cli("finish", host.id);
    });
    await assert.rejects(
      cli("preflight", host.id, "missing"),
      /Missing --dashboard-create/,
    );
    const previous = process.env.UI_EXPLORER_CHROME_DIR;
    process.env.UI_EXPLORER_CHROME_DIR = join(
      process.cwd(),
      ".ui-explorer/runs",
      host.id,
      "profile",
    );
    let id: string;
    try {
      id = (await cli("attach", top + "/", "--dashboard-create", file)).id;
    } finally {
      if (previous === undefined) delete process.env.UI_EXPLORER_CHROME_DIR;
      else process.env.UI_EXPLORER_CHROME_DIR = previous;
    }
    const run = (op: string, ...args: string[]) => cli(op, id, ...args);
    const ref = async (pattern: RegExp) => {
      const controls: string[] = await run("list");
      const found = controls.filter((line) => pattern.test(line));
      assert.equal(
        found.length,
        1,
        pattern + " " + JSON.stringify(controls).slice(0, 1200),
      );
      return found[0].split(" ")[0];
    };
    const open = async () => {
      await run("click", await ref(/button 添加入口/));
      const item = await ref(/menuitem 新建仪表盘/);
      await assert.rejects(run("click", item), /unsafe/);
      await run("open-form", item);
    };
    const key = /text 请输入仪表盘名称/,
      ok = /仅 submit-create/;
    let final;
    try {
      await run("frame", "0", child);
      for (const pattern of [
        /button 保 存/,
        /button 确 定/,
        /button 新建仪表盘/,
        /机密/,
        /不可用项/,
      ])
        await assert.rejects(run("click", await ref(pattern)), /unsafe/);
      await assert.rejects(
        run("open-form", await ref(/button 新建仪表盘/)),
        /unsafe/,
      );
      assert.equal(
        (await run("choose", await ref(/checkbox 模拟项/), "on")).form.matches,
        true,
      );
      assert.equal(
        (await run("choose", await ref(/checkbox 模拟项/), "on")).form.matches,
        true,
      );
      assert.equal(
        (await run("choose", await ref(/select 类型/), "自定义")).form.matches,
        true,
      );
      await open();
      await assert.rejects(run("click", await ref(/交给 AI/)), /unsafe/);
      await assert.rejects(run("click", await ref(ok)), /unsafe/);
      await assert.rejects(run("preflight", await ref(ok)), /mismatch/);
      await run("fill", await ref(key), "   ");
      assert.equal(
        (await run("expect", await ref(key), "")).form.matches,
        false,
      );
      await assert.rejects(run("preflight", await ref(ok)), /mismatch/);
      assert.equal((await run("clear", await ref(key))).form.matches, true);
      assert.equal(
        (await run("expect", await ref(key), "")).form.matches,
        true,
      );
      await run("fill", await ref(key), name);
      assert.equal(
        (await run("choose", await ref(/radio 是/), "on")).form.matches,
        true,
      );
      assert.equal(
        (await run("expect", await ref(/radio 否/), "off")).form.matches,
        true,
      );
      await assert.rejects(run("preflight", await ref(ok)), /mismatch/);
      await run("click", await ref(/取 消/));
      assert.equal(saved.length, 0);
      await open();
      assert.equal(
        (await run("expect", await ref(key), "")).form.matches,
        true,
      );
      assert.equal(
        (await run("expect", await ref(/radio 否/), "on")).form.matches,
        true,
      );
      const wrong = "UI验收-新建仪表盘-456";
      await run("fill", await ref(key), wrong);
      await assert.rejects(run("preflight", await ref(ok)), /mismatch/);
      await run("fill", await ref(key), name);
      await assert.rejects(
        run("submit-create", await ref(ok)),
        /preflight required/,
      );
      assert.equal(
        (await run("preflight", await ref(ok))).form.nameMatches,
        true,
      );
      // This fixture changes to a same-length name when the submit button receives the pointer.
      await assert.rejects(
        run("submit-create", await ref(ok)),
        /preflight mismatch/,
      );
      assert.equal(saved.length, 0);
      assert.equal(
        (await run("expect", await ref(key), wrong)).form.matches,
        true,
      );
      await run("fill", await ref(key), name);
      await run("preflight", await ref(ok));
      const submitted = await run("submit-create", await ref(ok));
      assert.equal(submitted.form.submitted, true);
      assert.match(submitted.feedback.join(""), /新建仪表盘成功/);
      assert.deepEqual(saved, [name]);
      assert.equal((await run("verify-created")).form.matches, true);
      await open();
      await run("fill", await ref(key), name);
      await assert.rejects(run("preflight", await ref(ok)), /already used/);
      assert.deepEqual(saved, [name]);
    } finally {
      final = await run("finish");
      t.diagnostic(final.report);
    }
    const summary = JSON.parse(readFileSync(final.summary, "utf8"));
    assert.equal(
      summary.performance.requests.filter((m: any) => m.path.endsWith("/save"))
        .length,
      1,
    );
    for (const artifact of [
      "session.json",
      "summary.json",
      "report.md",
      "report.html",
      "actions.jsonl",
    ])
      assert.ok(
        !readFileSync(join(dirname(final.summary), artifact), "utf8").includes(
          "UI验收-新建仪表盘-456",
        ),
        artifact,
      );
  },
);
