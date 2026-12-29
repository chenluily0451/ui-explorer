import { setTimeout as wait } from "node:timers/promises";
import type { View } from "./page.ts";
import type { Observation } from "./signals.ts";

export type Sample = {
  view: View;
  observation: Observation;
  styles?: string[];
};
export type Stability = {
  elapsed: number;
  samples: number;
  timeout: boolean;
  reason?: string;
  // Count DOM observations while a Fetch/XHR is actually pending.
  pendingSamples?: number;
  loadingSamples?: number;
  transientLayout?: string[];
};

// Ignore changing counters, long-lived animations and subpixel movement.
function signature(v: View) {
  return JSON.stringify([
    v.path,
    v.routeHash,
    v.dialogs,
    v.layers,
    v.viewport,
    v.scroll,
    v.tips,
    v.items.map((i) => [
      i.key ?? i.role,
      i.state,
      i.checked,
      i.selected,
      i.valueState,
      i.position?.[0],
      i.covered,
      Math.round(i.x / 4),
      Math.round(i.y / 4),
    ]),
  ]);
}
export async function settle(
  read: () => Promise<Sample>,
  before?: View,
  op?: string,
  clock = {
    now: Date.now,
    sleep: async (ms: number) => {
      await wait(ms);
    },
  },
) {
  const start = clock.now();
  let limit = before ? 3000 : 15000;
  const original = before && signature(before);
  let previous: string | undefined;
  let quietSince = start;
  // Keep only repeated transient measurements, never intermediate screenshots
  // or page text. Distinguish them from the final screenshot.
  const measurements = (v?: View) =>
    new Set(
      v?.visual?.findings.map((f) => [f.kind, f.target, f.detail].join(" · ")),
    );
  const baseline = measurements(before);
  const during = new Map<string, number>();
  let pendingSamples = 0,
    loadingSamples = 0;
  for (let samples = 1; ; samples++) {
    await clock.sleep(samples === 1 ? 150 : 120);
    const sample = await read();
    const { view, observation } = sample;
    const now = clock.now(),
      elapsed = now - start;
    const current = signature(view);
    if (observation.pending) {
      pendingSamples++;
      if (view.visual?.states?.loading) loadingSamples++;
      for (const key of measurements(view)) {
        if (baseline.has(key) || (!during.has(key) && during.size >= 30))
          continue;
        during.set(key, (during.get(key) ?? 0) + 1);
      }
    }
    const loading = view.loading || observation.pending;
    if (loading) limit = Math.max(limit, 8000);
    const busy = loading || view.animating;
    if (busy || previous !== current) quietSince = now;
    previous = current;
    // A click can schedule a delayed popover even before a loading indicator exists.
    const grace = op === "click" && current === original ? 850 : 450;
    const done = !busy && now - quietSince >= 300 && elapsed >= grace;
    if (done || elapsed >= limit) {
      const reason = done
        ? undefined
        : loading
          ? "仍有加载标记或请求"
          : view.animating
            ? "动画未结束"
            : "界面仍在变化";
      const final = measurements(view);
      const transientLayout = [...during]
        .filter(([key, count]) => count >= 2 && !final.has(key))
        .slice(0, 3)
        .map(([key]) => key);
      return {
        sample,
        stability: {
          elapsed,
          samples,
          timeout: !done,
          reason,
          pendingSamples,
          loadingSamples,
          ...(transientLayout.length ? { transientLayout } : {}),
        },
      };
    }
  }
}
