import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { dirname, join } from "node:path";

test(
  "deep CLI navigates delayed menus, recovers via new refs and exports evidence",
  { skip: !process.env.UI_E2E },
  async (t) => {
    const server = createServer((req, res) => {
      if (req.url === "/options") {
        setTimeout(() => res.end("ok"), 1100);
        return;
      }
      res.setHeader("content-type", "text/html;charset=utf-8");
      res.end(`<button id="more" aria-expanded="false">更多</button>
    <div id="menu" hidden><button id="config" aria-expanded="false">高级配置</button>
    <div id="pane" hidden><button id="legend">图例</button></div></div>
    <script>
    more.onclick=async()=>{
      more.setAttribute('aria-expanded','true');
      menu.setAttribute("aria-busy","true");menu.hidden=false;
      config.hidden=true;await fetch("/options");
      config.hidden=false;menu.setAttribute("aria-busy","false");
    };
    config.onclick=()=>{config.setAttribute("aria-expanded","true");pane.hidden=false};
    document.onkeydown=e=>{if(e.key==="Escape"){
      more.style.marginLeft="40px";menu.hidden=pane.hidden=true;
      more.setAttribute("aria-expanded","false");config.setAttribute("aria-expanded","false");
    }};
    </script>`);
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    t.after(() => server.close());
    const addr = server.address();
    if (!addr || typeof addr === "string") throw Error();
    async function cli(...args: string[]) {
      const { stdout } = await promisify(execFile)(
        process.execPath,
        [".agents/skills/ui-explorer/scripts/ui.ts", "--cli", ...args],
        { timeout: 45000 },
      );
      return stdout && JSON.parse(stdout);
    }
    const first = await cli(
      "open",
      "http://127.0.0.1:" + addr.port,
      "--deep",
      "--temporary",
    );
    const run = (op: string, ...args: string[]) => cli(op, first.id, ...args);
    let report: string;
    try {
      const initial = first.explore.next[0].split(" ")[1];
      const popup = await run("click", initial);
      assert.equal(popup.result.status, "SUCCESS");
      assert.ok(popup.stability.elapsed >= 1000);
      assert.match(popup.explore.next[0], /高级配置/);
      const opened = await run("click", popup.explore.next[0].split(" ")[1]);
      assert.equal(opened.explore.depth, 2);
      const close = await run("escape");
      assert.deepEqual(close.explore.recovery.path, [
        "更多",
        "高级配置",
        "图例",
      ]);
      const plan = await run("plan");
      assert.notEqual(plan.recovery.action, "click " + initial);
      const back = await run(
        ...(plan.recovery.action.split(" ") as [string, string]),
      );
      assert.equal(back.explore.node, plan.recovery.expected);
      assert.equal(back.result.recovery.matched, true);
      const again = await run(
        ...(back.explore.recovery.action.split(" ") as [string, string]),
      );
      assert.equal(again.explore.node, opened.explore.node);
      assert.equal(again.result.recovery.matched, true);
      assert.match(again.explore.next[0], /图例/);
      const click = await run("click", again.explore.next[0].split(" ")[1]);
      assert.equal(click.result.status, "NO_CHANGE");
    } finally {
      report = (await run("finish")).report;
    }
    const output = dirname(report);
    assert.match(readFileSync(report, "utf8"), /探索路径与待测分支/);
    assert.match(
      readFileSync(join(output, "report.md"), "utf8"),
      /更多 → 高级配置/,
    );
    const summary = JSON.parse(
      readFileSync(join(output, "summary.json"), "utf8"),
    );
    assert.equal(summary.progress.maxDepth, 2);
    assert.equal(summary.steps.at(-1).result.status, "NO_CHANGE");
    assert.equal(summary.exploration.graph.edges.length, 6);
    assert.equal(summary.issues.length, 0);
  },
);
