import type { HoverPath } from "./frames.ts";
import type { Motion } from "./motion.ts";
import type { View } from "./page.ts";
import type { Item } from "./transition.ts";

export type Interaction = {
  summary: string;
  warnings: string[];
  path?: HoverPath;
  motion?: Motion;
};
const layers = { dialogs: "弹窗", menus: "菜单", masks: "遮罩", tips: "提示" };
export function interactionReview(
  before: View | undefined,
  after: View,
  op?: string,
  target?: Item,
  path?: HoverPath,
  motion?: Motion,
  uncertain = false,
): Interaction | undefined {
  if (
    !before ||
    !op ||
    !["hover", "click", "escape"].includes(op) ||
    before.path !== after.path ||
    before.routeHash !== after.routeHash
  )
    return;
  const notes: string[] = [],
    warnings: string[] = [];
  const a = before.layers,
    b = after.layers;
  if (a && b) {
    for (const key of Object.keys(layers) as (keyof typeof layers)[]) {
      if (a[key] !== b[key])
        notes.push(layers[key] + " " + a[key] + " → " + b[key]);
    }
    const open = a.dialogs + a.menus;
    const remaining = b.dialogs + b.menus;
    if (
      !uncertain &&
      ((a.dialogs && !b.dialogs) || (open && !remaining)) &&
      b.masks
    )
      warnings.push("浮层关闭后仍有可拦截点击的遮罩");
    if (
      !uncertain &&
      op === "escape" &&
      open &&
      remaining >= open &&
      b.tips >= a.tips
    )
      warnings.push("Esc 后浮层数量未减少，复核当前层能否关闭");
    if (!uncertain && op === "escape" && open - remaining > 1)
      warnings.push("一次 Esc 关闭了多层，核对是否误关上层");
    if (!uncertain && op === "click" && target?.popup && target.key) {
      const current = after.items.find((i) => i.key === target.key);
      if (
        current?.state.startsWith("true/") &&
        !remaining &&
        !after.items.some((i) => i.overlay)
      )
        warnings.push("入口标记为已展开，但未检测到可见弹窗或菜单");
    }
  }
  if (path) {
    notes.push(
      path.segments > 1
        ? "移动 " + path.distance + " px，共 " + path.segments + " 段"
        : "直接悬停",
    );
    if (path.lostAt)
      warnings.push(
        "悬停目标在第 " + path.lostAt + "/" + path.segments + " 段消失",
      );
    else if (!path.reached)
      warnings.push("鼠标到达后未命中目标，复核遮挡或位移");
    else if (
      target?.key &&
      !after.items.some((i) => i.key === target.key) &&
      target.overlay
    )
      warnings.push("悬停后菜单项不再可见，复核是否提前收起");
  }
  if (motion) {
    const states = motion.states;
    const valid = states.filter((s) => s.state !== "不可见");
    if (states.length)
      notes.push(
        states.map((s) => s.state + " " + s.width + "×" + s.height).join(" → "),
      );
    if (valid.length > 1) {
      const base = valid[0];
      const delta = Math.max(
        ...valid.map((s) =>
          Math.max(
            Math.abs(s.width - base.width),
            Math.abs(s.height - base.height),
          ),
        ),
      );
      if (delta >= 4)
        warnings.push("同一控件切换状态时宽高变化最多 " + delta + " px");
      if (valid.some((s) => s.font !== base.font))
        warnings.push(
          "同一控件切换状态时字号变化 " +
            [...new Set(valid.map((s) => s.font))].join(" → "),
        );
    }
    for (const c of motion.changes) {
      const where =
        motion.target && c.index === 0
          ? "当前控件"
          : "视口坐标 (" + c.x + ", " + c.y + ") 的元素";
      warnings.push(
        where +
          "在 " +
          c.ms +
          " ms 时" +
          c.kind +
          "（" +
          c.amount +
          (c.kind === "消失后重现" ? " ms" : " px") +
          "）",
      );
    }
    notes.push("采样 " + motion.frames + " 帧 / " + motion.elapsed + " ms");
  }
  if (!notes.length && !warnings.length) return;
  if (uncertain) notes.push("存在拦截或采样未稳定，需复查");
  return { summary: notes.join(" · "), warnings, path, motion };
}
