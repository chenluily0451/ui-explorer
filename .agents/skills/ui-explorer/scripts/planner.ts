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

const checks: Record<string, string> = {
  按钮: "对比悬停、点击与恢复后的尺寸和字号，只点击已确认安全的入口",
  菜单: "沿新出现的子项继续悬停，检查路径是否中断、浮层是否可收起",
  卡片: "悬停后优先检查新增工具栏和提示，移开后复查遮挡",
  表格: "比较首末行的操作入口和浮层，滚动后检查底部是否裁切",
  弹窗: "检查浮层内控件和关闭入口，关闭后核对遮罩与原页面",
  滚动区: "分段滚动，检查固定栏遮挡及末尾内容，回滚复核",
  页签: "切换后核对选中状态和内容，切回后复查位置",
  折叠面板: "核对展开状态与实际内容，收起后检查布局恢复",
};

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
  const strategies = native
    ? undefined
    : options
        .filter((o) => o.component && checks[o.component])
        .slice(0, 8)
        .map((o) => ({
          ref: o.ref,
          component: o.component,
          action: o.entry.split(" ")[0],
          check: checks[o.component!],
        }));
  const layerCheck =
    !native && view.layers && (view.layers.dialogs || view.layers.menus)
      ? "先检查当前浮层内的新入口。确认不会保存或丢失修改后，尝试关闭最上层并核对遮罩是否消失。"
      : undefined;
  return { ...progress(plan), recovery, next, strategies, layerCheck };
}

// Recommend a finish, but keep the run open for evidence, explicit user checks
// and ui_finish. An empty, filtered candidate list alone is never sufficient.
export function completion(
  plan: Exploration,
  view: View,
  guidance: ReturnType<typeof planNext>,
  timedOut: boolean,
) {
  const g = plan.graph;
  const edge = g?.edges.at(-1);
  if (timedOut || view.loading || view.animating)
    return { action: "review", reason: "页面或请求尚未稳定，稍后复查" };
  if (guidance.next.length || guidance.recovery?.action)
    return { action: "continue", reason: "仍有候选操作或回溯路径" };
  if (guidance.layerCheck && view.dialogs)
    return { action: "review", reason: guidance.layerCheck };
  if (guidance.pending || guidance.unverified || guidance.recovery)
    return {
      action: "review",
      reason: "仍有待探索或待核验分支，检查回溯路径或记录跳过原因",
    };
  if (plan.truncated || view.truncated)
    return { action: "review", reason: "页面采样被截断，需检查遗漏" };
  if (view.moreBelow)
    return { action: "review", reason: "下方仍有页面内容，检查滚动范围" };
  const current = g?.nodes.find((n) => n.id === g.current);
  if (
    current?.scope.length ||
    view.frames?.some(
      (f) =>
        f.visible &&
        !g?.nodes.some(
          (n) =>
            n.scope.length === 1 &&
            n.scope[0].index === f.index &&
            n.scope[0].origin === f.origin,
        ),
    )
  )
    return { action: "review", reason: "核对主页面和授权范围内的嵌入页面" };
  if (edge?.op !== "scan")
    return {
      action: "rescan",
      reason: "已无待测分支，再采样一次确认没有新入口",
    };
  if (edge.from !== edge.to)
    return { action: "review", reason: "复查时页面状态发生变化，请核对新内容" };
  return {
    action: "finish",
    reason:
      "复查后页面稳定，已发现的可探索分支均已处理" +
      (guidance.skipped || guidance.intercepted
        ? "，跳过和拦截项不计为通过"
        : ""),
  };
}
