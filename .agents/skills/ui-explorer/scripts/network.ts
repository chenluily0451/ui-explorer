import { errorSummary, scriptLocation } from "./runtime.ts";
import { createHash } from "node:crypto";
import type { Page, Request, Response, Route } from "playwright-core";
import type { Session } from "./browser.ts";
import { collect, type Cursor, type Packet, type Message } from "./signals.ts";

type Rule = {
  path: string;
  slowMs?: number;
  successCodes?: (number | string)[];
  readOnlyPost?: boolean;
};
export type NetworkConfig = { slowMs?: number; rules?: Rule[] };
const validMs = (n?: number) =>
  n === undefined || (Number.isSafeInteger(n) && n > 0 && n <= 600000);
export function networkConfig(raw: string): NetworkConfig {
  const invalid = Error(
    "Invalid network config. Use slowMs and unique exact same-origin rules.",
  );
  let c: NetworkConfig;
  try {
    c = JSON.parse(raw);
  } catch {
    throw invalid;
  }
  if (
    !c ||
    typeof c !== "object" ||
    Array.isArray(c) ||
    Object.keys(c).some((k) => !["slowMs", "rules"].includes(k)) ||
    !validMs(c.slowMs) ||
    (c.rules !== undefined && !Array.isArray(c.rules))
  )
    throw invalid;
  const seen = new Set<string>();
  for (const rule of c.rules ?? []) {
    if (
      !rule ||
      typeof rule.path !== "string" ||
      !/^\/[\w.-]+(?:\/[\w.-]+)*\/?$/.test(rule.path) ||
      rule.path.split("/").some((p) => p === "." || p === "..") ||
      seen.has(rule.path) ||
      !validMs(rule.slowMs) ||
      Object.keys(rule).some(
        (k) => !["path", "slowMs", "successCodes", "readOnlyPost"].includes(k),
      ) ||
      (rule.readOnlyPost !== undefined &&
        typeof rule.readOnlyPost !== "boolean") ||
      (rule.successCodes !== undefined &&
        (!Array.isArray(rule.successCodes) ||
          !rule.successCodes.length ||
          !rule.successCodes.every(
            (v) =>
              Number.isSafeInteger(v) ||
              (typeof v === "string" && /^[\w.-]{1,64}$/.test(v)),
          )))
    )
      throw invalid;
    seen.add(rule.path);
  }
  return c;
}
export type Metric = {
  network?: string;
  id: number;
  step: number;
  offsetMs: number;
  method: string;
  path: string;
  status: string;
  slowMs: number;
  durationMs?: number;
  ttfbMs?: number;
  outcome:
    "pending" | "blocked" | "http" | "network" | "business" | "completed";
  check?:
    "success=false" | "code mismatch" | "suspect code" | "passed" | "unchecked";
  repeatOf?: number;
};
export type Navigation = { domMs?: number; loadMs?: number; fcpMs?: number };
export function checkBusiness(
  value: unknown,
  codes?: Rule["successCodes"],
): Metric["check"] {
  if (!value || typeof value !== "object") return "unchecked";
  const { success, code } = value as Record<string, unknown>;
  if (success === false) return "success=false";
  if (codes) {
    if (typeof code !== "number" && typeof code !== "string")
      return "unchecked";
    return codes.some((v) => String(v) === String(code))
      ? "passed"
      : "code mismatch";
  }
  if (success === true) return "passed";
  if (
    (typeof code === "number" || typeof code === "string") &&
    /^[45]\d\d$/.test(String(code))
  )
    return "suspect code";
  return "unchecked";
}
// Only inspect bounded, same-origin JSON. Never relay the body or its fields.
async function inspect(res: Response, rule?: Rule): Promise<Metric["check"]> {
  const headers = res.headers();
  if (
    !/^application\/(?:[\w.-]+\+)?json(?:;|$)/i.test(
      headers["content-type"] ?? "",
    )
  )
    return "unchecked";
  // Content-Length is the wire size for compressed responses. Check the
  // browser's decoded size before asking CDP for a body, or skip it.
  let size = Number(
    headers["content-length"] ?? (await res.request().sizes()).responseBodySize,
  );
  if (
    headers["content-encoding"] &&
    headers["content-encoding"] !== "identity"
  ) {
    const frame = res.frame();
    if (URL.parse(frame.url())?.origin !== new URL(res.url()).origin)
      return "unchecked";
    size = await frame.evaluate(
      ({ url, start }) => {
        const entries = (
          performance.getEntriesByName(
            url,
            "resource",
          ) as PerformanceResourceTiming[]
        ).filter(
          (x) => Math.abs(performance.timeOrigin + x.startTime - start) < 100,
        );
        return entries.length
          ? Math.max(...entries.map((x) => x.decodedBodySize))
          : 0;
      },
      { url: res.url(), start: res.request().timing().startTime },
    );
  }
  if (!(size > 0 && size <= 262144)) return "unchecked";
  const body = await res.body();
  return body.length <= 262144
    ? checkBusiness(JSON.parse(body.toString()), rule?.successCodes)
    : "unchecked";
}
function signature(req: Request) {
  if (["GET", "HEAD"].includes(req.method()))
    return req.method() + " " + req.url();
  if (req.method() !== "POST") return;
  const body = req.postDataBuffer();
  if (!body || body.length > 1048576) return;
  return (
    "POST " + req.url() + " " + createHash("sha256").update(body).digest("hex")
  );
}
const api = (req: Request) => ["fetch", "xhr"].includes(req.resourceType());
export function monitor(
  page: Page,
  session: Session,
  matches: (raw: string) => boolean,
) {
  const packets: Packet[] = [],
    messages: Message[] = [],
    prevented: string[] = [];

  let network: string | undefined;
  const inflight = new WeakMap<Request, { packet: Packet; start: number }>();
  const groups = new Map<string, number>();
  const rules = new Map(session.diagnostics?.rules?.map((r) => [r.path, r]));
  let requestId = 0,
    messageId = 0,
    step = session.attached ? 1 : 0,
    since = Date.now(),
    dropped = 0;
  function begin(id: number, condition?: string) {
    network = condition || undefined;
    step = id;
    since = Date.now();
    groups.clear();
    return since;
  }
  function record(req: Request) {
    const url = URL.parse(req.url());
    if (!matches(page.url()) || !url || !/^https?:$/.test(url.protocol)) return;
    const packet: Packet = {
      step,
      requestId: ++requestId,
      method: req.method(),
      url: url.href,
      api: api(req),
      status: "pending",
    };
    if (packet.api) {
      const local = url.origin === session.origin;
      const key = step && signature(req);
      const rule = local ? rules.get(url.pathname) : undefined;
      packet.metric = {
        network,
        id: requestId,
        step,
        offsetMs: Math.max(0, Date.now() - since),
        method: req.method(),
        path: (local ? "" : url.origin) + url.pathname,
        status: "pending",
        outcome: "pending",
        slowMs: rule?.slowMs ?? session.diagnostics?.slowMs ?? 1000,
        repeatOf: key ? groups.get(key) : undefined,
      };
      if (key && groups.size < 500 && !groups.has(key))
        groups.set(key, requestId);
    }
    inflight.set(req, { packet, start: Date.now() });
    packets.push(packet);
    if (packets.length > 1000) {
      packets.shift();
      dropped++;
    }
  }
  async function complete(req: Request, failed: boolean) {
    const p = inflight.get(req)?.packet;
    if (!p || p.status === "blocked") return;
    const end = Date.now();
    const res = failed ? null : await req.response();
    const status = res
      ? String(res.status())
      : (req.failure()?.errorText.match(/ERR_[A-Z0-9_]+/)?.[0] ?? "failed");
    if (p.metric) {
      const timing = req.timing();
      const durationMs = Math.max(
        0,
        Math.round(
          timing.responseEnd >= 0
            ? timing.responseEnd
            : end - (inflight.get(req)?.start ?? end),
        ),
      );
      const ttfbMs =
        timing.responseStart >= 0
          ? Math.round(timing.responseStart)
          : undefined;
      const url = new URL(p.url);
      let check: Metric["check"] = res?.ok() ? "unchecked" : undefined;
      if (res?.ok() && url.origin === session.origin && matches(page.url())) {
        check = await Promise.race([
          inspect(res, rules.get(url.pathname)).catch(
            () => "unchecked" as const,
          ),
          new Promise<"unchecked">((resolve) =>
            setTimeout(() => resolve("unchecked"), 800).unref(),
          ),
        ]);
      }
      const outcome = !res
        ? "network"
        : res.status() >= 400
          ? "http"
          : check === "success=false" || check === "code mismatch"
            ? "business"
            : "completed";
      Object.assign(p.metric, { status, durationMs, ttfbMs, outcome, check });
    }
    p.status = status;
  }
  page.on("request", record);
  function finish(req: Request, failed: boolean) {
    void complete(req, failed).catch(() => {
      const p = inflight.get(req)?.packet;
      if (p?.status === "pending") {
        p.status = "failed";
        if (p.metric)
          Object.assign(p.metric, { status: "failed", outcome: "network" });
      }
    });
  }
  page.on("requestfinished", (req) => finish(req, false));
  page.on("requestfailed", (req) => finish(req, true));
  function error(type: string, text: string, location?: string, url?: string) {
    if (!matches(page.url())) return;
    // Only match a browser resource error with a unique, same-window URL.
    const candidates =
      url && /Failed to load resource/i.test(text)
        ? packets.filter((p) => p.api && p.step === step && p.url === url)
        : [];
    const summary = errorSummary(text, type);
    messages.push({
      id: ++messageId,
      type,
      runtime: {
        kind: type === "exception" ? "JavaScript" : "Console",
        step,
        summary,
        location,
        requestId:
          candidates.length === 1 ? candidates[0].requestId : undefined,
      },
    });
    if (messages.length > 100) messages.shift();
  }
  page.on("pageerror", (err) =>
    error(
      "exception",
      err.name + " " + err.message,
      scriptLocation(undefined, err.stack),
    ),
  );
  page.on("console", (m) => {
    if (m.type() !== "error" || m.text().includes("ERR_BLOCKED_BY_CLIENT"))
      return;
    const loc = m.location();
    error("error", m.text(), scriptLocation(loc), loc.url);
  });
  function block(req: Request) {
    const p = inflight.get(req)?.packet;
    if (p) {
      p.status = "blocked";
      if (p.metric)
        Object.assign(p.metric, {
          status: "blocked",
          outcome: "blocked",
          repeatOf: undefined,
        });
    }
    if (prevented.length < 50)
      prevented.push(
        "深度模式已拦截 " +
          req.method() +
          " 请求" +
          (p?.metric ? " · " + p.metric.path : ""),
      );
  }
  async function intercept(route: Route) {
    const req = route.request();
    if (["GET", "HEAD", "OPTIONS"].includes(req.method()))
      return route.continue();
    const url = URL.parse(req.url());
    if (
      req.method() === "POST" &&
      api(req) &&
      url?.origin === session.origin &&
      url.href === session.origin + url.pathname &&
      rules.get(url.pathname)?.readOnlyPost &&
      matches(page.url()) &&
      req.frame() === page.mainFrame() &&
      !req.redirectedFrom()
    ) {
      // A normal continue could replay the body at an unapproved 307/308 target.
      const response = await route
        .fetch({ maxRedirects: 0, timeout: 30000 })
        .catch(() => null);
      if (!response) return route.abort("failed");
      try {
        if (response.status() < 300 || response.status() >= 400)
          return await route.fulfill({ response });
      } finally {
        await response.dispose();
      }
    }
    block(req);
    await route.abort("blockedbyclient");
  }
  let guarded = false;
  return {
    begin,
    async protect() {
      if (!guarded) await page.route("**/*", intercept);
      guarded = true;
    },
    guard: () => prevented.splice(0),
    read(cursor?: Cursor) {
      const observation = collect(packets, messages, cursor, step);
      if (dropped && (cursor?.request ?? 0) < dropped)
        observation.alerts.push("网络事件缓冲区已满，部分请求未采集");
      return observation;
    },
  };
}
