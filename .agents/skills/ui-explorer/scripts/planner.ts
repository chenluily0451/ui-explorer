import { candidates, type Branch, type Exploration } from "./explore.ts";
import { trail, type Graph, type Edge } from "./graph.ts";
import type { View } from "./page.ts";

export function pending(b: Branch) {
  if (
    b.reason ||
    b.intercepted ||
    b.passive ||
    b.atEnd ||
    (b.blocked && b.blocked !== "仅悬停" && b.blocked !== "当前遮挡")
  )
    return false;
  if (b.role === "scrollbox") return true;
  return (
    !b.action &&
    !(
      b.hover &&
      (b.role === "region" ||
        b.blocked === "仅悬停" ||
        /^(DIV|SPAN|BUTTON|IMG|I|SVG)$/.test(b.label))
    )
  );
}

export function progress(plan: Exploration) {
  const g = plan.graph;
  const path = g ? trail(g, g.current).filter((e) => e.op !== "scan") : [];
  const current = plan.branches.filter(
    (b) => b.node === g?.current && pending(b),
  );
  return {
    currentPath: path.map((e) => e.label),
    depth: path.length,
    maxDepth: g ? Math.max(0, ...g.nodes.map((n) => n.depth)) : 0,
    states: g?.nodes.length ?? 0,
    verified: plan.branches.filter((b) => b.checked).length,
    pending: plan.branches.filter(pending).length,
    unverified: plan.branches.filter(
      (b) => (b.action || b.hover) && !b.reason && !b.intercepted,
    ).length,
    skipped: plan.branches.filter((b) => b.reason && !b.checked).length,
    intercepted: plan.branches.filter((b) => b.intercepted).length,
    remainingHere: current.slice(0, 10).map((b) => b.label),
    parentRemaining: path.length
      ? plan.branches
          .filter((b) => b.node === path.at(-1)?.from && pending(b))
          .slice(0, 10)
          .map((b) => b.label)
      : [],
    loop: g?.loop?.reason,
  };
}

