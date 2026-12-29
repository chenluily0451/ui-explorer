import type { Frame, JSHandle, ElementHandle } from "playwright-core";

// Runs inside the verified frame. Keep only geometry, timing and state flags.
// No page globals, input values, labels or extra screenshots.
export function startMotion(target: Element | null) {
  const started = performance.now();
  const origin = [scrollX, scrollY, innerWidth, innerHeight];
  let frames = 0,
    elapsed = 0,
    raf = 0,
    stopped = false;
  const states: {
    state: string;
    ms: number;
    width: number;
    height: number;
    font: string;
  }[] = [];
  const changes: {
    index: number;
    x: number;
    y: number;
    kind: string;
    ms: number;
    amount: number;
  }[] = [];
  const visible = (e: Element, r: DOMRect) =>
    e.isConnected &&
    r.width > 0 &&
    r.height > 0 &&
    r.bottom > 0 &&
    r.right > 0 &&
    r.left < innerWidth &&
    r.top < innerHeight &&
    e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
  const items: {
    el: Element;
    rect: DOMRect;
    last: DOMRect;
    hidden: number;
    away: number;
    max: number;
    blink: boolean;
    jump: boolean;
  }[] = [];
  const candidates = document.querySelectorAll(
    "button,[role=button],[role=tab],[role=menuitem],input,select,[role=dialog],canvas,table,[role=grid],article,main",
  );
  for (const el of [target, ...Array.from(candidates).slice(0, 120)]) {
    if (!el || (items.length && el === target)) continue;
    const rect = el.getBoundingClientRect();
    if (!visible(el, rect)) continue;
    items.push({
      el,
      rect,
      last: rect,
      hidden: -1,
      away: -1,
      max: 0,
      blink: false,
      jump: false,
    });
    if (items.length >= 24) break;
  }
  // A press can start and end between animation frames. Observe the existing
  // events without creating user input or holding the button down.
  function observeState() {
    if (!target || states.length >= 12 || stopped) return;
    const el = target,
      r = el.getBoundingClientRect(),
      shown = visible(el, r);

    const style = getComputedStyle(el);
    const state = !shown
      ? "不可见"
      : [
          el.matches(":scope:hover") && "悬停",
          el.matches(":scope:active") && "按下",
          el.matches(":focus") && "焦点",
          el.matches(":disabled,[aria-disabled=true]") && "禁用",
          el.matches("[aria-busy=true],.ant-btn-loading,.is-loading") && "加载",
          el.matches("[aria-expanded=true]") && "展开",
          el.matches("[aria-selected=true],[aria-pressed=true]") && "选中",
        ]
          .filter(Boolean)
          .join("+") || "默认";
    const last = states.at(-1);
    if (last?.state !== state)
      states.push({
        state,
        ms: Math.round(performance.now() - started),
        width: Math.round(r.width),
        height: Math.round(r.height),
        font: style.fontSize,
      });
    else if (!el.getAnimations().some((a) => a.playState === "running")) {
      last.width = Math.round(r.width);
      last.height = Math.round(r.height);
      last.font = style.fontSize;
    }
  }
  const sample = () => {
    elapsed = Math.round(performance.now() - started);
    frames++;
    if (
      origin[0] !== scrollX ||
      origin[1] !== scrollY ||
      origin[2] !== innerWidth ||
      origin[3] !== innerHeight
    ) {
      dispose();
      return;
    }
    for (const [index, it] of items.entries()) {
      const { el, rect } = it;
      const r = el.getBoundingClientRect();
      const shown = visible(el, r);
      if (el === target) observeState();
      if (!shown) {
        if (it.hidden < 0) it.hidden = elapsed;
        continue;
      }
      const animated = el
        .getAnimations()
        .some((a) => a.playState === "running");
      if (it.hidden >= 0) {
        const duration = elapsed - it.hidden;
        if (!animated && !it.blink && duration >= 16 && duration <= 600) {
          changes.push({
            index,
            x: Math.round(rect.x),
            y: Math.round(rect.y),
            kind: "消失后重现",
            ms: it.hidden,
            amount: duration,
          });
          it.blink = true;
        }
        it.hidden = -1;
      }
      const dist = (base: DOMRect) =>
        Math.max(Math.abs(r.left - base.left), Math.abs(r.top - base.top));
      // A stable layout change (e.g. expanding an accordion) is not a jump back.
      if (!animated && dist(it.last) >= 8 && it.away < 0 && dist(rect) >= 8)
        it.away = elapsed;
      if (it.away >= 0) {
        it.max = Math.max(it.max, Math.round(dist(rect)));
        if (dist(rect) <= 2) {
          if (!animated && !it.jump && elapsed - it.away <= 1200) {
            changes.push({
              index,
              x: Math.round(rect.x),
              y: Math.round(rect.y),
              kind: "位移后复位",
              ms: it.away,
              amount: it.max,
            });
            it.jump = true;
          }
          it.away = -1;
          it.max = 0;
        }
      }
      it.last = r;
    }
  };
  function dispose() {
    if (stopped) return;
    stopped = true;
    cancelAnimationFrame(raf);
    clearTimeout(timer);
    target?.removeEventListener("pointerdown", observeState, true);
    target?.removeEventListener("pointerup", observeState, true);
  }
  const timer = window.setTimeout(dispose, 4000);
  target?.addEventListener("pointerdown", observeState, {
    capture: true,
    passive: true,
    once: true,
  });
  target?.addEventListener("pointerup", observeState, {
    capture: true,
    passive: true,
    once: true,
  });
  function tick() {
    if (stopped) return;
    sample();
    if (!stopped && elapsed < 4000 && frames < 240)
      raf = requestAnimationFrame(tick);
    else dispose();
  }
  tick();
  return () => {
    if (!stopped) observeState();
    dispose();
    return {
      frames,
      elapsed,
      states,
      changes: changes.slice(0, 5),
      tracked: items.length,
      target: !!target && items[0]?.el === target,
    };
  };
}

export type Motion = ReturnType<ReturnType<typeof startMotion>>;
export class MotionCapture {
  handle?: JSHandle<ReturnType<typeof startMotion>>;
  async start(frame: Frame, target: ElementHandle<Element> | null) {
    await this.finish();
    this.handle = await frame
      .evaluateHandle(startMotion, target)
      .catch(() => undefined);
  }
  async finish() {
    const handle = this.handle;
    this.handle = undefined;
    if (!handle) return;
    try {
      return await handle.evaluate((stop) => stop()).catch(() => undefined);
    } finally {
      await handle.dispose().catch(() => {});
    }
  }
}
