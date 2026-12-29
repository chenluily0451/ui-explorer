import { scenarioLabel, type Scenario } from "./scenarios.ts";
import { errorSummary, scriptLocation, type RuntimeEvent } from "./runtime.ts";
import type { Metric } from "./network.ts";
type Timed = Metric & { durationMs: number };
export const timed = (m: Metric): m is Timed =>
  !m.simulated &&
  m.outcome === "completed" &&
  /^2\d\d$/.test(m.status) &&
  m.check !== "suspect code" &&
  m.durationMs !== undefined;
export const slow = (m: Metric) => timed(m) && m.durationMs >= m.slowMs;
export type Packet = {
  requestId: number;
  method: string;
  url: string;
  status: string;
  api?: boolean;
  metric?: Metric;
  step?: number;
};
export type Message = {
  id: number;
  type: string;
  text?: string;
  stackTrace?: string;
  runtime?: RuntimeEvent;
};
export type Cursor = { request: number; message: number; pending: number[] };
export type Observation = {
  cursor: Cursor;
  metrics?: Metric[];
  runtime?: RuntimeEvent[];
  alerts: string[];
  requests: string[];
  failures: number;
  pending: boolean;
};
export type Simulation =
  Scenario | { mode: "slow" | "offline" | "abort"; path?: string };
export function simulation(mode: string, path: string): Simulation | undefined {
  if (mode === "reset" && !path) return;
  if ((mode === "slow" || mode === "offline") && !path) return { mode };
  if (
    mode === "abort" &&
    /^\/[a-zA-Z0-9_-][a-zA-Z0-9_./-]{0,180}$/.test(path) &&
    !path.split("/").some((segment) => segment === "." || segment === "..")
  )
    return { mode, path };
  throw Error("Use slow, offline, abort /exact/path or reset");
}
export const describe = (sim?: Simulation) =>
  sim && "method" in sim
    ? scenarioLabel(sim) + " · " + sim.method + " " + sim.path
    : sim?.mode === "abort"
      ? "中断请求 " + sim.path
      : sim?.mode === "slow"
        ? "Slow 3G"
        : sim
          ? "离线"
          : "正常网络";
const failed = (v: string) => /^(?:4|5)\d\d|ERR_|failed|aborted/i.test(v);
const waiting = (v: string) => /pending|loading/i.test(v);
export function collect(
  packets: Packet[],
  messages: Message[],
  last?: Cursor,
  step?: number,
): Observation {
  const alerts = new Set<string>(),
    requests: string[] = [];
  const cursor: Cursor = {
    request: last?.request ?? 0,
    message: last?.message ?? 0,
    pending: [],
  };
  const counts = new Map<string, { label: string; count: number }>();
  const metrics: Metric[] = [];
  const runtime: RuntimeEvent[] = [];
  let failures = 0;
  for (const m of messages) {
    cursor.message = Math.max(cursor.message, m.id);
    if (
      m.id <= (last?.message ?? 0) ||
      !["error", "exception", "assert"].includes(m.type)
    )
      continue;
    const event: RuntimeEvent = m.runtime ?? {
      kind: m.type === "exception" ? "JavaScript" : "Console",
      summary: errorSummary(m.text ?? "", m.type),
      step: step ?? 0,
      location: scriptLocation(
        undefined,
        typeof m.stackTrace === "string" ? m.stackTrace : undefined,
      ),
    };
    runtime.push(event);
    alerts.add(
      [event.kind, event.summary, event.location].filter(Boolean).join(" · "),
    );
  }
  for (const packet of packets) {
    const { requestId: id, method } = packet,
      status = String(packet.status);
    cursor.request = Math.max(cursor.request, id);
    const previous = id <= (last?.request ?? 0);
    if (previous && !last?.pending.includes(id)) continue;
    const u = URL.parse(packet.url);
    if (!u || !/^https?:$/.test(u.protocol)) continue;
    const label = method + " " + u.pathname.slice(0, 120);
    if (waiting(status)) cursor.pending.push(id);
    if (previous && waiting(status)) continue;
    const m = packet.metric;
    const scope =
      m && m.step !== step ? (m.step ? "#" + m.step + " · " : "后台 · ") : "";
    if (m?.simulated) {
      const summary =
        scope + "#" + id + " " + m.network + " · " + label + " · " + status;
      requests.push(summary);
      metrics.push(m);
      if (!scope && (failed(status) || m.outcome === "business")) failures++;
      continue;
    }
    if (m?.simulationMiss)
      alerts.add(
        scope +
          "模拟未命中 · 请求 #" +
          id +
          " · " +
          label +
          " · " +
          m.simulationMiss,
      );
    if (failed(status))
      alerts.add(
        scope +
          (!packet.api
            ? "资源加载失败 · "
            : m?.outcome === "network"
              ? "网络失败 · "
              : "HTTP · ") +
          label +
          " " +
          status,
      );
    if (!packet.api) {
      if (failed(status))
        runtime.push({
          kind: "资源加载失败",
          summary: label + " " + status,
          step: packet.step ?? step ?? 0,
        });
      continue;
    }
    const duration =
      m?.durationMs === undefined ? "" : " · " + m.durationMs + " ms";
    requests.push(scope + "#" + id + " " + label + " " + status + duration);
    if (m) {
      metrics.push(m);
      if (m.outcome === "blocked") continue;
      if (slow(m)) alerts.add(scope + "慢请求 · " + label + duration);
      if (m.outcome === "business")
        alerts.add(
          scope + "业务失败 · " + label + " " + status + " · " + m.check,
        );
      if (m.check === "suspect code")
        alerts.add(scope + "疑似业务异常 · " + label + " · 请核对 code 契约");
    }
    if (!scope && (failed(status) || m?.outcome === "business")) failures++;
    if (previous) continue;
    if (
      /(?:^|\/)(?:undefined|null|NaN)(?:\/|$)/i.test(u.pathname) ||
      [...u.searchParams.values()].some((v) =>
        /^(undefined|NaN|\[object Object\])$/i.test(v),
      )
    )
      alerts.add("参数疑似无效 · " + label);
    if (m) {
      if (m.repeatOf) {
        const key = String(m.repeatOf);
        const group = counts.get(key) ?? { label: scope + label, count: 1 };
        group.count++;
        counts.set(key, group);
      }
      continue;
    }
    if (!["GET", "HEAD"].includes(method)) continue;
    // Compare complete request URLs in memory. Never store query strings.
    const key = method + " " + u.href;
    const group = counts.get(key) ?? { label, count: 0 };
    group.count++;
    counts.set(key, group);
  }
  for (const { label, count } of counts.values())
    if (count > 1) alerts.add("疑似重复请求 · " + label + " ×" + count);
  return {
    cursor,
    metrics,
    runtime,
    alerts: [...alerts].slice(-30),
    requests: requests.slice(-20),
    failures,
    pending: packets.some((p) => p.api && waiting(p.status)),
  };
}
const feedbackError =
  /失败|异常|错误|未成功|不成功|无法|超时|重试|error|fail|unsuccessful|not successful|HTTP\s*[45]\d{2}/i;
