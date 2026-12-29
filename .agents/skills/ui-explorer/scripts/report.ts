import { isLayoutSignal, layoutSummary, type compareLayout } from "./layout.ts";
import { reportTabs, categories } from "./tabs.ts";
import { networkReport } from "./performance.ts";
import type { Result } from "./transition.ts";
import type { Stability } from "./stability.ts";
import { progress, pending } from "./planner.ts";
import { trail } from "./graph.ts";
import { regionsAt, shotCount } from "./evidence.ts";
import { coverage, type Exploration } from "./explore.ts";
import { createHash, randomUUID } from "node:crypto";
import type { Cursor } from "./signals.ts";
import { readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { dir, type Session } from "./browser.ts";
import type { View } from "./page.ts";

import type { Metric, Navigation } from "./network.ts";
export type Step = {
  visual?: View["visual"];
  interaction?: import("./interaction.ts").Interaction;
  uiReview?: ReturnType<typeof import("./signals.ts").reviewUI>;
  layoutChange?: ReturnType<typeof compareLayout>;
  frame?: string;
  form?: import("./forms.ts").FormResult;
  metrics?: Metric[];
  runtime?: import("./runtime.ts").RuntimeEvent[];
  elapsedMs?: number;
  node?: string;
  stability?: Stability;
  result?: Result;
  loop?: string;
  action: string;
  at: string;
  screen: string;
  alerts: string[];
  state: string;
  shot?: string;
  digest?: string;
  reused?: number;
  canvas?: string;
  motion?: boolean;
  screenshotWarning?: string;
  clipped: boolean;
  requests?: string[];
  feedback?: string[];
  styles?: string[];
  network?: string;
  events?: string[];
};
export type Issue = {
  title: string;
  category: string;
  severity: string;
  steps: number[];
  expected: string;
  actual: string;
  path?: string[];
  regions?: {
    step: number;
    x: number;
    y: number;
    width: number;
    height: number;
    caption: string;
    reference?: boolean;
  }[];
  keyframes?: { step: number; start: number; end: number }[];
  video?: string;
};
export type Run = Session & {
  navigation?: Navigation;
  actionStarted?: number;
  tail?: Metric[];
  simulationRules?: { step: number; label: string }[];
  runtimeTail?: import("./runtime.ts").RuntimeEvent[];
  plan?: Exploration;
  ending?: { code: string; reason: string };
  needsRescan?: boolean;
  guarded?: boolean;
  steps: Step[];
  notes: string[];
  last?: View;
  started: number;
  closed: boolean;
  issues?: Issue[];
  recording?: boolean;
  recordingWarning?: string;
  cursor?: Cursor;
};

export function parseIssue(input: string, max: number): Issue {
  const x = JSON.parse(input);
  if (
    !x ||
    !categories.includes(x.category) ||
    !["P1", "P2", "P3"].includes(x.severity) ||
    ![x.title, x.expected, x.actual].every(
      (v) => typeof v === "string" && v.trim() && v.length <= 500,
    ) ||
    (x.path !== undefined &&
      (!Array.isArray(x.path) ||
        !x.path.length ||
        x.path.length > 20 ||
        !x.path.every(
          (v: unknown) => typeof v === "string" && v.trim() && v.length <= 150,
        ))) ||
    !Array.isArray(x.steps) ||
    !x.steps.length ||
    !x.steps.every(
      (v: number, i: number) =>
        Number.isInteger(v) && v > 0 && v <= max && (!i || v > x.steps[i - 1]),
    )
  )
    throw Error(
      "需提供 title、expected、actual、severity (P1/P2/P3)、category (" +
        categories.join("/") +
        ") 及递增的有效步骤号 steps",
    );
  const { category, severity, title, expected, actual, steps, path } = x;
  if (
    x.regions !== undefined &&
    (!Array.isArray(x.regions) ||
      x.regions.length > 6 ||
      x.regions.some(
        (b: any) =>
          !b ||
          !steps.includes(b.step) ||
          ![b.x, b.y, b.width, b.height].every(Number.isSafeInteger) ||
          b.x < 0 ||
          b.y < 0 ||
          b.width < 1 ||
          b.height < 1 ||
          typeof b.caption !== "string" ||
          b.caption.length > 100 ||
          (b.reference !== undefined && typeof b.reference !== "boolean"),
      ))
  )
    throw Error("Invalid screenshot region");
  return {
    category,
    severity,
    title,
    expected,
    actual,
    steps,
    path,
    ...(x.regions ? { regions: x.regions } : {}),
  };
}
export function escapeHtml(s: string) {
  return s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}
export function actionName(action: string) {
  const [op, ...words] = action.trim().split(" ");
  const label = words.join(" ");
  switch (op) {
    case "click":
      return "点击「" + label + "」";
    case "open-form":
      return "打开新建仪表盘表单";
    case "fill":
      return "替换「" + label + "」的内容";
    case "clear":
      return "清空「" + label + "」";
    case "choose":
      return "选择「" + label + "」";
    case "expect":
      return "核对「" + label + "」";
    case "verify-created":
      return "核对新建后的侧栏选中项";
    case "preflight":
      return "核对新建仪表盘的名称和外链状态";
    case "submit-create":
      return "单次授权提交新建仪表盘";
    case "type":
      return "在「" + label + "」输入测试内容";
    case "hover":
      return "悬停「" + label + "」";
    case "resize":
      return "切换至 " + label;
    case "pan":
      return "在「" + words.slice(1).join(" ") + "」内滚动 " + words[0] + " px";
    case "scroll":
      return (
        (Number(label) < 0 ? "向上" : "向下") +
        "滚动 " +
        Math.abs(Number(label)) +
        " px"
      );
    case "escape":
      return "按 Esc 返回";
    default:
      return action;
  }
}
export function firstSignals(steps: Step[]) {
  const seen = new Set<string>();
  return steps.map((s) =>
    s.alerts.filter((a) => {
      if (seen.has(a)) return false;
      seen.add(a);
      return true;
    }),
  );
}
const e = escapeHtml;
const md = (s: string) =>
  e(s)
    .replace(/([\\\x60_*[\]()!|#])/g, "\\$1")
    .replace(/[\r\n]/g, " ");
const css = readFileSync(new URL("./report.css", import.meta.url), "utf8");
const gallery = readFileSync(
  new URL("./gallery.js", import.meta.url),
  "utf8",
).replace(/\r\n/g, "\n");
const scriptHash = createHash("sha256").update(gallery).digest("base64");
export function save(r: Run, review = false) {
  // Never truncate the last good snapshot if the process dies mid-write.
  const write = (file: string, data: string) => {
    const target = join(dir(r), file);
    const tmp = target + "." + randomUUID() + ".tmp";
    try {
      writeFileSync(tmp, data, { mode: 0o600, flag: "wx" });
      renameSync(tmp, target);
    } catch (e) {
      rmSync(tmp, { force: true });
      throw e;
    }
  };
  const issues = r.issues || [];
  const steps = r.steps;
  const fresh = firstSignals(steps);
  const alerts = fresh.flat();
  const evidence = (step: Step) => [
    ...(step.network ? ["模拟条件 · " + step.network] : []),
    ...(step.interaction?.summary
      ? ["交互观察 · " + step.interaction.summary]
      : []),
    ...(step.uiReview
      ? [
          "界面观察 · " +
            step.uiReview.condition +
            " · " +
            step.uiReview.summary,
        ]
      : []),
    ...(step.requests ?? []).map((x) => "请求 " + x),
    ...(step.feedback ?? []).map((x) => "页面反馈 · " + x),
    ...(step.styles ?? []).map((x) => "CSS · " + x),
  ];
  const details = (s: Step, i: number) => [
    ...(s.result
      ? [
          s.result.status +
            " · " +
            s.result.expected +
            " · " +
            s.result.observed,
        ]
      : []),
    ...(s.result?.recovery
      ? [s.result.recovery.matched ? "回溯到达预期状态" : "回溯偏离预期状态"]
      : []),
    ...(s.stability?.timeout ? ["等待超时 · " + s.stability.reason] : []),
    ...(s.loop ? [s.loop] : []),
    ...(s.reused ? ["画面与第 " + s.reused + " 步相同，复用该截图"] : []),
    ...new Set([...fresh[i], ...(s.events ?? []), ...evidence(s)]),
  ];
  const stats = [
    ["已确认问题", issues.length],
    ["不同状态", new Set(steps.map((s) => s.state)).size],
    ["观察记录", steps.length],
    ["截图", shotCount(steps)],
    ["录像", issues.filter((i) => i.video).length],
    ["原始信号", alerts.length],
  ];
  const groups = r.plan ? coverage(r.plan) : [];
  const graph = r.plan?.graph;
  const info = r.plan && graph && progress(r.plan);
  const paths =
    graph && info
      ? [
          "状态 " +
            info.states +
            " · 最大深度 " +
            info.maxDepth +
            " · 待探索入口 " +
            info.pending +
            " · 已操作或悬停待核验 " +
            info.unverified +
            " · 已跳过 " +
            info.skipped +
            " · 请求受限 " +
            info.intercepted,
          ...graph.nodes.map((n) => {
            const path = trail(graph, n.id)
              .filter((e) => e.op !== "scan")
              .map((e) => e.label);
            const todo = r
              .plan!.branches.filter((b) => b.node === n.id && pending(b))
              .map((b) => b.label);
            return (
              ["#" + n.first, "起点", ...path].join(" → ") +
              (todo.length ? "　待探索 · " + todo.join("、") : "")
            );
          }),
        ]
      : [];
  const description =
    "分母为已发现的控件和区域，含受限项。探索率计入悬停、点击或局部滚动。核验需记录观察结果。" +
    (r.plan?.truncated ? " 采样已截断。" : "");
  const title = (g: (typeof groups)[number]) =>
    g.name +
    "　" +
    g.count +
    "/" +
    g.total +
    " 已探索（" +
    g.percent +
    "%） · " +
    g.verified +
    " 已核验";
  const performance = networkReport(r, md, actionName);
  const layout = layoutSummary(steps);
  const summary = {
    layout,
    performance: performance.data,
    runtimeTail: r.runtimeTail,
    exploration: r.plan,
    progress: info,
    limits: r.limits,
    ending: r.ending,
    id: r.id,
    origin: r.origin,
    closed: r.closed,
    stats: Object.fromEntries(stats),
    alerts,
    issues,
    notes: r.notes,
    steps,
  };
  const prefix = review ? "review" : "report";
  if (!review) {
    write("session.json", JSON.stringify(r));
    write("summary.json", JSON.stringify(summary, null, 2));
    write(
      "actions.jsonl",
      steps.map((s) => JSON.stringify(s)).join("\n") + "\n",
    );
  }
  const status =
    r.ending?.code === "interrupted"
      ? "异常中断 · 阶段性报告"
      : r.closed
        ? "已结束"
        : r.needsRescan
          ? "已恢复 · 待复查"
          : "进行中";
  const time = (s: Step) =>
    new Date(s.at).toLocaleTimeString("zh-CN", { hour12: false });
  const limits =
    "只覆盖已探索的视口与页面。概览按信号去重，操作记录保留重复请求与异常。CSS 列出浏览器匹配的规则，接口与反馈按时间关联，均需复核。" +
    (steps.some((s) => s.clipped) ? " 部分页面采样被截断。" : "");
  const photo = (n: number) => {
    const s = steps[n - 1];
    if (s.reused || !s.shot || !/^step-\d+\.png$/.test(s.shot)) return "";
    return `<button class="shot" type="button" data-step="${n}" data-action="${e(actionName(s.action))}" aria-haspopup="dialog" aria-controls="gallery"><img loading="lazy" src="${s.shot}" alt="查看第 ${n} 步截图"><span>第 ${n} 步 · ${e(s.screen)}</span></button>`;
  };
  const route = (x: Issue) =>
    x.path ??
    x.steps
      .filter((n) => steps[n - 1].action !== "复查页面")
      .map((n) => actionName(steps[n - 1].action));
  const signalsFor = (x: Issue) =>
    x.steps
      .flatMap((n) => details(steps[n - 1], n - 1))
      .filter((a) => {
        const diagnostic =
          /^(HTTP|Console|JavaScript|资源加载失败|业务失败|网络失败|慢请求|疑似业务异常|请求 |疑似重复请求|参数疑似|疑似反馈|待核查|页面反馈|模拟条件)/.test(
            a,
          );
        if (["接口异常", "网络性能", "网络与性能"].includes(x.category))
          return diagnostic;
        if (["布局显示", "布局展示"].includes(x.category)) return !diagnostic;
        if (isLayoutSignal(a)) return false;
        return true;
      });
  const number = (i: number) => String(i + 1).padStart(2, "0");
  const group = categories
    .map((name) => ({
      name,
      items: issues
        .map((x, i) => ({ x, i }))
        .filter(({ x }) => x.category === name),
    }))
    .filter((g) => g.items.length);
  const log = (arr: string[]) => arr.map((a) => `<p>${e(a)}</p>`).join("");
  const card = (x: Issue, i: number) => {
    const signals = [...new Set(signalsFor(x))];
    const photos = x.steps.filter((n) => steps[n - 1].shot);
    const uniquePhotos = [
      ...new Set(photos.map((n) => steps[n - 1].reused ?? n)),
    ];
    const playback = photos.filter(
      (n, i) =>
        !i ||
        steps[n - 1].shot !== steps[photos[i - 1] - 1].shot ||
        x.regions?.some((b) => b.step === n),
    );
    const regions = x.steps
      .flatMap((n) => regionsAt(x, steps, n))
      .map((b) => {
        const step = steps[b.step - 1];
        const { w, h, color } = b;
        if (!step.shot || !/^step-\d+\.png$/.test(step.shot)) return "";
        const left = Math.max(0, b.x - 18),
          top = Math.max(0, b.y - 24);
        const width = Math.min(w - left, b.width + 36),
          height = Math.min(h - top, b.height + 48);

        return `<figure style="margin:0"><figcaption style="font-weight:600;color:${color};margin-bottom:8px">${e(b.caption)} · 第 ${b.step} 步</figcaption><svg style="display:block;width:100%" viewBox="${left} ${top} ${width} ${height}" role="img" aria-label="${e(b.caption)}"><image href="${step.shot}" width="${w}" height="${h}"/><rect x="${b.x}" y="${b.y}" width="${b.width}" height="${b.height}" rx="5" stroke="${color}" stroke-width="2" fill="none"/></svg></figure>`;
      })
      .join("");
    const video =
      x.video && /^issue-\d+\.webm$/.test(x.video) ? x.video : undefined;
    const missing = x.steps.filter((n) => !steps[n - 1].shot);
    const replay =
      playback.length > 1
        ? `<details class="replay"><summary>截图回放 · ${playback.length} 帧</summary><button type="button">播放</button><span aria-live="polite"></span>${playback
            .map((n, i) => {
              const step = steps[n - 1];
              const [w, h] = (step.canvas ?? step.screen)
                .split("×")
                .map(Number);
              if (!step.shot || !/^step-\d+\.png$/.test(step.shot) || !w || !h)
                return "";
              const boxes = regionsAt(x, steps, n)
                .map(
                  (b) =>
                    `<rect x="${b.x}" y="${b.y}" width="${b.width}" height="${b.height}" rx="5" stroke="${b.color}" stroke-width="3" fill="none"/>`,
                )
                .join("");
              return `<div ${i ? "hidden" : ""} data-label="第 ${n} 步 · ${e(actionName(step.action))}"><svg viewBox="0 0 ${w} ${h}"><image href="${step.shot}" width="${w}" height="${h}"/>${boxes}</svg></div>`;
            })
            .join("")}</details>`
        : "";
    return `<article id="issue-${i + 1}">
  <div class="top"><small>问题 ${number(i)}</small><span class="tag ${e(x.severity)}">${e(x.severity)}</span><small>${e(steps[x.steps.at(-1)! - 1].screen)}</small></div>
  <h3>${e(x.title)}</h3>
  ${regions ? `<div class="regions">${regions}</div>` : ""}
  <div class="comparison"><div><b>实际表现</b>${e(x.actual)}</div><div><b>预期表现</b>${e(x.expected)}</div></div>
  <h4>复现路径</h4><ol>${
    route(x)
      .map((n) => `<li>${e(n)}</li>`)
      .join("") || "<li>查看当前页面</li>"
  }</ol>
  ${signals.length ? `<aside><strong>关联信号</strong>${log(signals)}</aside>` : ""}
  ${video ? `<details class="video"><summary>播放复现录像</summary><video preload="none" controls controlslist="nodownload" playsinline src="${video}"></video></details>` : ""}
  ${!video && r.closed ? `<small>${r.recordingWarning ? "录像编码器不可用" : !r.recording ? "本次未开启录像" : x.steps.some((n) => steps[n - 1].motion) ? "录像未生成，详见验收记录" : "所选步骤没有可用的操作录像"}</small>` : ""}
  ${missing.length ? `<p>缺少截图 · ${missing.map((n) => "#" + n + " " + e(steps[n - 1].screenshotWarning ?? "未采样")).join("，")}</p>` : ""}
  ${replay}
  ${photos.length ? `<div class="photos">${uniquePhotos.map(photo).join("")}</div>` : ""}
  <details class="trace"><summary>查看对应的原始步骤</summary>${x.steps.map((n) => `<p><a href="#step-${n}">#${n}　${e(actionName(steps[n - 1].action))} ↗</a></p>`).join("")}</details>
  </article>`;
  };
  const requestLinks = new Map<number, string[]>();
  for (const m of performance.data?.requests ?? []) {
    if (!m.step) continue;
    if (!requestLinks.has(m.step)) requestLinks.set(m.step, []);
    requestLinks
      .get(m.step)!
      .push(`<a href="#request-${m.id}">请求 #${m.id} ↗</a>`);
  }
  const trace = `${steps.some((s) => s.shot) ? `<section><h2>页面截图</h2><div class="photos">${steps.map((_, i) => photo(i + 1)).join("")}</div></section>` : ""}
${r.plan ? `<section><h2>深度探索 · 入口覆盖</h2><p>${description}</p>${paths.length ? `<details><summary>探索路径与待测分支</summary>${log(paths)}</details>` : ""}${groups.map((g) => `<details><summary>${e(title(g))}</summary>${log(g.lines)}</details>`).join("")}</section>` : ""}
<section id="evidence"><h2>验收记录</h2><div class="notes">${log(r.notes)}<small>${limits}</small></div>
<details><summary>原始信号 · ${alerts.length} 条</summary>${fresh.map((arr, i) => (arr.length ? `<aside>第 ${i + 1} 步 · ${e(actionName(steps[i].action))}${log(arr)}</aside>` : "")).join("")}</details>
<details><summary>完整操作记录 · ${steps.length} 步</summary>${steps.map((s, i) => `<div class="entry" id="step-${i + 1}"><small>#${i + 1}　${time(s)}　${e(s.screen)}</small><p>${e(actionName(s.action))}</p>${requestLinks.has(i + 1) ? `<div class="jump">${requestLinks.get(i + 1)!.join("")}</div>` : ""}${details(s, i).length ? `<aside>${log(details(s, i))}</aside>` : ""}${s.reused ? `<small>画面相同，复用第 ${s.reused} 步截图</small>` : photo(i + 1)}</div>`).join("")}</details></section>
`;
  const perf = performance.data;
  const highlights = [
    ["已确认问题", issues.length],
    ["观察步骤", steps.length],
    ["截图", shotCount(steps)],
    ["接口请求", perf?.total ?? "—"],
    ["失败请求", perf ? perf.http + perf.network + perf.business : "—"],
    ["慢请求", perf?.slow ?? "—"],
  ];
  const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self' file:; media-src 'self' file:; style-src 'unsafe-inline'; script-src 'sha256-${scriptHash}'">
<title>UI Explorer · ${e(r.origin)}</title><style>${css}</style></head><body id="start">
<header tabindex="-1"><div class="top"><strong><svg width="22" height="22" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="10"/><path d="M16.5 7.5 13.8 14 7.5 16.5 10 10z" fill="currentColor"/></svg> UI EXPLORER</strong><span>${status}</span></div>
<h1>页面验收报告</h1><p>${e(r.origin)}　·　${new Date(r.started).toLocaleString("zh-CN")}　·　${e(r.id.slice(0, 8))}</p>
<div class="stats">${highlights.map(([k, v]) => `<div><b>${v}</b>${k}</div>`).join("")}</div></header>
${reportTabs({ run: r, actionName, performance, escape: e, card, trace })}
<button type="button" class="back-top" title="返回顶部" aria-label="返回顶部" hidden>↑<span>返回顶部</span></button>
<dialog id="gallery" aria-label="验收截图">
  <div class="bar"><strong>截图预览</strong><span class="count"></span><span class="hint">左右滑动或按 ← → 切换　Esc 关闭</span><button type="button" class="dismiss" aria-label="关闭预览" autofocus>×</button></div>
  <div class="slides" tabindex="0" aria-label="按步骤顺序浏览截图"></div>
  <div class="bar"><button type="button" class="prev" aria-label="上一张">←</button><output aria-live="polite"></output><button type="button" class="next" aria-label="下一张">→</button></div>
</dialog>
<script>${gallery}</script></body></html>`;
  write(prefix + ".html", html);
  write(
    prefix + ".md",
    [
      `# UI Explorer · ${md(r.origin)} · ${status}`,
      stats.map((a) => a.join(" ")).join(" / "),
      limits,
      ...(r.plan
        ? [
            "## 深度探索 · 入口覆盖",
            description,
            ...paths.map((line) => "- " + md(line)),
            ...groups.flatMap((g) => [
              "### " + md(title(g)),
              ...g.lines.map((line) => "- " + md(line)),
            ]),
          ]
        : []),
      ...group.flatMap(({ name, items }) => [
        "## " + name,
        ...items.map(({ x, i }) =>
          [
            `### ${number(i)} · ${x.severity}　${md(x.title)}`,
            "**实际表现**　" + md(x.actual),
            "**预期表现**　" + md(x.expected),
            "**复现路径**　" + route(x).map(md).join(" → "),
            ...[...new Set(signalsFor(x))].map(md),
            x.steps
              .map((n) =>
                steps[n - 1].shot
                  ? `[第 ${n} 步](${steps[n - 1].shot})`
                  : `第 ${n} 步`,
              )
              .join(" · "),
            x.video ? `[播放复现录像](${x.video})` : "",
          ]
            .filter(Boolean)
            .join("\n\n"),
        ),
      ]),
      "## 布局与视觉复核",
      "按视口汇总待核信号，不计入已确认问题。",
      ...layout.screens.map((x) => md(x.screen) + " · " + x.candidates + " 条"),
      ...steps.flatMap((s, i) =>
        s.layoutChange
          ? [
              "第 " +
                (i + 1) +
                " 步 · " +
                md(s.layoutChange.from) +
                " → " +
                md(s.layoutChange.to) +
                " · 新增 " +
                s.layoutChange.added.length +
                " 条，未再观察到 " +
                s.layoutChange.absent.length +
                " 条",
              ...s.layoutChange.added.map((x) => "- " + md(x)),
            ]
          : [],
      ),
      ...performance.markdown,
      "## 验收记录",
      ...r.notes.map((n) => "- " + md(n)),
      "## 完整操作记录",
      ...steps.map(
        (s, i) =>
          `${i + 1}. ${md(actionName(s.action))} · ${md(s.screen)} ${details(s, i).map(md).join(" / ")}` +
          (s.shot ? `\n\n   ![截图](${s.shot})` : ""),
      ),
    ].join("\n\n"),
  );
}
