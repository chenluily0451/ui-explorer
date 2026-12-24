import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { Worker } from "node:worker_threads";
import { once } from "node:events";
import { escapeHtml } from "../.agents/skills/ui-explorer/scripts/report.ts";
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
    [join(scripts, "ui.ts"), ...args],
    { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
  );
  return out ? JSON.parse(out) : null;
}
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
      const initial = cli("open", url);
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
      } finally {
        const { report } = run("finish");
        const html = readFileSync(report, "utf8");
        assert.ok(!html.includes("<test>"));
        assert.ok(!existsSync(join(root, ".ui-explorer/runs", id, "profile")));
        assert.throws(() => run("scan"), /closed/);
      }
    } finally {
      await server.terminate();
    }
  },
);
