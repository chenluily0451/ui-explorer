import type { Page, Frame, ElementHandle } from "playwright-core";
import { inspect, type View } from "./page.ts";
import type { Session } from "./browser.ts";

export type FrameScope = { index: number; origin: string };
type Owner = ElementHandle<HTMLIFrameElement>;

export function frameScope(index: string, origin: string): FrameScope {
  const url = URL.parse(origin);
  if (
    !/^(0|[1-9]\d{0,3})$/.test(index) ||
    !url ||
    !/^https?:$/.test(url.protocol) ||
    url.origin !== origin
  )
    throw Error(
      "Use frame RUN INDEX https://host[:port] with an exact HTTP(S) origin",
    );
  return { index: Number(index), origin };
}

// Connect only to the tab created by this run. CDP can see out-of-process
// frames without weakening Chrome's same-origin policy.
async function withFrame<T>(
  s: Session,
  attached: Page | undefined,
  run: (page: Page, frame: Frame, owners: Owner[]) => Promise<T>,
) {
  async function resolvePage(page: Page) {
    let frame = page.mainFrame();
    const owners: Owner[] = [];
    let expected = s.origin;
    for (const scope of s.scopes ?? []) {
      if (
        !(await frame.evaluate(
          (o) => location.origin === o && self.origin === o,
          expected,
        ))
      )
        throw Error("Outside test origin");
      const owner = (await frame.$$("css:light=iframe"))[scope.index] as
        Owner | undefined;
      if (!owner)
        throw Error("Missing iframe. Return to frame top and scan again.");
      const child = await owner.contentFrame();
      if (!child || URL.parse(child.url())?.origin !== scope.origin)
        throw Error(
          "Unexpected iframe origin. Return to frame top and verify the source.",
        );
      owners.push(owner);
      frame = child;
      expected = scope.origin;
    }
    if (
      !(await frame.evaluate(
        (o) => location.origin === o && self.origin === o,
        expected,
      ))
    )
      throw Error("Outside frame scope");
    return await run(page, frame, owners);
  }
  if (attached) return resolvePage(attached);
  const { chromium } = await import("playwright-core");
  const browser = await chromium.connectOverCDP(s.ws, { timeout: 5000 });
  try {
    for (const context of browser.contexts())
      for (const page of context.pages()) {
        const client = await context.newCDPSession(page);
        const { targetInfo } = await client
          .send("Target.getTargetInfo")
          .finally(() => client.detach());
        if (targetInfo.targetId !== s.tab) continue;
        return await resolvePage(page);
      }
    throw Error("Shared tab mismatch");
  } finally {
    // For connectOverCDP, close disconnects only this short-lived client.
    await browser.close();
  }
}

type Point = { x: number; y: number; covered: boolean };
// Project the child's CSS pixels through the actual iframe borders. Refuse
// unsupported transforms instead of guessing where a pointer would land.
async function project(owners: Owner[], points: Point[], focus = false) {
  for (const owner of [...owners].reverse()) {
    points = await owner.evaluate(
      (el, { points, focus }) => {
        if (
          !el.isConnected ||
          !el.checkVisibility({
            checkOpacity: true,
            checkVisibilityCSS: true,
          }) ||
          (focus && document.activeElement !== el)
        )
          throw Error("Hidden, stale or unfocused iframe");
        for (let p: HTMLElement | null = el; p; p = p.parentElement) {
          const s = getComputedStyle(p);
          if (
            (s.transform !== "none" &&
              !/^matrix\(1, 0, 0, 1, /.test(s.transform)) ||
            s.rotate !== "none" ||
            s.scale !== "none" ||
            Number(s.zoom) !== 1
          )
            throw Error("Unsupported iframe transform");
        }
        const r = el.getBoundingClientRect(),
          style = getComputedStyle(el);
        return points.map((pt) => {
          const x = Math.floor(
            r.left + el.clientLeft + parseFloat(style.paddingLeft) + pt.x,
          );
          const y = Math.floor(
            r.top + el.clientTop + parseFloat(style.paddingTop) + pt.y,
          );
          return {
            x,
            y,
            covered: pt.covered || document.elementFromPoint(x, y) !== el,
          };
        });
      },
      { points, focus },
    );
  }
  return points;
}
function expression(s: Session, ref = "", focus = false) {
  const path = s.scopes ?? [];
  return (
    "(" +
    inspect +
    ")(" +
    JSON.stringify(path.at(-1)?.origin ?? s.origin) +
    "," +
    JSON.stringify(ref) +
    "," +
    JSON.stringify(path.map((x) => x.index).join(".") || "top") +
    "," +
    focus +
    ")"
  );
}
export async function scanFrame(s: Session, attached?: Page): Promise<View> {
  return withFrame(s, attached, async (_page, frame, owners) => {
    const view = await frame.evaluate<View>(expression(s));
    const projected = await project(owners, view.items);
    for (const [i, item] of view.items.entries()) {
      if (projected[i].covered && !item.covered && !item.blocked)
        view.issues.push("外层遮挡或裁切 · " + item.label);
      Object.assign(item, projected[i]);
    }
    view.issues = [...new Set(view.issues)].slice(0, 30);
    return view;
  });
}
export async function actFrame(
  s: Session,
  op: string,
  ref: string,
  text: string,
  attached?: Page,
) {
  return withFrame(s, attached, async (page, frame, owners) => {
    async function resolve(focus = false) {
      const item = await frame.evaluate<Point>(expression(s, ref, focus));
      const [point] = await project(owners, [item], focus);
      if (
        point.covered ||
        !Number.isFinite(point.x) ||
        !Number.isFinite(point.y)
      )
        throw Error("Iframe control covered or clipped");
      return point;
    }
    if (op === "scroll") {
      await frame.evaluate(
        (o) => {
          if (self.origin !== o.origin) throw Error("Unexpected origin");
          window.scrollBy(0, o.delta);
        },
        { origin: s.scopes?.at(-1)?.origin ?? s.origin, delta: Number(ref) },
      );
      return;
    }
    if (op === "escape") {
      await project(owners, [], true);
      await page.keyboard.press("Escape");
      return;
    }
    const { x, y } = await resolve();
    await page.mouse.move(x, y);
    if (op === "hover") return;
    const next = await resolve();
    if (next.x !== x || next.y !== y)
      throw Error("Control moved after hover. Scan again.");
    await page.mouse.click(x, y);
    if (op === "type") {
      await resolve(true);
      await page.keyboard.insertText(text);
    }
  });
}
