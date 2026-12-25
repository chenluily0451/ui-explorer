export type Packet = {
  requestId: number;
  method: string;
  url: string;
  status: string;
  api?: boolean;
};
export type Message = {
  id: number;
  type: string;
  text?: string;
  stackTrace?: string;
};
export type Cursor = { request: number; message: number; pending: number[] };
export type Observation = {
  cursor: Cursor;
  alerts: string[];
  requests: string[];
  failures: number;
  pending: boolean;
};
export type Simulation = { mode: "slow" | "offline" | "abort"; path?: string };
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
  sim?.mode === "abort"
    ? "中断请求 " + sim.path
    : sim?.mode === "slow"
      ? "Slow 3G"
      : sim
        ? "离线"
        : "正常网络";
const clean = (s: string) =>
  s
    .replace(
      /https?:\/\/\S+|\S+@\S+|(?:token|cookie|authorization|password)[\s:=]+.*/gi,
      "[隐藏]",
    )
    .slice(0, 150);
const failed = (v: string) => /^(?:4|5)\d\d|ERR_|failed|aborted/i.test(v);
const waiting = (v: string) => /pending|loading/i.test(v);
export function collect(
  packets: Packet[],
  messages: Message[],
  last?: Cursor,
): Observation {
  const alerts = new Set<string>(),
    requests: string[] = [];
  const cursor: Cursor = {
    request: last?.request ?? 0,
    message: last?.message ?? 0,
    pending: [],
  };
  const counts = new Map<string, { label: string; count: number }>();
  let failures = 0;
  for (const m of messages) {
    cursor.message = Math.max(cursor.message, m.id);
    if (
      m.id <= (last?.message ?? 0) ||
      !["error", "exception", "assert"].includes(m.type)
    )
      continue;
    const loc = m.stackTrace?.match(/([\w.-]+\.[cm]?[jt]sx?):(\d+):(\d+)/)?.[0];
    alerts.add(
      "Console · " + clean(m.text || "Error") + (loc ? " · " + loc : ""),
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
    if (packet.api && waiting(status)) cursor.pending.push(id);
    if (previous && waiting(status)) continue;
    if (failed(status)) alerts.add("HTTP · " + label + " " + status);
    if (!packet.api) continue;
    requests.push("#" + id + " " + label + " " + status);
    if (failed(status)) failures++;
    if (previous) continue;
    if (
      /(?:^|\/)(?:undefined|null|NaN)(?:\/|$)/i.test(u.pathname) ||
      [...u.searchParams.values()].some((v) =>
        /^(undefined|NaN|\[object Object\])$/i.test(v),
      )
    )
      alerts.add("参数疑似无效 · " + label);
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
    alerts: [...alerts].slice(-30),
    requests: requests.slice(-20),
    failures,
    pending: cursor.pending.length > 0,
  };
}
export function feedbackSignals(
  before: string[],
  after: string[],
  observation: Observation,
) {
  if (!observation.failures || observation.pending) return [];
  const changed = after.filter((m) => !before.includes(m));
  const error =
    /失败|异常|错误|未成功|不成功|无法|超时|重试|error|fail|unsuccessful|not successful/i;
  const success = /成功|已完成|已更新|\bsuccess(?:ful(?:ly)?)?\b/i;
  if (changed.some((m) => success.test(m) && !error.test(m)))
    return ["疑似反馈冲突 · 接口失败，同时出现成功提示"];
  if (!changed.some((m) => error.test(m)))
    return ["待核查 · 接口失败，未检测到可见的错误提示"];
  return [];
}
