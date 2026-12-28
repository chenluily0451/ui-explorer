import { endpointKey, type summarizeNetwork } from "./performance.ts";
import type { Metric } from "./network.ts";
import type { Run } from "./report.ts";
import type { RuntimeEvent } from "./runtime.ts";
import { slow } from "./signals.ts";

export function runtimeEvents(run: Run) {
  // Prefer structured events. Older sessions stored a deduplicated alert per step.
  function legacy(lines: string[], step: number): RuntimeEvent[] {
    return lines.flatMap((line) => {
      const match = line.match(
        /^(?:(#\d+|后台) · )?(Console|JavaScript|资源加载失败) · (.+)$/,
      );
      if (!match) return [];
      const [, source, kind, text] = match;
      const summary =
        text === "Error"
          ? (kind === "Console" ? "控制台报错" : "未捕获异常") +
            "（旧记录未保存详情）"
          : text;
      return [
        {
          kind: kind as RuntimeEvent["kind"],
          step: source ? Number(source.slice(1)) || 0 : step,
          summary,
        },
      ];
    });
  }
  return [
    ...run.steps.flatMap((s, i) => s.runtime ?? legacy(s.alerts, i + 1)),
    ...(run.runtimeTail ?? legacy(run.notes, 0)),
  ];
}

type Data = NonNullable<ReturnType<typeof summarizeNetwork>>;
type Options = {
  run: Run;
  data?: Data;
  events: RuntimeEvent[];
  escape: (s: string) => string;
  actionName: (s: string) => string;
  distribution: string;
  runtimeCards: string;
  issueCards: string;
  signals: string;
};
const ms = (v?: number) => (v === undefined ? "—" : v + " ms");
const note = (text: string) => `<div class="notes muted">${text}</div>`;
const outcome = {
  completed: "已完成",
  http: "HTTP 错误",
  network: "网络失败",
  business: "业务失败",
  pending: "未完成",
  blocked: "保护拦截",
};
const failed = (m: Metric) =>
  ["http", "network", "business"].includes(m.outcome);
function bucket<T>(rows: T[], key: (row: T) => string) {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const k = key(row);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k)!.push(row);
  }
  return groups;
}
export function networkView({
  run,
  data,
  events,
  escape: e,
  actionName,
  distribution,
  runtimeCards,
  issueCards,
  signals,
}: Options) {
  const missing = note(
    run.native ? "原生模式无法采集接口和性能数据。" : "本次未采集接口耗时。",
  );
  const step = (n: number) =>
    n
      ? `<a href="#step-${n}">#${n} ${e(actionName(run.steps[n - 1]?.action ?? ""))}</a>`
      : "后台";
  const requests = data?.requests ?? [];
  const problems = requests.filter(
    (m) =>
      !m.simulated && (m.outcome !== "completed" || m.check === "suspect code"),
  );
  const duplicates = requests.filter((m) => m.repeatOf);
  const request = (id: number) => `<a href="#request-${id}">请求 #${id}</a>`;
  function runtime() {
    const groups = bucket(events, (v) =>
      JSON.stringify([v.kind, v.summary, v.location]),
    );
    if (!groups.size)
      return (
        runtimeCards ||
        note(
          run.native
            ? "原生模式未采集运行时日志。"
            : run.monitoring
              ? "观察期间未捕获控制台错误、未捕获异常或资源加载失败。"
              : "本次未采集运行时日志。",
        )
      );
    const signals = [...groups.values()]
      .map((rows) => {
        const { kind, summary, location } = rows[0];
        const links = [...new Set(rows.map((v) => v.step))]
          .map((n) => {
            const direct = new Set(
              rows
                .filter((v) => v.step === n)
                .map((v) => v.requestId)
                .filter(Boolean),
            );
            const matched = problems.filter((m) => direct.has(m.id));
            const related = matched.length
              ? matched
              : problems.filter((m) => n && m.step === n && failed(m));
            return `<p>${step(n)}${related.length ? `<br><small>${matched.length ? "同地址请求" : "同一步骤的失败请求，关联性待核查"}　${related.map((m) => request(m.id) + " · " + e(m.status)).join("，")}</small>` : ""}</p>`;
          })
          .join("");
        return `<div class="signal"><div><small>${e(kind)} · ${rows.length} 条</small><br><strong>${e(summary)}</strong>${location ? `<br><code>${e(location)}</code>` : ""}</div><div>${links}</div></div>`;
      })
      .join("");
    return (
      runtimeCards +
      `<div class="notes"><h3>待核查信号 · ${events.length} 条</h3><small>按类型、摘要和来源合并。信号不计入已确认问题。</small>${signals}</div>`
    );
  }
  const path = (m: Pick<Metric, "method" | "path" | "network">) =>
    `<span class="method">${e(m.method)}</span> <span class="path">${e(m.path)}${m.network ? " · " + e(m.network) : ""}</span>`;
  const detail = (m: Metric) =>
    [
      step(m.step),
      request(m.id),
      e(m.status),
      ms(m.durationMs),
      m.ttfbMs === undefined ? "" : "首字节 " + ms(m.ttfbMs),
      m.forwarded ? "白名单转发" : "",
      m.blockReason ? e(m.blockReason) : "",
      m.simulationMiss ? "模拟未命中 · " + e(m.simulationMiss) : "",
      outcome[m.outcome],
      m.check === "suspect code"
        ? "疑似业务异常"
        : m.outcome === "business"
          ? e(m.check ?? "")
          : "",
      slow(m) ? "慢请求" : "",
      m.repeatOf ? "疑似重复于" + request(m.repeatOf) : "",
    ]
      .filter(Boolean)
      .join("　");
  function list(rows: Metric[], title: string) {
    return `<div class="notes"><h3>${title} · ${rows.length}</h3>${rows.map((m) => `<div class="measure">${path(m)}<br>${detail(m)}</div>`).join("")}</div>`;
  }
  function simulationChecks(d: Data) {
    if (!d.simulationChecks.length) return "";
    const rows = d.simulationChecks
      .map((c) => {
        const reasons = c.reasons
          .map(
            (r) =>
              `<div class="muted">未命中 ${r.count} 次 · ${e(r.reason)}　${step(r.step)} · ${request(r.firstRequest)}</div>`,
          )
          .join("");
        return `<div class="measure"><strong>规则 #${c.step} · ${e(c.label)}</strong>　命中 ${c.hits} 次${c.noMatch ? '<div class="muted">未命中 · ' + e(c.noMatch) + "</div>" : ""}${reasons}</div>`;
      })
      .join("");
    return `<div class="notes"><h3>接口模拟诊断</h3>${rows}</div>`;
  }
  function overview(d: Data) {
    const n = d.navigation;
    const metrics: [string, number, string][] = [
      ["接口请求", d.total, "ranking"],
      ["失败请求", d.http + d.network + d.business, "exceptions"],
      ["慢请求", d.slow, d.slow ? "slow" : "ranking"],
      ["疑似重复", d.duplicates, "repeats"],
    ];
    const stats = metrics
      .map(
        ([name, count, target], i) =>
          `<a href="#${target}">${name} <span>↗</span><b class="${i && count ? "warn" : ""}">${count}</b></a>`,
      )
      .join("");
    const breakdown = [
      ["HTTP 错误", d.http],
      ["网络失败", d.network],
      ["业务失败", d.business],
      ["疑似异常", d.suspect],
      ["保护拦截", d.blocked],
      ...(d.forwarded ? [["白名单转发", d.forwarded]] : []),
      ...(d.simulated ? [["接口模拟", d.simulated]] : []),
      ["未完成", d.pending],
    ]
      .map(([label, count]) => `<span>${label} <b>${count}</b></span>`)
      .join("");
    const load = n
      ? [
          ["DOM 就绪", n.domMs],
          ["首次内容绘制", n.fcpMs],
          ["页面加载完成", n.loadMs],
        ]
          .map(
            ([name, value]) =>
              `<div class="milestone">${name}<b>${ms(value as number)}</b></div>`,
          )
          .join("")
      : '<p class="muted">未覆盖首屏加载。</p>';
    const actions = d.actions.length
      ? `<details id="durations"><summary>操作耗时 · ${d.actions.length} 步</summary><p><small>响应后等待包含交互、采样和稳定等待，不能直接视为渲染耗时。</small></p>${d.actions.map((a) => `<div class="measure">${step(a.step)}　${a.simulated ? "含接口模拟　" : ""}${a.settled ? "观察到稳定" : "等待超时或未完成"} ${ms(a.elapsedMs)}　末次请求结束 ${ms(a.lastEndMs)}　响应后等待 ${ms(a.afterResponseMs)}</div>`).join("")}</details>`
      : "";
    return `<div class="net-stats">${stats}</div>
    <div class="summary-grid"><div class="notes"><h3>首屏加载</h3>${load}</div>${distribution}</div>
    <div class="notes scope"><strong>${d.scope} · Fetch/XHR</strong><div class="breakdown">${breakdown}</div><small>未判定业务结果 ${d.unchecked} 次。${d.forwarded ? "白名单放行的只读 POST 耗时含转发开销。" : ""}${d.blocked ? "保护拦截的请求无有效耗时。模拟请求无需放行真实 POST。" : ""}<a href="#exceptions">查看异常请求 →</a></small></div>
    ${simulationChecks(d)}
    ${
      d.simulated
        ? '<p class="muted">以下接口由测试工具模拟，未访问后端，不计入真实失败和接口耗时排名。请结合截图复核页面反馈。</p>' +
          list(
            requests.filter((m) => m.simulated),
            "接口模拟命中记录",
          )
        : ""
    }
    ${d.slowest.length ? `<div id="slow">${list(d.slowest, "慢请求 Top 10")}</div>` : ""}${actions}`;
  }
  function ranking(d: Data) {
    if (!d.ranking.length)
      return note(
        d.simulated
          ? "仅命中接口模拟，没有可排名的真实请求。"
          : "观察期间没有采集到接口请求。",
      );
    const grouped = bucket<Metric>(requests, endpointKey);
    const rows = d.ranking
      .map((r, i) => {
        const statuses: [string, string, number][] = [
          ["failed", "失败", r.failures],
          ["slow", "慢请求", r.slow],
          ["repeat", "重复", r.repeats],
          ["suspect", "疑似", r.suspect],
          ["blocked", "拦截", r.blocked],
          ["pending", "未完成", r.pending],
        ];
        const active = statuses.filter(([, , n]) => n);
        const flags = active.map(([flag]) => flag).join(" ");
        const status =
          active
            .map(([, label, n]) => `<span class="warn">${label} ${n}</span>`)
            .join(" ") || "已完成";
        return `<tbody data-flags="${flags}" data-order="${i}" data-average="${r.averageMs ?? ""}" data-min="${r.minMs ?? ""}" data-max="${r.maxMs ?? ""}" data-count="${r.count}" data-failures="${r.failures}">
      <tr><td>${r.rank ?? "—"}</td><td><button class="endpoint" title="${e(r.path)}" aria-controls="calls-${i}" aria-expanded="false">${path(r)}</button></td>
      <td data-label="请求">${r.count}</td><td data-label="最快">${r.minMs ?? "—"}</td><td data-label="平均">${r.averageMs ?? "—"}</td><td data-label="最慢">${r.maxMs ?? "—"}</td><td>${status}</td></tr>
      <tr id="calls-${i}" hidden><td colspan="7"><div class="calls">${path(r)}<br>计时样本 ${r.samples} / ${r.count}　慢请求阈值 ${ms(r.slowMs)}　最慢步骤 ${r.slowestStep === undefined ? "—" : step(r.slowestStep)}
      ${grouped
        .get(endpointKey(r))!
        .map((m) => `<p>${detail(m)}</p>`)
        .join("")}</div></td></tr></tbody>`;
      })
      .join("");
    return `<div class="notes"><div class="top"><h3>接口速度排名</h3><small aria-live="polite" id="endpoint-count">${d.ranking.length} 个接口</small></div>
    <div class="tools"><input type="search" id="endpoint-search" aria-label="搜索接口" placeholder="搜索方法、路径或网络条件">
    <select aria-label="筛选接口" id="endpoint-filter"><option value="">全部接口</option><option value="failed">失败</option><option value="slow">慢请求</option><option value="repeat">疑似重复</option><option value="blocked">保护拦截</option><option value="suspect">疑似异常</option><option value="pending">未完成</option></select>
    <select aria-label="接口排序" id="endpoint-sort"><option value="average">平均耗时降序</option><option value="min">最快耗时升序</option><option value="max">最慢耗时降序</option><option value="count">请求次数降序</option><option value="failures">失败次数降序</option></select></div>
    <small>按平均耗时排名，切换排序保留名次。点击接口查看每次请求和触发步骤。</small>
    <div class="rank"><table><thead><tr><th>排名</th><th>接口</th><th>次数</th><th>最快 ms</th><th>平均 ms</th><th>最慢 ms</th><th>状态</th></tr></thead>${rows}</table></div>
    <small>按方法、路径和网络条件分组。耗时仅统计有计时的 2xx 请求，排除已识别的业务失败和疑似异常。未判定业务结果 ${d.unchecked} 次。</small></div>`;
  }
  function waterfall() {
    if (!requests.length) return note("观察期间没有采集到接口请求。");
    return `<div class="notes"><h3>请求瀑布图</h3><small>横条按每一步的请求时间范围单独缩放，起点为该步骤开始时间。</small>${[
      ...bucket(requests, (m) => String(m.step)).values(),
    ]
      .map((rows) => {
        const end = Math.max(
          1,
          ...rows.map((m) => m.offsetMs + (m.durationMs ?? 0)),
        );
        return `<h4>${step(rows[0].step)}</h4>${rows.map((m) => `<div class="measure" id="request-${m.id}">${path(m)}<br>+${ms(m.offsetMs)}　${detail(m)}<div class="track"><i style="margin-left:${(100 * m.offsetMs) / end}%;width:${(100 * (m.durationMs ?? 0)) / end}%;background:${failed(m) ? "#c84a39" : slow(m) ? "#b7781b" : "#147e78"}"></i></div></div>`).join("")}`;
      })
      .join("")}</div>`;
  }
  const panes: [string, string, number | undefined, string][] = [
    ["net-overview", "性能概览", undefined, data ? overview(data) : missing],
    [
      "ranking",
      "接口排名",
      data?.ranking.length,
      data ? ranking(data) : missing,
    ],
    [
      "exceptions",
      "异常请求",
      data ? problems.length : undefined,
      issueCards +
        (problems.length
          ? list(problems, "异常、拦截和未完成请求")
          : issueCards || signals
            ? ""
            : data
              ? note("未发现异常、拦截或未完成的请求。")
              : missing) +
        signals,
    ],
    [
      "repeats",
      "重复请求",
      data?.duplicates,
      !data
        ? missing
        : duplicates.length
          ? list(duplicates, "疑似重复请求")
          : note("未发现疑似重复请求。"),
    ],
    ["panel-runtime", "运行时异常", events.length, runtime()],
    ["waterfall", "请求瀑布图", undefined, data ? waterfall() : missing],
  ];
  return `<div class="subnav" role="tablist" aria-label="网络与性能">${panes.map(([id, title, n], i) => `<a role="tab" href="#${id}" id="sub-${id}" aria-controls="${id}" aria-selected="${i === 0}">${title}${n ? `<span>${n}</span>` : ""}</a>`).join("")}</div>${panes.map(([id, , , html]) => `<div role="tabpanel" class="net-pane" id="${id}" aria-labelledby="sub-${id}" tabindex="0">${html}</div>`).join("")}`;
}