export function feedbackSignals(
  before: string[],
  after: string[],
  observation: Observation,
  inlineError = false,
) {
  if (!observation.failures || observation.pending) return [];
  const changed = after.filter((m) => !before.includes(m));
  const success = /成功|已完成|已更新|\bsuccess(?:ful(?:ly)?)?\b/i;
  const context = observation.metrics?.some((m) => m.simulated)
    ? "（接口模拟期间）"
    : "";
  if (changed.some((m) => success.test(m) && !feedbackError.test(m)))
    return ["疑似反馈冲突 · 接口失败，同时出现成功提示" + context];
  if (!inlineError && !changed.some((m) => feedbackError.test(m)))
    return ["待核查 · 接口失败，未检测到新增的可见错误提示" + context];
  return [];
}

// Relate page-wide observations to the current action only. There may be
// several widgets in view, so never infer which one a response belongs to.
export function reviewUI(
  view: import("./page.ts").View,
  observation: Observation,
  stability: import("./stability.ts").Stability,
  step: number,
) {
  const state = view.visual?.states;
  const metrics = observation.metrics?.filter(
    (m) =>
      m.step === step &&
      m.outcome !== "blocked" &&
      (m.simulated ||
        m.network ||
        slow(m) ||
        ["business", "network", "http"].includes(m.outcome)),
  );
  if (!state || !metrics?.length) return;
  const conditions = [
    ...new Set(
      metrics.map((m) => m.network || (slow(m) ? "慢请求" : "请求异常")),
    ),
  ];
  const sampled = stability.pendingSamples ?? 0,
    loading = stability.loadingSamples ?? 0;
  const error = state.error || view.feedback.some((s) => feedbackError.test(s));
  const condition =
    conditions.join("、") +
    " · 请求 " +
    metrics
      .slice(0, 6)
      .map((m) => "#" + m.id)
      .join("、") +
    (metrics.length > 6 ? " 等" : "");
  const summary = [
    observation.pending ? "尚有请求等待中" : "",
    sampled
      ? "请求等待期间 " + sampled + " 次采样，" + loading + " 次发现加载标记"
      : "未采到等待画面",
    state.loading ? "末次仍有加载标记" : "末次未见加载标记",
    error ? "有错误提示" : "未识别错误提示",
    state.empty ? "有空状态" : "",
    "重试入口" + state.retry,
  ];
  if (metrics.some((m) => m.simulated === "mock"))
    summary.push(
      "可见零值 " +
        state.zeros +
        " 处，大数值 " +
        state.largeNumbers +
        " 处，长文本 " +
        state.longTexts +
        " 处，异常占位值 " +
        state.invalid +
        " 处",
    );
  const warnings = (stability.transientLayout ?? []).map(
    (detail) => "等待期间多次出现，末次未见 · " + detail,
  );
  if (
    sampled >= 2 &&
    !loading &&
    metrics.some((m) => (m.durationMs ?? 0) >= 1000)
  )
    warnings.push("等待至少 1 秒，采样未发现加载提示");
  if (!observation.pending && state.loading)
    warnings.push("请求结束后仍有加载标记，请复查是否消失");
  if (observation.failures && !observation.pending) {
    if (state.technicalError)
      warnings.push(
        state.zeroTimeout &&
          metrics.some(
            (m) => m.simulated === "timeout" && (m.durationMs ?? 0) > 0,
          )
          ? "模拟超时后界面显示 0ms，请核对实际等待时长"
          : "页面直接显示技术错误信息",
      );
    if (["已禁用", "中心被遮挡"].includes(state.retry))
      warnings.push("失败后重试入口" + state.retry);
  }
  return { condition, summary: summary.filter(Boolean).join(" · "), warnings };
}