type Recovery = {
  path: string[];
  target: string;
  expected: string;
  action?: string;
  reason: string;
};
function recover(
  plan: Exploration,
  g: Graph,
  view: View,
  native: boolean,
  visible: Set<string>,
) {
  const index = new Map(plan.branches.map((b) => [b.key, b]));
  const nodes = new Map(g.nodes.map((n) => [n.id, n]));
  const live = new Map(view.items.map((i) => [i.key, i]));
  const waiting = plan.branches.filter(
    (b) =>
      b.node &&
      pending(b) &&
      !visible.has(b.key) &&
      (!live.has(b.key) || live.get(b.key)?.covered),
  );
  if (!waiting.length) return;
  const skip = (key?: string) => {
    const b = key && index.get(key);
    return (
      !!key &&
      (g.loop?.keys.includes(key) ||
        !b ||
        b.intercepted ||
        (b.reason && !b.checked))
    );
  };
  // Construct one step only. Never reuse historic refs, coordinates or execute page text.
  function command(e: Edge, reverse: boolean) {
    const key = (reverse && e.previousTab) || e.key;
    const item = live.get(key);
    if ((g.loop && !key) || skip(key) || item?.blocked || item?.covered) return;
    if (e.op === "frame" && !native) {
      const to = nodes.get(reverse ? e.from : e.to)!.scope;
      if (!to.length) return "frame top";
      if (reverse || to.length !== nodes.get(g.current)!.scope.length + 1)
        return;
      const f = to.at(-1)!;
      if (
        view.frames?.some(
          (x) => x.visible && x.index === f.index && x.origin === f.origin,
        )
      )
        return "frame " + f.index + " " + f.origin;
      return;
    }
    if (e.op === "escape" && !native && !reverse) return "escape";
    if (e.op === "scroll" || e.op === "pan") {
      const px = (reverse ? -1 : 1) * (e.delta ?? 0);
      if (!px || Math.abs(px) > 9999) return;
      if (e.op === "scroll") return "scroll " + px;
      if (item?.role === "scrollbox") return "pan " + item.id + " " + px;
      return;
    }
    if (e.op === "hover" && !reverse && item) return "hover " + item.id;
    if (
      e.op !== "click" ||
      !item ||
      item.readonly ||
      item.hoverOnly ||
      item.role === "region" ||
      item.role === "scrollbox" ||
      (native && !item.nativeClick)
    )
      return;
    if (reverse && !e.previousTab && item.state?.split("/")[0] !== "true")
      return;
    if (item.role === "tab" && item.state?.split("/")[1] === "true") return;
    return "click " + item.id;
  }
  // Prefer a recorded path, then a reversible scroll, tab or expanded control.
  // An unobserved close is left to the agent to assess, never guessed.
  type Hop = { to: string; action?: string };
  const routes = new Map<string, Hop[]>();
  for (const e of g.edges) {
    if (
      e.from === e.to ||
      skip(e.key) ||
      e.result?.status !== "SUCCESS" ||
      e.op === "resize"
    )
      continue;
    for (const reverse of [false, true]) {
      if (
        reverse &&
        !["pan", "scroll", "frame"].includes(e.op) &&
        !(e.op === "click" && (e.previousTab || e.opened))
      )
        continue;
      const from = reverse ? e.to : e.from,
        to = reverse ? e.from : e.to;
      const action = from === g.current ? command(e, reverse) : undefined;
      if (from === g.current && !action) continue;
      const hops = routes.get(from) ?? [];
      hops.push({ to, action });
      routes.set(from, hops);
    }
  }
  const reached = new Map<string, Hop>([[g.current, { to: g.current }]]);
  for (const [id, first] of reached) {
    for (const hop of routes.get(id) ?? []) {
      if (!reached.has(hop.to))
        reached.set(hop.to, id === g.current ? hop : first);
    }
  }
  const priority = (b: Branch) =>
    (reached.get(b.node!)?.action ? 1000 : 0) +
    (nodes.get(b.node!)?.depth ?? 0);
  const b = waiting.sort((a, b) => priority(b) - priority(a))[0];
  const route = trail(g, b.node!).filter((e) => e.op !== "scan");
  const first = reached.get(b.node!);
  return {
    path: [...route.map((e) => e.label), b.label],
    target: b.key,
    action: first?.action,
    expected: first?.to ?? b.node!,
    reason: first?.action
      ? "核对副作用后按当前引用回溯，每步复查目标状态"
      : "缺少可确认的返回动作，复查面板和路径，无法安全返回时标记跳过",
  };
}

export function planNext(plan: Exploration, view: View, native = false) {
  const g = plan.graph;
  const here = new Set(
    plan.branches
      .filter((b) => b.node === g?.current && b.parent)
      .map((b) => b.key),
  );
  const options = candidates(plan, view, native)
    .filter((o) => !g?.loop?.keys.includes(o.key))
    .sort(
      (a, b) =>
        b.overlay - a.overlay ||
        Number(here.has(b.key)) - Number(here.has(a.key)),
    );
  const keys = new Set(options.map((o) => o.key));
  const recovery: Recovery | undefined =
    g && recover(plan, g, view, native, keys);
  const next = options.map((o) => o.entry);
  if (
    g &&
    recovery?.action &&
    !options.some((o) => here.has(o.key) || o.overlay)
  ) {
    const action = recovery.action;
    const current = options.findIndex((o) => o.entry.startsWith(action + " "));
    const item = view.items.find((i) => i.id === action.split(" ")[1]);
    const entry =
      current < 0
        ? [action, item?.group, item?.label].filter(Boolean).join(" ")
        : next.splice(current, 1)[0];
    next.unshift(entry);
  }
  return { ...progress(plan), recovery, next };
}
