import type { Metric } from "./network.ts";
import type { Run } from "./report.ts";

import { timed, slow } from "./signals.ts";
const failure = (m: Metric) =>
  ["network", "http", "business"].includes(m.outcome);

const rate = (ms: number) =>
  ms < 500 ? 0 : ms < 1000 ? 1 : ms < 3000 ? 2 : ms < 5000 ? 3 : 4;
export const bands = ["<500 ms", "500–<1000 ms", "1–<3 s", "3–<5 s", "≥5 s"];

export const endpointKey = (m: Pick<Metric, "network" | "method" | "path">) =>
  JSON.stringify([m.network, m.method, m.path]);

export function summarizeNetwork(run: Run) {
  if (!run.monitoring) return;
  // A pending sample may be seen again in a later scan or at shutdown.
  const latest = new Map<number, Metric>();
  for (const step of run.steps)
    for (const m of step.metrics ?? []) latest.set(m.id, m);
  for (const m of run.tail ?? []) latest.set(m.id, m);
  const requests = [...latest.values()].sort((a, b) => a.id - b.id);
  // A rule can span several observations and delayed responses. Count each
  // request once, under the rule active at dispatch, not the observation step.
  const byRule = new Map<number, Metric[]>();
  for (const m of requests) {
    if (m.simulationStep === undefined) continue;
    if (!byRule.has(m.simulationStep)) byRule.set(m.simulationStep, []);
    byRule.get(m.simulationStep)!.push(m);
  }
  const simulationChecks = (run.simulationRules ?? []).map((rule) => {
    const rows = byRule.get(rule.step) ?? [];
    const hits = rows.filter((m) => m.simulated).length;
    const reasons = new Map<
      string,
      { reason: string; count: number; firstRequest: number; step: number }
    >();
    for (const m of rows) {
      if (!m.simulationMiss || m.simulated) continue;
      const reason = m.simulationMiss;
      const group = reasons.get(reason);
      if (group) group.count++;
      else
        reasons.set(reason, {
          reason,
          count: 1,
          firstRequest: m.id,
          step: m.step,
        });
    }
    const noMatch =
      hits || reasons.size
        ? undefined
        : rows.length
          ? "观察到 " + rows.length + " 个 Fetch/XHR 请求，均未匹配目标路径"
          : "未观察到 Fetch/XHR 请求，请检查是否触发查询或命中缓存";
    return { ...rule, hits, reasons: [...reasons.values()], noMatch };
  });
  const measured = requests.filter((m) => !m.simulated);
  const grouped = new Map<string, Metric[]>();
  const byStep = new Map<number, Metric[]>();
  const distribution = bands.map(() => 0);
  for (const m of requests) {
    if (!byStep.has(m.step)) byStep.set(m.step, []);
    byStep.get(m.step)!.push(m);
    if (m.simulated) continue;
    const key = endpointKey(m);
    if (!grouped.has(key)) grouped.set(key, []);
    grouped.get(key)!.push(m);
    if (timed(m)) distribution[rate(m.durationMs)]++;
  }
  const ranking = [...grouped.values()]
    .map((rows) => {
      const { network, method, path, slowMs } = rows[0];
      const samples = rows
        .filter(timed)
        .sort((a, b) => a.durationMs - b.durationMs);
      const max = samples.at(-1);
      return {
        network,
        method,
        path,
        slowMs,
        count: rows.length,
        samples: samples.length,
        averageMs: samples.length
          ? Math.round(
              (samples.reduce((sum, m) => sum + m.durationMs, 0) * 10) /
                samples.length,
            ) / 10
          : undefined,
        minMs: samples[0]?.durationMs,
        maxMs: max?.durationMs,
        slowestStep: max?.step,
        slow: rows.filter(slow).length,
        failures: rows.filter(failure).length,
        suspect: rows.filter((m) => m.check === "suspect code").length,
        pending: rows.filter((m) => m.outcome === "pending").length,
        blocked: rows.filter((m) => m.outcome === "blocked").length,
        repeats: rows.filter((m) => m.repeatOf).length,
      };
    })
    .sort(
      (a, b) =>
        (b.averageMs ?? -1) - (a.averageMs ?? -1) ||
        (b.maxMs ?? -1) - (a.maxMs ?? -1) ||
        a.path.localeCompare(b.path),
    )
    .map((entry, i) => ({ ...entry, rank: entry.samples ? i + 1 : null }));
  const actions = run.steps.flatMap((s, i) => {
    if (s.elapsedMs === undefined) return [];
    const rows = byStep.get(i + 1) ?? [];
    const ends = rows.flatMap((m) =>
      m.durationMs === undefined ? [] : [m.durationMs + m.offsetMs],
    );
    const lastEndMs = ends.length ? Math.max(...ends) : undefined;
    const settled =
      !s.stability?.timeout && !rows.some((m) => m.outcome === "pending");
    return [
      {
        step: i + 1,
        simulated: rows.some((m) => m.simulated) || undefined,
        elapsedMs: s.elapsedMs,
        settled,
        lastEndMs,
        afterResponseMs:
          settled && lastEndMs !== undefined && lastEndMs <= s.elapsedMs
            ? s.elapsedMs - lastEndMs
            : undefined,
      },
    ];
  });
  const count = (outcome: Metric["outcome"]) =>
    measured.filter((m) => m.outcome === outcome).length;
  return {
    scope: run.attached
      ? "接入后"
      : run.navigation
        ? "从打开页面起"
        : "登录后开始观察",
    navigation: run.navigation,
    sitePolicy: run.sitePolicy,
    total: requests.length,
    simulated: requests.length - measured.length,
    simulationChecks,
    forwarded: requests.filter((m) => m.forwarded).length,
    slow: requests.filter(slow).length,
    http: count("http"),
    network: count("network"),
    business: count("business"),
    blocked: count("blocked"),
    pending: count("pending"),
    suspect: measured.filter((m) => m.check === "suspect code").length,
    unchecked: measured.filter((m) => m.check === "unchecked").length,
    duplicates: requests.filter((m) => m.repeatOf).length,
    distribution: Object.fromEntries(bands.map((b, i) => [b, distribution[i]])),
    ranking,
    actions,
    requests,
    slowest: requests
      .filter(slow)
      .sort((a, b) => b.durationMs! - a.durationMs!)
      .slice(0, 10),
  };
}

