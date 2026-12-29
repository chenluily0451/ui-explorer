import { isLayoutSignal, layoutSummary } from "./layout.ts";
import { networkView, runtimeEvents } from "./network-view.ts";
import type { Issue, Run } from "./report.ts";
import type { networkReport } from "./performance.ts";

const tabs = {
  overview: "测试概览",
  layout: "布局展示",
  interaction: "功能与交互",
  network: "网络与性能",
  exploration: "探索轨迹",
} as const;
type Tab = keyof typeof tabs;
const ids = Object.keys(tabs) as Tab[];
const categoryTab = new Map<string, Tab>([
  ["功能逻辑", "interaction"],
  ["布局显示", "layout"],
  ["布局展示", "layout"],
  ["交互体验", "interaction"],
  ["接口异常", "network"],
  ["网络性能", "network"],
  ["功能与交互", "interaction"],
  ["网络与性能", "network"],
  ["运行时异常", "network"],
  ["其他", "exploration"],
]);
export const categories = [...categoryTab.keys()];
function signalTab(s: string): Tab | "runtime" {
  s = s.replace(/^(?:#\d+|后台) · /, "");
  if (/^(Console|JavaScript|资源加载失败) · /.test(s)) return "runtime";
  if (isLayoutSignal(s)) return "layout";
  if (/^(交互待核|界面待核|疑似反馈|待核查 · 字段|待核查 · 接口失败)/.test(s))
    return "interaction";
  if (
    /^(HTTP|网络失败|疑似重复请求|业务失败|疑似业务|慢请求|参数疑似|深度模式已拦截)/.test(
      s,
    )
  )
    return "network";
  return "exploration";
}
type ReportParts = {
  run: Run;
  actionName: (s: string) => string;
  performance: ReturnType<typeof networkReport>;
  escape: (s: string) => string;
  card: (x: Issue, i: number) => string;
  trace: string;
};

export function reportTabs({
  run,
  actionName,
  performance,
  escape: e,
  card,
  trace,
}: ReportParts) {
  const { steps, issues = [] } = run;
  const data = performance.data;
  const indexed = issues
    .map((issue, i) => ({
      issue,
      i,
      id: categoryTab.get(issue.category) ?? "exploration",
    }))
    .sort((a, b) => a.issue.severity.localeCompare(b.issue.severity));
  const items = (id: Tab) => indexed.filter((x) => x.id === id);
  const signals = new Map<string, Set<number>>();
  function addSignal(s: string, n: number) {
    if (!signals.has(s)) signals.set(s, new Set());
    if (n) signals.get(s)!.add(n);
  }
  steps.forEach((s, i) => {
    for (const a of s.alerts) addSignal(a, i + 1);
    if (s.stability?.timeout)
      addSignal("等待超时 · " + (s.stability.reason ?? "未能确认稳定"), i + 1);
  });
  const events = runtimeEvents(run);
  const candidates = (id: Tab) =>
    [...signals].filter(
      ([s]) =>
        signalTab(s) === id ||
        (id === "interaction" && s.startsWith("等待超时")),
    );
  const signalList = (id: Tab) => {
    const rows = candidates(id);
    if (!rows.length) return "";
    return `<details class="signals"><summary>待核查信号 · ${rows.length} 类</summary>
      <p><small>相同信号按文本合并，可按步骤复核。信号不计入已确认问题。</small></p>
      ${rows.map(([signal, numbers]) => `<div class="signal"><span>${e(signal)}</span><div>${[...numbers].map((n) => `<a href="#step-${n}">#${n}</a>`).join(" ") || "结束时"}</div></div>`).join("")}</details>`;
  };
  const menu = ids
    .map((id) => {
      const count = items(id).length;
      return `<a role="tab" id="tab-${id}" aria-controls="panel-${id}" aria-selected="${id === "overview"}" href="#panel-${id}">${tabs[id]}${count ? `<span aria-label="${count} 个已确认问题">${count}</span>` : ""}</a>`;
    })
    .join("");
  const issueSummary = () => {
    const byPriority = ["P1", "P2", "P3"].map((level, i) => ({
      level,
      color: ["#cf5143", "#e6a13d", "#4684c8"][i],
      count: issues.filter((x) => x.severity === level).length,
    }));
    let edge = 0;
    const arcs = byPriority.map(({ color, count }) => {
      const start = edge;
      edge += (count * 100) / (issues.length || 1);
      return color + " " + start + "% " + edge + "%";
    });
    return `<div class="notes"><h3>问题优先级</h3><div class="severity">
      <div class="ring" style="background:${issues.length ? "conic-gradient(" + arcs.join(",") + ")" : "#ebeff5"}"><div><b>${issues.length}</b> 已确认</div></div>
      <div>${byPriority.map(({ level, count, color }, i) => `<div><i style="background:${color}"></i>${level}　${["高优先级", "中优先级", "低优先级"][i]}<b>${count}</b></div>`).join("")}</div>
    </div></div>`;
  };
  const distribution = () => {
    const bins = Object.entries(data?.distribution ?? {});
    const total = bins.reduce((n, [, count]) => n + count, 0);
    return `<div class="notes"><div class="top"><h3>接口耗时分布</h3><a href="${data?.ranking.length ? "#ranking" : "#panel-network"}">查看排名 →</a></div>
      ${total ? bins.map(([label, n], i) => `<div class="bin"><span>${e(label)}</span><div class="track"><i style="width:${(100 * n) / total}%;background:${["#148a82", "#52a6a0", "#d4a447", "#dd8240", "#c95245"][i]}"></i></div><b>${n}</b></div>`).join("") : `<p class="muted">${data ? "没有可统计耗时的成功样本。" : "本次未采集网络耗时。"}</p>`}</div>`;
  };
  const summary = () => {
    const failure = data ? data.http + data.network + data.business : 0;
    const list = indexed
      .map(
        ({ issue, i, id }) =>
          `<a class="finding" href="#issue-${i + 1}" data-level="${issue.severity}"><span class="tag ${issue.severity}">${issue.severity}</span><strong>${e(issue.title)}</strong><small>${id === "exploration" ? "其他" : tabs[id]}　↗</small></a>`,
      )
      .join("");
    const results = issues.length
      ? `已确认 ${issues.length} 个问题，最高优先级为 ${indexed[0].issue.severity}。`
      : "暂无已确认问题，未核验的功能仍需复查。";
    const load = data
      ? data.total
        ? `采集 ${data.total} 次请求，失败 ${failure} 次，慢请求 ${data.slow} 次，保护拦截 ${data.blocked} 次。`
        : "观察期间没有采集到接口请求。"
      : "本次无网络采样。";
    return `<h2>测试概览</h2><p class="conclusion">${results}${load}</p>
    <div class="summary-grid">${issueSummary()}${distribution()}</div>
    <div class="notes"><div class="top"><h3>优先关注</h3>${issues.length ? `<select id="priority" aria-label="筛选优先级"><option value="">全部优先级</option><option>P1</option><option>P2</option><option>P3</option></select>` : ""}</div>
    ${list}<p id="no-findings" class="muted" ${issues.length ? "hidden" : ""}>没有匹配的已确认问题。</p>
    </div>
    <div class="shortcuts"><a href="${failure ? "#exceptions" : "#panel-network"}">请求异常　${data ? failure : "—"} <span>→</span></a><a href="#panel-runtime">运行时信号　${run.native && !events.length ? "—" : events.length} <span>→</span></a><a href="#panel-exploration">探索记录　${steps.length} 步 <span>→</span></a></div>
    ${run.notes.length ? `<details><summary>测试备注与限制 · ${run.notes.length}</summary>${run.notes.map((s) => "<p>" + e(s) + "</p>").join("")}</details>` : ""}`;
  };
  function layoutPanel() {
    if (!steps.some((s) => s.visual || s.layoutChange)) return "";
    const { screens } = layoutSummary(steps);
    const changes = steps.flatMap((s, i) => {
      const delta = s.layoutChange;
      if (!delta) return [];
      return [
        `<details class="layout-delta"><summary>${e(delta.from)} → ${e(delta.to)}　新增 ${delta.added.length} 条，未再观察到 ${delta.absent.length} 条</summary>
      <p><a href="#step-${i}">#${i} 调整前</a>　<a href="#step-${i + 1}">#${i + 1} 调整后</a></p>
      ${delta.added.map((x) => "<p>新增 · " + e(x) + "</p>").join("")}
      ${delta.absent.map((x) => "<p>未再观察到 · " + e(x) + "</p>").join("")}</details>`,
      ];
    });
    return `<div class="notes layout-audit"><h3>视口与布局信号</h3>
      <div class="layout-sizes">${screens.map((x) => `<span>${e(x.screen)}<b>${x.candidates} 条待核</b></span>`).join("")}</div>
      <p class="muted">按可见区域汇总去重，方括号内为元素在文档中的位置。信号需对照截图复核，不计入已确认问题。${changes.length ? "视口变化可能让元素移出屏幕，信号消失不代表已修复。" : "尚无同一页面调整视口前后的对照。"}${steps.some((s) => s.visual?.truncated) ? "部分步骤达到视觉采样上限。" : ""}</p>
      ${changes.join("")}</div>`;
  }
  function interactionPanel() {
    const rows = steps.flatMap((s, i) =>
      s.interaction
        ? [
            `<div class="signal"><span><strong>${e(s.action)}</strong><br>${e(s.interaction.summary)}${s.interaction.warnings.map((w) => "<br>待核 · " + e(w)).join("")}</span><div><a href="#step-${i + 1}">#${i + 1}</a></div></div>`,
          ]
        : [],
    );
    return rows.length
      ? `<details class="signals"><summary>悬停路径、浮层与控件状态 · ${rows.length} 步</summary>
      <p class="muted">帧采样记录元素的状态、尺寸与位置。末次截图可能看不到短暂变化，动画与正常的内容切换也可能触发提示。请复现后确认。</p>${rows.join("")}</details>`
      : "";
  }
  function statePanel() {
    const rows = steps.flatMap((s, i) =>
      s.uiReview
        ? [
            `<div class="signal"><span><strong>${e(s.uiReview.condition)}</strong><br>${e(s.uiReview.summary)}</span><div><a href="#step-${i + 1}">#${i + 1}</a></div></div>`,
          ]
        : [],
    );
    return rows.length
      ? `<details class="signals" open><summary>请求与界面状态 · ${rows.length} 步</summary>
      <p class="muted">按操作关联当前视口的采样结果。多个区域可能同时更新，需结合步骤截图复核。未采到等待画面时，无法判断加载提示是否出现。</p>
      ${rows.join("")}</details>`
      : "";
  }
  function panel(id: Tab) {
    if (id === "overview") return summary();
    const entries = items(id);
    const render = (list: typeof entries) =>
      list.map(({ issue, i }) => card(issue, i)).join("");
    if (id === "network")
      return networkView({
        run,
        data,
        events,
        actionName,
        escape: e,
        distribution: distribution(),
        runtimeCards: render(
          entries.filter((x) => x.issue.category === "运行时异常"),
        ),
        issueCards: render(
          entries.filter((x) => x.issue.category !== "运行时异常"),
        ),
        signals: signalList(id),
      });
    const cards = render(entries);
    if (id === "exploration")
      return (cards ? "<h2>其他问题</h2>" + cards : "") + trace;
    const guidance = {
      interaction:
        "按步骤复查操作响应与页面反馈。功能结论需有明确的业务预期和验证证据。仅展开筛选器、收到响应或看到数据变化，都不足以判断筛选生效。",
      layout:
        "对照截图与 CSS，复查遮挡、裁切、对齐、间距、尺寸、留白及字体配色差异。",
    };
    return `<h2>${tabs[id]}</h2><p class="conclusion">${guidance[id]}</p>${id === "layout" ? layoutPanel() : interactionPanel() + statePanel()}${cards || (candidates(id).length ? "" : '<div class="notes muted">本次没有记录到此类问题或信号。</div>')}${signalList(id)}`;
  }
  return `<nav role="tablist" aria-label="报告分类">${menu}</nav><main>${ids.map((id) => `<section role="tabpanel" id="panel-${id}" aria-labelledby="tab-${id}" tabindex="0">${panel(id)}</section>`).join("")}</main>`;
}
