import type { MotionCapture } from "./motion.ts";
import { DashboardGate, fieldAction, isFormOp } from "./forms.ts";
import type { Page, Frame, ElementHandle } from "playwright-core";
import { inspectSource, type View } from "./page.ts";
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

// Resolve the frame chain on the worker's verified tab for every operation.
async function withFrame<T>(
  s: Session,
  page: Page,
  run: (page: Page, frame: Frame, owners: Owner[]) => Promise<T>,
) {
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
function expression(
  s: Session,
  ref = "",
  focus = false,
  scroll = 0,
  operation = "",
  element = false,
) {
  const path = s.scopes ?? [];
  return (
    "(" +
    inspectSource +
    ")(" +
    JSON.stringify(path.at(-1)?.origin ?? s.origin) +
    "," +
    JSON.stringify(ref) +
    "," +
    JSON.stringify(path.map((x) => x.index).join(".") || "top") +
    "," +
    focus +
    "," +
    !!s.deep +
    "," +
    scroll +
    ",'',undefined," +
    JSON.stringify(operation) +
    "," +
    element +
    ")"
  );
}
export async function scanFrame(s: Session, attached: Page): Promise<View> {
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
export type PointerTrack = { last?: { x: number; y: number; frame: Frame } };
export type HoverPath = {
  segments: number;
  distance: number;
  lostAt?: number;
  reached: boolean;
};

export async function actFrame(
  s: Session,
  op: string,
  ref: string,
  text: string,
  attached: Page,
  gate: DashboardGate,
  motion?: MotionCapture,
  pointer: PointerTrack = {},
) {
  return withFrame(s, attached, async (page, frame, owners) => {
    const previous = pointer.last;
    delete pointer.last;
    async function resolve(focus = false) {
      const item = await frame.evaluate<Point>(
        expression(s, ref, focus, 0, op),
      );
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
      await motion?.start(frame, null);
      await page.keyboard.press("Escape");
      return;
    }
    if (isFormOp(op) && (s.deep || s.native))
      throw Error("Unsupported form operation");
    if (op === "verify-created") return gate.verify(frame);
    const { x, y } = await resolve();
    const form = isFormOp(op);
    if (motion && (op === "hover" || op === "click")) {
      const handle = await frame.evaluateHandle(
        expression(s, ref, false, 0, op, true),
      );
      try {
        const el = handle.asElement() as ElementHandle<Element> | null;
        if (!el) throw Error("Stale control");
        await motion.start(frame, el);
        if (op === "hover") {
          // Interpolate only between verified consecutive hovers on the main document.
          // Never interpolate across frame boundaries or replay a click.
          const source =
            previous?.frame === frame &&
            !owners.length &&
            (await frame.evaluate(
              ({ x, y }) =>
                document.elementFromPoint(x, y)?.matches(":scope:hover"),
              { x: previous.x, y: previous.y },
            ))
              ? { x: previous.x, y: previous.y }
              : undefined;
          const distance = source
            ? Math.round(Math.hypot(x - source.x, y - source.y))
            : 0;
          const segments = Math.max(1, Math.min(18, Math.ceil(distance / 12)));
          const path: HoverPath = { segments, distance, reached: false };
          for (let i = 1; i <= segments; i++) {
            const px = source
              ? Math.round(source.x + ((x - source.x) * i) / segments)
              : x;
            const py = source
              ? Math.round(source.y + ((y - source.y) * i) / segments)
              : y;
            if (
              segments > 1 &&
              !(await frame.evaluate(
                ({ px, py, origin }) => {
                  const hit = document.elementFromPoint(px, py);
                  return (
                    self.origin === origin &&
                    !!hit &&
                    !hit.closest("iframe,object,embed")
                  );
                },
                { px, py, origin: s.origin },
              ))
            )
              throw Error("Hover path outside verified document");
            await page.mouse.move(px, py);
            if (segments > 1)
              await new Promise((resolve) => setTimeout(resolve, 16));
            const visible = await el.evaluate(
              (node) =>
                node.isConnected &&
                node.getClientRects().length > 0 &&
                node.checkVisibility({
                  checkOpacity: true,
                  checkVisibilityCSS: true,
                }),
            );
            if (!visible) {
              path.lostAt = i;
              break;
            }
            if (i === segments)
              path.reached = await el.evaluate(
                (node, { px, py, child }) => {
                  if (child) return node.matches(":scope:hover");
                  return node.contains(document.elementFromPoint(px, py));
                },
                { px, py, child: !!owners.length },
              );
          }
          if (path.reached) pointer.last = { x, y, frame };
          return { path };
        }
      } finally {
        await handle.dispose();
      }
    }
    if (op !== "expect" && op !== "preflight") await page.mouse.move(x, y);
    if (op === "hover") return;
    if (op === "pan") {
      await frame.evaluate(expression(s, ref, false, Number(text)));
      return;
    }
    const next = await resolve();
    if (next.x !== x || next.y !== y)
      throw Error("Control moved after hover. Scan again.");
    if (form && op !== "open-form") {
      const handle = await frame.evaluateHandle(
        expression(s, ref, false, 0, op, true),
      );
      const target = handle.asElement() as ElementHandle<HTMLElement> | null;
      if (!target) {
        await handle.dispose();
        throw Error("Stale form control");
      }
      let keep = false;
      try {
        if (op === "preflight" || op === "submit-create") {
          const result = await gate.check(
            frame,
            target,
            op === "submit-create",
          );
          keep = op === "preflight";
          if (!keep) await page.mouse.click(x, y);
          return result;
        }
        return await fieldAction(target, op, text, () =>
          page.mouse.click(x, y),
        );
      } finally {
        if (!keep) await handle.dispose().catch(() => {});
      }
    }
    await page.mouse.click(x, y);
    if (op === "type") {
      await resolve(true);
      await page.keyboard.insertText(text);
    }
  });
}

// Only query generated ordinal paths within the frame that was just inspected.
// CDP line numbers refer to the stylesheets delivered to the browser.
export async function cssEvidence(s: Session, view: View, attached: Page) {
  const targets = view.layout.slice(0, 5);
  if (!targets.length) return [];
  const fallback = targets.map((t) => t.kind + " · " + t.detail);
  try {
    return await withFrame(s, attached, async (page, frame) => {
      const cdp = await page
        .context()
        .newCDPSession(frame === page.mainFrame() ? page : frame);
      try {
        const sheets = new Map<string, string>();
        cdp.on("CSS.styleSheetAdded", ({ header: h }) => {
          const file = URL.parse(h.sourceURL)?.pathname.split("/").pop();
          sheets.set(
            h.styleSheetId,
            h.isInline ? "内嵌样式" : file?.slice(-90) || "动态样式",
          );
        });
        await cdp.send("DOM.enable");
        await cdp.send("CSS.enable");
        const { root } = await cdp.send("DOM.getDocument", { depth: 0 });
        const output = [...fallback];
        for (const [i, t] of targets.entries()) {
          if (!/^html(>:nth-child\(\d+\)){1,32}$/.test(t.selector)) continue;
          const { nodeId } = await cdp.send("DOM.querySelector", {
            nodeId: root.nodeId,
            selector: t.selector,
          });
          if (!nodeId) continue;
          const { matchedCSSRules = [], inlineStyle } = await cdp.send(
            "CSS.getMatchedStylesForNode",
            { nodeId },
          );
          const rules: string[] = [];
          function values(style: NonNullable<typeof inlineStyle>) {
            return style.cssProperties
              .filter(
                (p) =>
                  !p.disabled &&
                  !p.implicit &&
                  !!p.range &&
                  p.parsedOk !== false &&
                  /^(?:width|max-width|min-width|height|min-height|max-height|gap|row-gap|column-gap|margin(?:-\w+)?|padding(?:-\w+)?|align-items|align-self|font-size|font-family|font-weight|color|background-color|text-align|overflow(?:-x|-y)?|white-space|position|z-index|left|right|inset|transform)$/.test(
                    p.name,
                  ) &&
                  !/(?:url\(|[{}])/i.test(p.value),
              )
              .map((p) => p.name + ":" + p.value.slice(0, 50))
              .slice(0, 6)
              .join("; ");
          }
          if (inlineStyle && values(inlineStyle))
            rules.push("行内样式 " + values(inlineStyle));
          for (const { rule } of matchedCSSRules.reverse()) {
            const range =
              rule.selectorList.selectors[0]?.range ?? rule.style.range;
            const v = values(rule.style);
            if (
              !range ||
              !v ||
              !rule.styleSheetId ||
              rule.origin === "user-agent" ||
              rule.media?.some((m) => m.mediaList?.every((x) => !x.active))
            )
              continue;
            rules.push(
              (sheets.get(rule.styleSheetId) || "动态样式") +
                ":" +
                (range.startLine + 1) +
                " " +
                rule.selectorList.text.slice(0, 72) +
                " { " +
                v +
                " }",
            );
            if (rules.length >= 3) break;
          }
          if (rules.length) output[i] += " · 匹配 " + rules.join(" / ");
        }
        return output;
      } finally {
        await cdp.detach().catch(() => {});
      }
    });
  } catch {
    return fallback;
  }
}