export function networkReport(
  run: Run,

  md: (s: string) => string,
  actionName: (s: string) => string,
) {
  const data = summarizeNetwork(run);
  const title = "网络与性能";
  if (!data) {
    const why = run.native
      ? "原生模式无法采集接口和性能数据。"
      : "本次未采集接口耗时。";
    return {
      data,

      markdown: ["## " + title, why],
    };
  }
  const n = data.navigation;
  const ms = (x?: number) => (x === undefined ? "—" : x + " ms");
  const stepLabel = (id: number) =>
    id ? "#" + id + " " + actionName(run.steps[id - 1]?.action ?? "") : "后台";
  const summary = [
    data.scope +
      " · Fetch/XHR " +
      data.total +
      " 次 · 慢请求 " +
      data.slow +
      " · HTTP 错误 " +
      data.http +
      " · 网络失败 " +
      data.network +
      " · 业务失败 " +
      data.business +
      " · 疑似异常 " +
      data.suspect +
      " · 重复候选 " +
      data.duplicates +
      " · 拦截 " +
      data.blocked +
      " · 未完成 " +
      data.pending,
    ...(data.simulated
      ? [
          "接口模拟命中 " +
            data.simulated +
            " 次，单独列出，不计入真实失败和接口耗时排名。",
        ]
      : []),
    ...(data.forwarded
      ? ["按白名单转发只读 POST " + data.forwarded + " 次，计时包含转发开销。"]
      : []),
    ...(n
      ? [
          "首屏 · DOM 就绪 " +
            ms(n.domMs) +
            " · 首次内容绘制 " +
            ms(n.fcpMs) +
            " · load " +
            ms(n.loadMs),
        ]
      : ["未覆盖首屏加载。"]),
    ...(data.total
      ? [
          Object.entries(data.distribution)
            .map(([b, v]) => b + " ×" + v)
            .join("　"),
          "按方法、路径和网络条件分组，默认按平均耗时从慢到快排列。仅统计有耗时的 2xx，排除已识别的业务失败与疑似异常。未判定业务结果 " +
            data.unchecked +
            " 次。",
        ]
      : ["观察窗口内没有采集到接口请求。"]),
  ];
  const head = [
    "排名",
    "接口",
    "采样/总数",
    "最快 ms",
    "平均 ms",
    "最慢 ms",
    "最慢步骤",
    "慢次数/阈值 ms",
    "失败",
    "疑似",
    "拦截",
    "重复",
  ];
  const rows = data.ranking.map((r) =>
    [
      r.rank,
      [r.network, r.method, r.path].filter(Boolean).join(" "),
      r.samples + "/" + r.count,
      r.minMs,
      r.averageMs,
      r.maxMs,
      r.slowestStep === undefined ? "—" : stepLabel(r.slowestStep),
      r.slow + " / " + r.slowMs,
      r.failures,
      r.suspect,
      r.blocked,
      r.repeats,
    ].map((x) => String(x ?? "—")),
  );
  const outcomes = {
    http: "HTTP 错误",
    network: "网络失败",
    business: "业务失败",
    blocked: "保护拦截",
    pending: "未完成",
    completed: "已完成",
  };
  const label = (m: Metric) =>
    [
      "请求 #" + m.id,
      stepLabel(m.step),
      m.network,
      m.method + " " + m.path,
      m.status,
      ms(m.durationMs),
      m.ttfbMs !== undefined ? "首字节 " + ms(m.ttfbMs) : "",
      m.forwarded ? "白名单转发" : "",
      m.blockReason ?? "",
      m.simulationMiss ? "模拟未命中 · " + m.simulationMiss : "",
      outcomes[m.outcome],
      m.check === "suspect code"
        ? "疑似业务异常"
        : m.outcome === "business"
          ? m.check
          : "",
      m.repeatOf ? "重复候选 #" + m.repeatOf : "",
    ]
      .filter(Boolean)
      .join(" · ");
  const problems = data.requests.filter(
    (m) =>
      !m.simulated && (m.outcome !== "completed" || m.check === "suspect code"),
  );
  const sections = [
    {
      id: "simulation-checks",
      name: "接口模拟诊断",
      lines: data.simulationChecks.flatMap((c) => [
        "规则步骤 #" +
          c.step +
          " · " +
          c.label +
          " · 命中 " +
          c.hits +
          " 次" +
          (c.noMatch ? " · 未命中 · " + c.noMatch : ""),
        ...c.reasons.map(
          (r) =>
            "未命中 " +
            r.count +
            " 次 · " +
            r.reason +
            " · " +
            stepLabel(r.step) +
            " · 请求 #" +
            r.firstRequest,
        ),
      ]),
    },
    {
      id: "simulated",
      name: "接口模拟命中记录",
      lines: data.requests.filter((m) => m.simulated).map(label),
    },
    {
      id: "repeats",
      name: "疑似重复请求",
      lines: data.requests.filter((m) => m.repeatOf).map(label),
    },
    { id: "slow", name: "慢请求 Top 10", lines: data.slowest.map(label) },
    {
      id: "exceptions",
      name: "异常、拦截和未完成请求",
      lines: problems.map(label),
    },
    {
      id: "durations",
      name: "操作耗时",
      lines: data.actions.map((a) =>
        [
          stepLabel(a.step),
          a.simulated ? "包含接口模拟" : "",
          (a.settled ? "观察到稳定 " : "等待超时或未完成 ") + ms(a.elapsedMs),
          a.lastEndMs === undefined ? "" : "末次请求结束 " + ms(a.lastEndMs),
          a.afterResponseMs === undefined
            ? ""
            : "响应后等待 " + ms(a.afterResponseMs),
        ]
          .filter(Boolean)
          .join(" · "),
      ),
    },
  ].filter((x) => x.lines.length);
  const note =
    "操作与请求按观察窗口关联。响应后等待包含浏览器交互、采样和稳定等待，不能直接视为渲染耗时。";
  const markdown = [
    "## " + title,
    ...summary.map(md),
    ...(rows.length
      ? [
          "### 接口速度排名",
          [head, head.map(() => "---"), ...rows.map((line) => line.map(md))]
            .map((row) => "| " + row.join(" | ") + " |")
            .join("\n"),
        ]
      : []),
    note,
    ...sections.flatMap(({ name, lines }) => [
      "### " + name,
      ...lines.map((s) => "- " + md(s)),
    ]),
  ];
  return { data, markdown };
}
