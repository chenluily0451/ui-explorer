import { createHash } from "node:crypto";
import { discover, type Exploration } from "./explore.ts";
import type { FrameScope } from "./frames.ts";
import type { View } from "./page.ts";
import type { Item, Result } from "./transition.ts";

// Nodes describe navigation, independently of exact screenshot / text equality.
export type State = {
  id: string;
  first: number;
  via?: number;
  depth: number;
  scope: FrameScope[];
};
export type Edge = {
  from: string;
  to: string;
  step: number;
  op: string;
  key?: string;
  label: string;
  opened?: boolean;
  result?: Result;
  delta?: number;
  previousTab?: string;
};
export type Graph = {
  nodes: State[];
  edges: Edge[];
  current: string;
  progress: number;
  loop?: { reason: string; keys: string[] };
};
export function fingerprint(v: View, scope: FrameScope[] = []) {
  return createHash("sha256")
    .update(
      JSON.stringify([
        scope,
        v.path,
        v.routeHash,
        v.viewport,
        v.scroll,
        v.dialogs,
        v.items.map((i) => [i.key, i.state, i.position?.[0], i.overlay]),
      ]),
    )
    .digest("hex")
    .slice(0, 16);
}

export function trail(g: Graph, id: string) {
  const path: Edge[] = [];
  let node = g.nodes.find((n) => n.id === id);
  while (node?.via) {
    const edge = g.edges[node.via - 1];
    path.unshift(edge);
    node = g.nodes.find((n) => n.id === edge.from);
  }
  return path;
}

function detectLoop(g: Graph) {
  const active = g.edges.filter((e) => e.step > g.progress && e.op !== "scan");
  const end = active.at(-1);
  if (!end) return;
  const repeats = active.filter(
    (e) => e.from === end.from && e.key === end.key && e.op === end.op,
  );
  if (end.result?.recovery?.matched === false)
    return {
      reason: "回溯偏离预期，停止重放并重新检查当前界面",
      keys: end.key ? [end.key] : [],
    };
  if (
    repeats.length >= 2 &&
    repeats
      .slice(-2)
      .every(
        (e) =>
          e.result?.status === "NO_CHANGE" || e.result?.status === "TIMEOUT",
      )
  )
    return {
      reason: "同一操作连续未生效或超时，暂停推荐",
      keys: end.key ? [end.key] : [],
    };
  const moves = active.filter((e) => e.from !== e.to);
  for (let period = 2; period * 2 <= moves.length; period++) {
    const last = moves.slice(-period);
    if (
      last[0].from === last.at(-1)?.to &&
      last.every((e, i) => {
        const prior = moves[moves.length - 2 * period + i];
        return prior.from === e.from && prior.to === e.to;
      })
    )
      return {
        reason: "重复路径未发现新入口，请核验或改走其他分支",
        keys: [...new Set(last.flatMap((e) => (e.key ? [e.key] : [])))],
      };
  }
}

export function advance(
  plan: Exploration,
  before: View | undefined,
  view: View,
  step: number,
  op: string,
  target?: Item,
  result?: Result,
  scope: FrameScope[] = [],
  expected?: string,
) {
  const g: Graph = (plan.graph ??= {
    nodes: [],
    edges: [],
    current: "",
    progress: 0,
  });
  const id = fingerprint(view, scope);
  const from = g.current;
  if (result && expected) {
    result.recovery = { expected, matched: id === expected };
    if (
      id !== expected &&
      result.status !== "BLOCKED" &&
      result.status !== "TIMEOUT"
    ) {
      result.status = "UNEXPECTED";
      result.observed += "，未回到预期状态";
    }
  }
  const count = plan.branches.length;
  discover(plan, view, step, target, op);
  const branch = target && plan.branches.find((b) => b.key === target.key);
  if (branch) {
    if (op === "hover")
      branch.tooltip =
        result?.status === "SUCCESS" &&
        view.tips?.some((t) => !before?.tips?.includes(t))
          ? step
          : undefined;
    if (op === "click" || op === "pan")
      branch.intercepted ||= result?.status === "BLOCKED";
  }
  if (from && before) {
    const next = view.items.find((i) => i.key === target?.key);
    const a = op === "pan" ? target?.position?.[0] : before.scroll[1];
    const b = op === "pan" ? next?.position?.[0] : view.scroll[1];
    const delta =
      (op === "pan" || op === "scroll") && a !== undefined && b !== undefined
        ? b - a
        : undefined;
    const tabs =
      target?.role === "tab"
        ? before.items.filter(
            (i) =>
              i.group === target.group &&
              i.role === "tab" &&
              i.state?.split("/")[1] === "true",
          )
        : [];
    const previousTab = tabs.length === 1 ? tabs[0].key : undefined;
    const opened =
      target?.state?.split("/")[0] === "false" &&
      next?.state?.split("/")[0] === "true";
    g.edges.push({
      from,
      to: id,
      step,
      op,
      key: target?.key,
      result,
      delta,
      previousTab,
      opened: opened || undefined,
      label:
        target?.label ??
        (op === "frame"
          ? scope.length
            ? "iframe " + scope.at(-1)!.index
            : "主文档"
          : op === "scroll"
            ? "页面滚动"
            : op === "escape"
              ? "返回"
              : op === "resize"
                ? "视口调整"
                : "复查"),
    });
  }
  let node = g.nodes.find((n) => n.id === id);
  if (!node) {
    const depth =
      (g.nodes.find((n) => n.id === from)?.depth ?? 0) +
      (from && op !== "scan" ? 1 : 0);
    node = {
      id,
      first: step,
      via: from ? g.edges.length : undefined,
      depth,
      scope,
    };
    g.nodes.push(node);
  }
  g.current = id;
  const parent = trail(g, id).findLast((e) => !!e.key)?.key;
  for (const entry of plan.branches.slice(count)) {
    entry.node = id;
    entry.parent = parent;
  }
  if (plan.branches.length > count && result?.recovery?.matched !== false)
    g.progress = step;
  g.loop = detectLoop(g);
  return node;
}
