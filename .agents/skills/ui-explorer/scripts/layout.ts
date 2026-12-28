import type { View } from "./page.ts";
import type { Run, Step } from "./report.ts";

export const isLayoutSignal = (s: string) =>
  /^(视觉待核 · |控件中心被遮挡|弹窗超出|文字疑似|页面横向|分页控件疑似|图片加载失败|外层遮挡或裁切|CSS ·)/.test(
    s,
  );

export function visualSignals(view?: View) {
  return (
    view?.visual?.findings.map(
      (f) => "视觉待核 · " + f.kind + " · " + f.target + " · " + f.detail,
    ) ?? []
  );
}

// Compare observed signals only across a real resize of the same document.
// A missing signal can be below the fold. Never label it as a fix.
export function compareLayout(
  before: View | undefined,
  after: View,
  op?: string,
) {
  if (
    op !== "resize" ||
    !before ||
    before.path !== after.path ||
    before.routeHash !== after.routeHash ||
    before.dialogs !== after.dialogs ||
    String(before.viewport) === String(after.viewport)
  )
    return;
  const signals = (v: View) =>
    new Set([...v.issues, ...visualSignals(v)].filter(isLayoutSignal));
  const a = signals(before),
    b = signals(after);
  return {
    from: before.viewport.join("×"),
    to: after.viewport.join("×"),
    added: [...b].filter((x) => !a.has(x)),
    absent: [...a].filter((x) => !b.has(x)),
  };
}

export function viewportPlan(
  run: Run,
  budget: { stepsLeft: number; secondsLeft: number; shotsLeft: number },
) {
  if (
    !run.deep ||
    run.native ||
    run.attached ||
    run.needsRescan ||
    run.scopes?.length ||
    !run.last ||
    run.last.dialogs ||
    run.last.loading ||
    run.last.animating ||
    run.last.items.some((i) => i.overlay) ||
    budget.stepsLeft < 2 ||
    budget.secondsLeft < 15 ||
    budget.shotsLeft < 1
  )
    return;
  const [width, height] = run.last.viewport;
  if ([width, height].some((v) => v < 240 || v > 3840)) return;
  const seen = new Set(
    run.steps
      .filter((s) => !s.frame && !s.stability?.timeout)
      .map((s) => s.screen.split("×")[0]),
  );
  const targets = [
    [390, 844],
    [768, 1024],
    [1366, 860],
  ]
    .filter(([w]) => !seen.has(String(w)))
    .slice(
      0,
      Math.min(
        budget.stepsLeft - 1,
        budget.shotsLeft,
        Math.floor(budget.secondsLeft / 7) - 1,
      ),
    );
  if (!targets.length) return;
  return {
    targets,
    restore: [width, height],
    instruction:
      "主路径核验后，按需逐次 ui_resize，复查新增信号，最后恢复原尺寸。",
  };
}

export function layoutSummary(steps: Step[]) {
  const screens = new Map<string, Set<string>>();
  const signals = new Set<string>();
  for (const s of steps) {
    const key = (s.frame ? "iframe " + s.frame + " · " : "") + s.screen;
    if (!screens.has(key)) screens.set(key, new Set());
    for (const a of s.alerts.filter(isLayoutSignal)) {
      screens.get(key)!.add(a);
      signals.add(a);
    }
  }
  return {
    screens: [...screens].map(([screen, rows]) => ({
      screen,
      candidates: rows.size,
    })),
    candidates: signals.size,
    comparisons: steps.filter((s) => s.layoutChange).length,
  };
}
