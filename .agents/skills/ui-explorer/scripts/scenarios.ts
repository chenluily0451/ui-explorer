// Shared by the MCP/CLI entry point and the long-lived Chrome connection.
// Only the descriptor is persisted. JSON payloads stay in the worker's memory.
export function exactPath(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^\/[\w.-]+(?:\/[\w.-]+)*\/?$/.test(value) &&
    !value.split("/").some((part) => part === "." || part === "..")
  );
}
export type Scenario = {
  includeQuery?: true;
  path: string;
  method: "GET" | "POST";
} & (
  | { mode: "timeout"; timeoutMs: number }
  | { mode: "http"; status: number }
  | { mode: "mock" }
);
export type Injection = { scenario: Scenario; json?: string };
export const isEndpointMode = (mode?: string) =>
  mode === "timeout" || mode === "http" || mode === "mock";

export function injection(mode: string, raw: string): Injection {
  const invalid = Error(
    "Expected method GET or POST and an exact same-origin path. Use timeout with timeoutMs 100–30000, http with status 400–599, or mock with JSON body.",
  );
  let rule;
  try {
    rule = JSON.parse(raw);
  } catch {
    throw invalid;
  }
  if (!rule || !isEndpointMode(mode)) throw invalid;
  const { method, path, timeoutMs = 3000, status, body, includeQuery } = rule;
  const extra =
    mode === "timeout" ? "timeoutMs" : mode === "http" ? "status" : "body";
  if (
    (method !== "GET" && method !== "POST") ||
    !exactPath(path) ||
    path.length > 512 ||
    (includeQuery !== undefined &&
      (method !== "POST" || typeof includeQuery !== "boolean")) ||
    Object.keys(rule).some(
      (k) => !["method", "path", "includeQuery", extra].includes(k),
    )
  )
    throw invalid;
  const target = {
    method,
    path,
    ...(includeQuery ? { includeQuery: true as const } : {}),
  };
  if (
    mode === "timeout" &&
    Number.isInteger(timeoutMs) &&
    timeoutMs >= 100 &&
    timeoutMs <= 30000
  )
    return { scenario: { mode, ...target, timeoutMs } };
  if (
    mode === "http" &&
    Number.isInteger(status) &&
    status >= 400 &&
    status <= 599
  )
    return { scenario: { mode, ...target, status } };
  if (mode === "mock" && body !== null && typeof body === "object") {
    // Validate before serialization and never reflect the payload in error messages.
    function validate(value: unknown, depth: number) {
      if (depth > 16 || (typeof value === "number" && !Number.isFinite(value)))
        throw Error("Mock JSON must be finite with depth <= 16");
      if (value && typeof value === "object")
        for (const v of Object.values(value)) validate(v, depth + 1);
    }
    validate(body, 1);
    const json = JSON.stringify(body);
    if (Buffer.byteLength(json) > 65536)
      throw Error("Mock JSON exceeds 64 KiB");
    return { scenario: { mode, ...target }, json };
  }
  throw invalid;
}

export function scenarioLabel(s: Scenario) {
  const what =
    s.mode === "timeout"
      ? "超时 " + s.timeoutMs + " ms"
      : s.mode === "http"
        ? "HTTP " + s.status
        : "Mock JSON";
  return "模拟 " + what + (s.includeQuery ? "（含查询参数）" : "");
}

export type SimulationTarget = Pick<Scenario, "method" | "path">;

export function simulationTargets(raw: string): SimulationTarget[] {
  const invalid = Error(
    "Expected 1-32 unique simulationTargets with GET or POST and an exact path",
  );
  let targets;
  try {
    targets = JSON.parse(raw);
  } catch {
    throw invalid;
  }
  if (!Array.isArray(targets) || !targets.length || targets.length > 32)
    throw invalid;
  const seen = new Set<string>();
  for (const t of targets) {
    if (
      !t ||
      !["GET", "POST"].includes(t.method) ||
      !exactPath(t.path) ||
      t.path.length > 512 ||
      Object.keys(t).length !== 2 ||
      seen.has(t.method + " " + t.path)
    )
      throw invalid;
    seen.add(t.method + " " + t.path);
  }
  return targets;
}

export function checkSimulation(
  s: Pick<
    import("./browser.ts").Session,
    | "deep"
    | "attached"
    | "persistent"
    | "simulationTargets"
    | "createPolicy"
    | "native"
  >,
  next?: SimulationTarget,
) {
  if (s.native || s.createPolicy || s.persistent !== false)
    throw Error(
      "Endpoint simulation requires --temporary or authorized deep CDP attach",
    );
  if (
    s.attached &&
    (!s.deep ||
      !s.simulationTargets?.length ||
      (next &&
        !s.simulationTargets.some(
          (t) => t.method === next.method && t.path === next.path,
        )))
  )
    throw Error(
      "Attached endpoint not authorized. Specify simulationTargets at deep CDP attach.",
    );
}
