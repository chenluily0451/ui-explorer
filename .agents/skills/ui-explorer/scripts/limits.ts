import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { budget } from "./explore.ts";

// Leave room for the connection worker's 10 second cleanup grace period.
export const minuteCeiling = Math.floor((2 ** 31 - 1 - 10000) / 60000);
export type Limits = {
  maxSteps: number;
  maxScreenshots: number;
  maxMinutes: number;
};
type Overrides = Partial<Limits>;

const flags = {
  maxSteps: "--max-steps",
  maxScreenshots: "--max-screenshots",
  maxMinutes: "--max-minutes",
} as const satisfies Record<keyof Limits, string>;
const keys = Object.keys(flags) as (keyof Overrides)[];

export function limitFlags(values: Overrides) {
  return keys.flatMap((key) =>
    values[key] === undefined ? [] : [flags[key], String(values[key])],
  );
}

export function takeLimits(args: string[]) {
  const values: Overrides = {};
  for (const key of keys) {
    const flag = flags[key];
    const at = args.indexOf(flag);
    if (at < 0) continue;
    const raw = args.splice(at, 2)[1];
    if (!raw || !/^\d+$/.test(raw) || args.includes(flag))
      throw Error(flag + " 只能指定一次，需提供正整数");
    values[key] = Number(raw);
  }
  return validate(values, "探索参数");
}

function validate(value: unknown, source: string): Overrides {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw Error(source + " 需要 JSON 对象");
  const result: Overrides = {};
  for (const [key, n] of Object.entries(value)) {
    if (!Object.hasOwn(flags, key))
      throw Error(source + " 仅支持 maxSteps、maxScreenshots、maxMinutes");
    if (!Number.isSafeInteger(n) || n <= 0)
      throw Error(source + " 的 " + key + " 需为正整数");
    if (key === "maxMinutes" && n > minuteCeiling)
      throw Error(source + " 的 maxMinutes 不能超过 " + minuteCeiling);
    result[key as keyof Limits] = n;
  }
  return result;
}

function globalLimits(file: string) {
  let raw: string;
  try {
    raw = readFileSync(file, "utf8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return {};
    throw Error("无法读取探索配置 " + file);
  }
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    throw Error("探索配置不是有效的 JSON，请检查 " + file);
  }
  return validate(value, file);
}

// Old sessions must not pick up a new global configuration halfway through.
export function limitsFor(session: {
  deep?: boolean;
  limits?: Limits;
}): Limits {
  if (session.limits) return session.limits;
  const { steps, shots, minutes } = budget(session.deep);
  return { maxSteps: steps, maxScreenshots: shots, maxMinutes: minutes };
}

export function resolveLimits(
  deep: boolean,
  overrides: Overrides,
  file = process.env.UI_EXPLORER_LIMITS_FILE ||
    join(homedir(), ".ui-explorer", "config.json"),
): Limits {
  return { ...limitsFor({ deep }), ...globalLimits(file), ...overrides };
}

export function remaining(
  limits: Limits,
  steps: number,
  started: number,
  now = Date.now(),
) {
  const stepsLeft = Math.max(0, limits.maxSteps - steps);
  const secondsLeft = Math.max(
    0,
    Math.ceil((started + limits.maxMinutes * 60000 - now) / 1000),
  );
  return {
    stepsLeft,
    secondsLeft,
    reached: !stepsLeft ? "maxSteps" : !secondsLeft ? "maxMinutes" : undefined,
  };
}
