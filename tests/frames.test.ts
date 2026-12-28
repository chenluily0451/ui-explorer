import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { createServer } from "node:http";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { localEndpoint } from "../.agents/skills/ui-explorer/scripts/attach.ts";
import { frameScope } from "../.agents/skills/ui-explorer/scripts/frames.ts";

test("macOS picker accepts only local Chrome debug metadata", () => {
  const path = "/devtools/browser/00000000-0000-0000-0000-000000000000";
  assert.equal(localEndpoint("12456\n" + path), "ws://127.0.0.1:12456" + path);
  for (const raw of [
    "0\n" + path,
    "65536\n" + path,
    "12345\n//example.org",
    "12345\n" + path + "?key",
    "ws://example.org",
  ])
    assert.throws(() => localEndpoint(raw));
});
test("only exact frame origins, without credentials, path or wildcard", () => {
  for (const source of [
    "https://host/test",
    "https://a:b@host",
    "data:,text",
    "*",
    "https://host?secret",
    "file:///",
  ]) {
    assert.throws(() => frameScope("0", source));
  }
  assert.throws(() => frameScope("-1", "https://host"));
  assert.deepEqual(frameScope("2", "https://host:8443"), {
    index: 2,
    origin: "https://host:8443",
  });
});

test(
  "cross-site controls, ancestor hit-testing, focus, stale references and nested frames",
  { skip: !process.env.UI_E2E },
  async (t) => {
    let child = "",
      top = "";
    const server = createServer((req, res) => {
      res.setHeader("content-type", "text/html; charset=utf-8");
      if (req.url === "/")
        res.end(`<button>展开</button>
 <iframe src="${child}/embed" style="position:absolute;left:140px;top:120px;border:4px solid;height:400px;width:580px"></iframe>
 <div style="position:absolute;top:124px;left:145px;width:110px;height:42px;background:black"></div>`);
      else if (req.url === "/embed")
        res.end(`<body style="height:1300px"><button>遮挡</button><button style="margin-left:110px" onclick="this.innerText='成功'">展开</button>
 <button>删除</button><input placeholder="查找"><div style="cursor:pointer" onclick="this.innerText='自定义成功'">更多选项</div>
 <button onclick="location.reload()">刷新</button><iframe src="${top}/inner"></iframe></body>`);
      else
        res.end(
          "<button onclick=\"this.innerText='嵌套成功'\">嵌套按钮</button>",
        );
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    t.after(() => server.close());
    const port = (server.address() as AddressInfo).port;
    top = "http://127.0.0.1:" + port;
    child = "http://localhost:" + port;
    async function cli(...args: string[]) {
      const { stdout } = await promisify(execFile)(
        process.execPath,
        [".agents/skills/ui-explorer/scripts/ui.ts", "--cli", ...args],
        { timeout: 45000 },
      );
      return stdout && JSON.parse(stdout);
    }
    await assert.rejects(cli("attach", top, "--record"), /attach URL/);
    await assert.rejects(cli("attach", top + "/?x=1"), /origin and path/);
    const start = await cli("open", top, "--standard", "--temporary");
    const run = (op: string, ...args: string[]) => cli(op, start.id, ...args);
    const find = async (label: string) =>
      (await run("list")).find((s: string) => s.includes(label)).split(" ")[0];
    try {
      assert.equal(start.frames[0].origin, child);
      const before = await find("展开");
      const oldDir = process.env.UI_EXPLORER_CHROME_DIR;
      process.env.UI_EXPLORER_CHROME_DIR =
        process.cwd() + "/.ui-explorer/runs/" + start.id + "/profile";
      try {
        await assert.rejects(
          cli("attach", top + "/nonexistent"),
          /Chrome 标签页/,
        );
        const local = await cli(
          "attach",
          top,
          "--standard",
          "--max-steps",
          "4",
        );
        try {
          assert.equal(local.deep, false);
          const frame = await cli("frame", local.id, "0", child);
          assert.ok(frame.controls.some((c: string) => c.includes("展开")));
          const input = frame.controls
            .find((c: string) => c.includes("查找"))
            .split(" ")[0];
          await cli("hover", local.id, input);
          const last = await cli("resize", local.id, "900", "700");
          assert.equal(last.budget.reached, "maxSteps");
          await assert.rejects(cli("scan", local.id), /Budget reached/);
        } finally {
          await cli("finish", local.id);
        }
        assert.deepEqual((await run("scan")).viewport, start.viewport);
      } finally {
        if (oldDir) process.env.UI_EXPLORER_CHROME_DIR = oldDir;
        else delete process.env.UI_EXPLORER_CHROME_DIR;
      }
      await assert.rejects(run("frame", "0", top), /origin/);
      const scoped = await run("frame", "0", child);
      assert.equal(scoped.scope[0].origin, child);
      await assert.rejects(run("click", before), /unsafe/);
      for (const name of ["删除", "遮挡"])
        await assert.rejects(run("click", await find(name)), /unsafe/);
      const ref = await find("展开");
      await run("hover", ref);
      await run("click", ref);
      assert.ok(await find("成功"));
      await run("type", await find("查找"), "hello");
      assert.ok(await find("字数5"));
      await run("click", await find("更多选项"));
      assert.ok(await find("自定义成功"));
      await run("frame", "0", top);
      await run("click", await find("嵌套按钮"));
      assert.ok(await find("嵌套成功"));
      await run("frame", "top");
      await run("frame", "0", child);
      const old = await find("查找");
      await run("click", await find("刷新"));
      await assert.rejects(run("click", old), /unsafe/);
      await run("scroll", "100");
      await run("frame", "top");
      assert.equal(await find("展开"), before);
    } finally {
      await run("finish");
    }
  },
);
