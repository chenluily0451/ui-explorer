import type { Graph } from "./graph.ts";
import type { View } from "./page.ts";

type Item = View["items"][number];
export type Branch = {
  key: string;
  group: string;
  label: string;
  role: string;
  first: number;
  node?: string;
  parent?: string;
  tooltip?: number;
  atEnd?: boolean;
  passive?: boolean;
  intercepted?: boolean;
  hover?: number;
  action?: number;
  checked?: number;
  reason?: string;
  blocked?: string;
};
export type Exploration = {
  graph?: Graph;
  branches: Branch[];
  truncated?: boolean;
};
export const budget = (deep?: boolean) =>
  deep
    ? { steps: 120, shots: 40, minutes: 25 }
    : { steps: 60, shots: 15, minutes: 10 };

export function guard(item: Item, op: string, text: string) {
  if (op === "pan") {
    if (
      item.role !== "scrollbox" ||
      !/^[-]?\d{1,4}$/.test(text) ||
      !Number(text)
    )
      throw Error("Use pan RUN scrollbox-ref nonzero-px");
  } else if (
    op === "type" ||
    (op === "click" &&
      (item.readonly ||
        item.hoverOnly ||
        item.role === "scrollbox" ||
        item.role === "region"))
  ) {
    throw Error(
      "Deep exploration is read-only. Inspect this control without editing.",
    );
  }
}

