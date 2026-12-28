import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join } from "node:path";
import { exactPath } from "./scenarios.ts";
import type { NetworkConfig } from "./network.ts";

// A bare host is shorthand for one HTTPS origin, never a suffix or a wildcard.
function originOf(key: string) {
  if (
    !/^(?:https?:\/\/)?(?:[a-z0-9.-]+|\[[a-f0-9:]+\])(?::[0-9]+)?$/i.test(key)
  )
    return;
  const url = URL.parse(key.includes("://") ? key : "https://" + key);
  if (!url || url.hostname.endsWith(".") || url.hostname.includes("..")) return;
  // Reject non-canonical numeric hosts such as 127.1.
  const host = key.replace(/^https?:\/\//i, "").replace(/:\d+$/, "");
  if (host.toLowerCase() !== url.hostname) return;
  return url.origin;
}

export const safeMethods = ["GET", "HEAD", "OPTIONS"] as const;
export const deniedBySite = "命中站点黑名单";
export type SitePolicy = {
  origin: string;
  allowedMethods: string[];
  allow: string[];
  deny: string[];
  allowOnly: boolean;
};

function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function parseRule(origin: string, input: unknown): SitePolicy {
  if (
    !object(input) ||
    Object.keys(input).some(
      (k) => !["allowedMethods", "allow", "deny", "allowOnly"].includes(k),
    )
  )
    throw Error("接口策略字段无效，请检查 " + origin);
  const { allowOnly = false } = input;
  if (typeof allowOnly !== "boolean")
    throw Error("接口策略 allowOnly 需为布尔值，请检查 " + origin);
  function list(
    key: string,
    values: unknown,
    max: number,
    valid: (v: string) => boolean,
  ): string[] {
    if (
      !Array.isArray(values) ||
      values.length > max ||
      new Set(values).size !== values.length ||
      !values.every((v) => typeof v === "string" && valid(v))
    )
      throw Error(
        "接口策略 " +
          origin +
          " 的 " +
          key +
          " 配置无效，请检查重复项、请求方式及精确路径",
      );
    return values;
  }
  function paths(key: "allow" | "deny", values: unknown) {
    return list(key, values, 64, (entry) => {
      const parts = entry.split(" ");
      if (parts.length !== 2 || parts[1].length > 512 || !exactPath(parts[1]))
        return false;
      return key === "deny"
        ? /^[A-Z]{1,20}$/.test(parts[0])
        : [...safeMethods, "POST"].includes(parts[0]);
    });
  }
  const { allowedMethods = safeMethods, allow = [], deny = [] } = input;
  return {
    origin,
    allowOnly,
    allowedMethods: list("allowedMethods", allowedMethods, 3, (v) =>
      safeMethods.some((m) => m === v),
    ),
    allow: paths("allow", allow),
    deny: paths("deny", deny),
  };
}

export function sitePolicyFor(
  url: URL,
  file = process.env.UI_EXPLORER_NETWORK_FILE ||
    join(homedir(), ".ui-explorer", "network.json"),
): SitePolicy | undefined {
  if (!isAbsolute(file)) throw Error("接口策略文件需使用绝对路径");
  let raw: string;
  try {
    raw = readFileSync(file, "utf8");
  } catch (error) {
    if (
      (error as NodeJS.ErrnoException).code === "ENOENT" &&
      !process.env.UI_EXPLORER_NETWORK_FILE
    )
      return;
    throw Error("无法读取接口策略文件 " + file);
  }
  let input: unknown;
  try {
    input = JSON.parse(raw);
  } catch {
    throw Error("接口策略不是有效的 JSON，请检查 " + file);
  }
  if (!object(input) || Object.keys(input).length !== 1 || !object(input.sites))
    throw Error("接口策略文件只接受 sites 对象，请检查 " + file);
  const policies = new Map<string, SitePolicy>();
  for (const [key, value] of Object.entries(input.sites)) {
    const origin = originOf(key);
    if (!origin || policies.has(origin))
      throw Error("接口策略中的域名无效或重复，请检查 " + file);
    policies.set(origin, parseRule(origin, value));
  }
  return policies.get(url.origin);
}

// Session grants are additive only outside strict mode. A denial always wins.
export function mergePostGrants(
  policy: SitePolicy,
  diagnostics?: NetworkConfig,
): NetworkConfig {
  const rules = new Map(diagnostics?.rules?.map((r) => [r.path, { ...r }]));
  const approved = new Set(
    policy.allow.filter((x) => x.startsWith("POST ")).map((x) => x.slice(5)),
  );
  for (const p of approved)
    rules.set(p, { ...rules.get(p), path: p, readOnlyPost: true });
  for (const r of rules.values()) {
    if (
      policy.deny.includes("POST " + r.path) ||
      (policy.allowOnly && !approved.has(r.path))
    )
      r.readOnlyPost = false;
  }
  if ([...rules.values()].filter((r) => r.readOnlyPost).length > 32)
    throw Error("合并后的只读 POST 白名单不能超过 32 条");
  return { ...diagnostics, rules: [...rules.values()] };
}

// Only explicitly scoped exceptions can grant access beyond the safe methods.
// The caller separately verifies main-frame, redirect and query constraints for POST.
export function blockedByPolicy(
  policy: SitePolicy,
  method: string,
  url: URL,
  postGrant: boolean,
) {
  const local = url.origin === policy.origin;
  const entry = method + " " + url.pathname;
  if (local && policy.deny.includes(entry)) return deniedBySite;
  const listed = local && policy.allow.includes(entry);
  if (policy.allowOnly && !listed) return "不在站点严格白名单内";
  if (method === "POST")
    return local && postGrant ? undefined : "未授权只读 POST";
  if (!listed && !policy.allowedMethods.some((m) => m === method))
    return "站点未允许该请求方法";
}
