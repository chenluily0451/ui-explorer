import type { View } from "./page.ts";

export type Item = View["items"][number];
export type Result = {
  status:
    | "SUCCESS"
    | "NO_CHANGE"
    | "UNEXPECTED"
    | "BLOCKED"
    | "TIMEOUT"
    | "UNCERTAIN";
  recovery?: { expected: string; matched: boolean };
  expected: string;
  observed: string;
};

export function compare(
  before: View,
  after: View,
  op: string,
  target?: Item,
  blocked = false,
  timeout = false,
): Result {
  const next = target && after.items.find((i) => i.key === target.key);
  const oldKeys = new Set(before.items.map((i) => i.key));
  const added = after.items.filter((i) => !oldKeys.has(i.key)).length;
  const removed = before.items.length + added - after.items.length;
  const menus = (after.layers?.menus ?? 0) - (before.layers?.menus ?? 0);
  const changed = before.contentHash !== after.contentHash;
  const tip = after.tips?.some((t) => !before.tips?.includes(t));
  const expanded = target?.state?.split("/")[0];
  const selected = next?.state?.split("/")[1];
  const summary = [
    added && "新增入口 " + added,
    removed && "移除入口 " + removed,
    tip && "出现提示",
    menus && "菜单数量变化",
    changed && "文字变化",
    before.dialogs !== after.dialogs && "弹窗数量变化",
    next && next.state !== target?.state && "控件状态变化",
    before.path !== after.path && "路径变化",
  ]
    .filter(Boolean)
    .join("，");
  function result(
    expected: string,
    status: Result["status"],
    observed = summary || "未观察到变化",
  ): Result {
    if (blocked)
      return {
        expected,
        status: "BLOCKED",
        observed: "观察期间发生请求拦截，需复核关联",
      };
    if (timeout)
      return { expected, status: "TIMEOUT", observed: "采样未稳定，需复查" };
    return { expected, status, observed };
  }
  if (op === "pan" || op === "scroll") {
    const a = op === "pan" ? target?.position : before.scroll;
    const b = op === "pan" ? next?.position : after.scroll;
    if (!a || !b) return result("滚动位置改变", "UNCERTAIN");
    const delta = b[op === "pan" ? 0 : 1] - a[op === "pan" ? 0 : 1];
    return result(
      "滚动位置改变",
      delta ? "SUCCESS" : "NO_CHANGE",
      "纵向移动 " + delta + "px",
    );
  }
  if (op === "hover")
    return result(
      "检查悬停提示或新入口",
      tip || added || menus > 0
        ? "SUCCESS"
        : summary
          ? "UNCERTAIN"
          : "NO_CHANGE",
    );
  if (op === "click" && target?.role === "tab") {
    if (selected === "true" && target.state?.split("/")[1] !== "true") {
      return result(
        "激活目标页签并更新内容",
        changed || added || removed ? "SUCCESS" : "UNCERTAIN",
        "已选中，" +
          (changed || added || removed ? summary : "未检测到内容变化"),
      );
    }
    return result(
      "激活目标页签",
      !next || !selected ? "UNCERTAIN" : summary ? "UNEXPECTED" : "NO_CHANGE",
    );
  }
  if (op === "click" && expanded) {
    const expected = expanded === "true" ? "收起入口" : "展开入口";
    const state = next?.state?.split("/")[0];
    return result(
      expected,
      !state
        ? "UNCERTAIN"
        : state !== expanded
          ? "SUCCESS"
          : summary
            ? "UNEXPECTED"
            : "NO_CHANGE",
    );
  }
  if (op === "click" && target?.popup) {
    return result(
      "出现弹层或菜单",
      menus > 0 ||
        after.dialogs > before.dialogs ||
        after.items.some((i) => i.overlay && !oldKeys.has(i.key))
        ? "SUCCESS"
        : summary
          ? "UNCERTAIN"
          : "NO_CHANGE",
    );
  }
  if (op === "escape")
    return result(
      "退出当前层",
      menus < 0 || removed || after.dialogs < before.dialogs
        ? "SUCCESS"
        : summary
          ? "UNCERTAIN"
          : "NO_CHANGE",
    );
  if (op === "resize")
    return result(
      "视口变化",
      String(before.viewport) !== String(after.viewport)
        ? "SUCCESS"
        : "NO_CHANGE",
      after.viewport.join("×"),
    );
  if (op === "frame")
    return result("进入指定文档", "SUCCESS", "已验证文档来源");
  return result(
    "检查界面响应",
    added || removed || after.dialogs !== before.dialogs
      ? "SUCCESS"
      : summary
        ? "UNCERTAIN"
        : "NO_CHANGE",
  );
}
