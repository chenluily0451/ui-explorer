import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { dir, type Session } from "./browser.ts";
import type { View } from "./page.ts";

export type Step = {
  action: string;
  at: string;
  screen: string;
  alerts: string[];
  state: string;
  shot?: string;
  clipped: boolean;
};
export type Run = Session & {
  steps: Step[];
  notes: string[];
  last?: View;
  started: number;
  closed: boolean;
};
export function escapeHtml(s: string) {
  return s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}
export function save(r: Run) {
  const write = (file: string, data: string) =>
    writeFileSync(join(dir(r), file), data, { mode: 0o600 });
  const alerts = [...new Set(r.steps.flatMap((s) => s.alerts))];
  const shots = r.steps.filter((s) => s.shot);
  const stats = [
    ["观察记录", r.steps.length],
    ["不同状态", new Set(r.steps.map((s) => s.state)).size],
    ["待核查信号", alerts.length],
    ["截图", shots.length],
  ];
  const summary = {
    id: r.id,
    origin: r.origin,
    closed: r.closed,
    stats: Object.fromEntries(stats),
    alerts,
    notes: r.notes,
    steps: r.steps,
  };
  write("session.json", JSON.stringify(r));
  write("summary.json", JSON.stringify(summary, null, 2));
  write(
    "actions.jsonl",
    r.steps.map((s) => JSON.stringify(s)).join("\n") + "\n",
  );
  const e = escapeHtml;
  const list = (arr: string[]) =>
    arr.map((x) => `<li>${e(x)}</li>`).join("") || "<li>暂无</li>";
  const status = r.closed ? "已结束" : "进行中";
  const limits =
    "仅记录已探索的视口与主文档。信号需复核，未发现信号不代表全部通过。" +
    (r.steps.some((t) => t.clipped) ? " 存在采样截断。" : "");
  write(
    "report.html",
    `<!doctype html><html lang="zh"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self'; style-src 'unsafe-inline'">
<title>UI Explorer · ${e(r.origin)}</title><style>
body{background:#f3f6fa;color:#182c3c;font:15px/1.6 system-ui;margin:0 auto;padding:5vw;max-width:1024px}
header,section{border-radius:16px;background:white;padding:24px;margin:16px 0;overflow-wrap:anywhere}
header{background:#102939;color:white}small{color:#7193a1}header small{color:#7de4cb;letter-spacing:2px}
h1,h2{margin:6px 0}h2{font-size:18px}nav{display:grid;grid-template-columns:repeat(auto-fit,minmax(100px,1fr));gap:10px}
b{font-size:28px;display:block}li{margin:6px 0}article{border-top:1px solid #e4ebef;padding:14px 0}
img{width:100%;border:1px solid #dde6ef;border-radius:8px;margin-top:10px}aside{color:#984216}
</style><header><small>UI EXPLORER　/　${status}</small><h1>${e(r.origin)}</h1>
<p>${new Date(r.started).toLocaleString("zh-CN")} · ${r.id.slice(0, 8)}</p>
<nav>${stats.map(([k, v]) => `<div><b>${v}</b>${k}</div>`).join("")}</nav></header>
<section><h2>验收记录</h2><ul>${list(r.notes)}</ul><p>${limits}</p></section>
<section><h2>待核查信号</h2><ul>${list(alerts)}</ul></section>
<section><h2>操作与证据</h2>${r.steps
      .map(
        (
          s,
          i,
        ) => `<article><small>${i + 1}　·　${e(s.screen)}　·　${s.at.slice(11, 19)} UTC</small>
<h2>${e(s.action)}</h2><aside>${s.alerts.map(e).join("<br>")}</aside>
${s.shot ? `<a href="${s.shot}"><img loading="lazy" alt="第 ${i + 1} 步" src="${s.shot}"></a>` : ""}</article>`,
      )
      .join("")}</section></html>`,
  );
  const md = (s: string) =>
    e(s)
      .replace(/([\\\x60_*[\]()!|#])/g, "\\$1")
      .replace(/[\r\n]/g, " ");
  write(
    "report.md",
    [
      `# UI Explorer · ${md(r.origin)} · ${status}`,
      stats.map((a) => a.join(" ")).join(" / "),
      limits,
      "## 验收记录",
      ...r.notes.map((n) => "- " + md(n)),
      "## 待核查信号",
      ...alerts.map((a) => "- " + md(a)),
      "## 操作与证据",
      ...r.steps.map(
        (s, i) =>
          `${i + 1}. ${md(s.action)} · ${md(s.screen)} ${s.alerts.map(md).join(" / ")}` +
          (s.shot ? `\n\n   ![截图](${s.shot})` : ""),
      ),
    ].join("\n\n"),
  );
}