export function discover(
  plan: Exploration,
  view: View,
  step: number,
  item?: Item,
  op?: string,
) {
  const index = new Map(plan.branches.map((b) => [b.key, b]));
  const branch = item?.key && index.get(item.key);
  if (branch) {
    if (op === "hover") branch.hover = step;
    if (op === "click" || op === "pan") branch.action = step;
  }
  if (view.truncated) plan.truncated = true;
  for (const i of view.items) {
    if (!i.key) continue;
    let b = index.get(i.key);
    if (!b) {
      if (plan.branches.length >= 1500) {
        plan.truncated = true;
        continue;
      }
      b = {
        key: i.key,
        group: i.group!,
        label: i.label,
        role: i.role,
        first: step,
      };
      index.set(b.key, b);
      plan.branches.push(b);
    }
    b.atEnd = i.position ? i.position[0] >= i.position[1] : undefined;
    b.passive =
      (i.role === "tab" && i.state?.split("/")[1] === "true") || undefined;
    b.blocked = i.blocked
      ? "禁用或风险操作"
      : i.covered
        ? "当前遮挡"
        : i.readonly
          ? "只读限制"
          : i.hoverOnly
            ? "仅悬停"
            : undefined;
  }
}
export function mark(
  plan: Exploration,
  key: string,
  status: string,
  reason: string,
  step: number,
) {
  const b = plan.branches.find((x) => x.key === key);
  if (
    !b ||
    !reason.trim() ||
    reason.length > 240 ||
    !["checked", "skip"].includes(status)
  )
    throw Error("Use checked or skip RUN KEY reason (1-240 chars)");
  if (status === "checked" && !b.action && !b.hover)
    throw Error("Cannot verify an unvisited entry");
  if (status === "checked" && !b.action && !b.tooltip)
    throw Error("Only a visible tooltip can be verified from hover alone");
  if (status === "checked" && b.intercepted)
    throw Error("Cannot verify a request-blocked action");
  if (plan.graph && !b.reason) {
    plan.graph.progress = step;
    delete plan.graph.loop;
  }
  b.checked = status === "checked" ? step : undefined;
  b.reason = reason.trim();
}
export function outcome(b: Branch) {
  return b.checked
    ? "已核验"
    : b.reason
      ? "跳过"
      : b.action
        ? "已操作"
        : b.hover
          ? "仅悬停"
          : b.blocked
            ? "受限"
            : "未探索";
}
export function candidates(plan: Exploration, view: View, native = false) {
  const index = new Map(plan.branches.map((b) => [b.key, b]));
  const variants = new Map<string, number>();
  // Sample one ordinary button per group. Always test hover-only and popup paths first.
  const tested = new Set(
    view.items
      .filter((i) => i.component === "按钮" && index.get(i.key!)?.hover)
      .map((i) => i.group),
  );
  const tableEnds = new Map<string, string>();
  for (const i of view.items)
    if (i.component === "表格") tableEnds.set(i.label, i.id);
  return view.items
    .flatMap((i) => {
      const b = index.get(i.key!);
      if (
        !b ||
        b.reason ||
        b.intercepted ||
        (b.action && i.role !== "scrollbox") ||
        i.blocked ||
        i.covered ||
        i.readonly ||
        (i.role === "tab" && i.state?.split("/")[1] === "true") ||
        (b.hover && /^(DIV|SPAN|BUTTON|IMG|I|SVG)$/.test(i.label)) ||
        (b.hover && (i.hoverOnly || i.role === "region"))
      )
        return [];
      const representative =
        !native && i.component === "按钮" && !tested.has(i.group);
      if (representative) tested.add(i.group);
      const op =
        i.role === "scrollbox"
          ? "pan"
          : !b.hover &&
              (i.role === "region" ||
                i.hoverOnly ||
                representative ||
                (!native &&
                  (i.popup ||
                    i.component === "菜单" ||
                    (i.component === "表格" &&
                      tableEnds.get(i.label) === i.id))) ||
                /^(span|i|svg|img)$/.test(i.role) ||
                /^(DIV|SPAN|BUTTON|IMG|I|SVG)$/.test(i.label))
            ? "hover"
            : "click";
      if (native && op === "click" && !i.nativeClick) return [];
      if (op === "pan" && i.position && i.position[0] >= i.position[1])
        return [];
      const family = JSON.stringify([!!i.overlay, op, i.role, i.label]);
      const repeat = variants.get(family) || 0;
      variants.set(family, repeat + 1);
      const weight =
        native && i.nativeClick
          ? /^filter$/i.test(i.label)
            ? 3
            : 5
          : i.role === "tab" ||
              /配置|设置|高级|更多|编辑|setting|config|edit|more/i.test(i.label)
            ? 4
            : i.role === "region"
              ? 3
              : i.role === "scrollbox"
                ? 2
                : 1;
      return [
        {
          key: i.key!,
          overlay: Number(!!i.overlay),
          component: i.component,
          ref: i.id,
          weight: weight + (op === "hover" && i.overlay ? 5 : 0),
          repeat:
            i.component === "表格" && tableEnds.get(i.label) === i.id
              ? 0
              : repeat,
          first: b.first,
          entry: [op, i.id, i.group, i.label].join(" "),
        },
      ];
    })
    .sort(
      (a, b) =>
        b.overlay - a.overlay ||
        Number(a.repeat > 0) - Number(b.repeat > 0) ||
        b.first - a.first ||
        b.weight - a.weight ||
        a.repeat - b.repeat,
    );
}
export function queue(plan: Exploration, view: View, native = false) {
  return candidates(plan, view, native).map((n) => n.entry);
}
export function coverage(plan: Exploration) {
  const map = new Map<string, Branch[]>();
  for (const b of plan.branches) {
    if (!map.has(b.group)) map.set(b.group, []);
    map.get(b.group)!.push(b);
  }
  return [...map].map(([name, rows]) => {
    const count = rows.filter((b) => b.action || b.hover).length;
    const verified = rows.filter((b) => b.checked).length;
    return {
      name,
      count,
      verified,
      total: rows.length,
      percent: Math.round((count * 100) / rows.length),
      lines: rows.map((b) =>
        [
          outcome(b),
          b.role,
          b.label,
          "发现 #" + b.first,
          b.hover && "悬停 #" + b.hover,
          b.action && "操作 #" + b.action,
          b.checked && "核验 #" + b.checked,
          b.reason || (!b.action && !b.hover && b.blocked),
        ]
          .filter(Boolean)
          .join(" · "),
      ),
    };
  });
}
