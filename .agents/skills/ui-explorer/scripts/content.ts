// Serialized into the inspected document. Return measurements and flags only,
// never the underlying cell values, error messages or response payloads.
export function contentAudit(
  candidates: NodeListOf<HTMLElement>,
  visible: (el: Element) => boolean,
  clip: (el: HTMLElement) => {
    left: number;
    top: number;
    right: number;
    bottom: number;
  },
  explain: (el: Element, kind: string) => void,
  flag: (el: HTMLElement, type: string, kind: string, detail: string) => void,
) {
  const states = {
    loading: false,
    error: false,
    empty: false,
    technicalError: false,
    zeroTimeout: false,
    retry: "未发现",
    zeros: 0,
    largeNumbers: 0,
    longTexts: 0,
    invalid: 0,
  };
  const modal = [
    ...document.querySelectorAll("dialog[open],[aria-modal=true]"),
  ].find(visible);
  const popup =
    "[role=menu],[role=listbox],[role=tooltip],.ant-dropdown-menu,.ant-select-dropdown,.el-select-dropdown,[popover]:popover-open";
  const interactive =
    "button,[role=button],[role=menuitem],[role=option],[role=tab],a[href]";
  const hidden =
    "[aria-hidden=true],[inert],template,pre,code,[contenteditable=true]";
  const busy =
    "[aria-busy=true],.ant-spin-spinning,.el-loading-mask,[role=progressbar]:not([aria-valuenow]),.skeleton,.ant-skeleton,.el-skeleton,.spinner";
  function inView(el: HTMLElement) {
    if (!(el instanceof HTMLElement) || !visible(el) || el.closest(hidden))
      return false;
    const area = clip(el);
    return area.right - area.left > 1 && area.bottom - area.top > 1;
  }
  states.loading = [...document.querySelectorAll<HTMLElement>(busy)]
    .slice(0, 100)
    .some(inView);
  for (const el of [...document.querySelectorAll<HTMLElement>(popup)].slice(
    0,
    80,
  )) {
    if (!(el instanceof HTMLElement) || !inView(el)) continue;
    const r = el.getBoundingClientRect();
    const viewportLoss = Math.max(
      0,
      -r.top,
      -r.left,
      r.right - innerWidth,
      r.bottom - innerHeight,
    );
    if (
      viewportLoss >= 4 &&
      /absolute|fixed/.test(getComputedStyle(el).position)
    ) {
      flag(
        el,
        "菜单或提示",
        "浮层越界",
        "超出视口约 " + Math.round(viewportLoss) + " px",
      );
      continue;
    }
    // A scrolling menu is reachable. Look for non-scrollable clipping only.
    for (
      let p = el.parentElement;
      p && p !== document.body;
      p = p.parentElement
    ) {
      const s = getComputedStyle(p);
      if (/auto|scroll/.test(s.overflow)) break;
      const b = p.getBoundingClientRect();
      const loss = Math.max(
        /hidden|clip/.test(s.overflowY)
          ? Math.max(b.top - r.top, r.bottom - b.bottom)
          : 0,
        /hidden|clip/.test(s.overflowX)
          ? Math.max(b.left - r.left, r.right - b.right)
          : 0,
      );
      if (loss < 4) continue;
      // Positioned descendants can escape an overflow ancestor. Confirm that
      // the portion outside the parent really does not receive pointer hits.
      const x =
        r.left < b.left - 3
          ? r.left + 2
          : r.right > b.right + 3
            ? r.right - 2
            : r.left + r.width / 2;
      const y =
        r.top < b.top - 3
          ? r.top + 2
          : r.bottom > b.bottom + 3
            ? r.bottom - 2
            : r.top + r.height / 2;
      if (!el.contains(document.elementFromPoint(x, y))) {
        flag(
          el,
          "菜单或提示",
          "浮层裁切",
          "不可滚动的父容器裁掉约 " + Math.round(loss) + " px",
        );
        explain(p, "裁切容器");
      }
      break;
    }
  }
  for (const el of [
    ...document.querySelectorAll<HTMLElement>(interactive),
  ].slice(0, 400)) {
    if (
      !(el instanceof HTMLElement) ||
      !inView(el) ||
      (modal && !modal.contains(el) && !el.closest(popup))
    )
      continue;
    const r = el.getBoundingClientRect(),
      area = clip(el);
    const x = r.left + r.width / 2,
      y = r.top + r.height / 2;
    const center = el.contains(document.elementFromPoint(x, y));
    const disabled = el.matches(":disabled,[aria-disabled=true]");
    const retry =
      /^(?:重新加载|重试|重新尝试|再试一次|重新查询|retry|try again|reload)$/i.test(
        (el.innerText || el.getAttribute("aria-label") || "").trim(),
      );
    if (retry && states.retry !== "中心可命中")
      states.retry = disabled ? "已禁用" : center ? "中心可命中" : "中心被遮挡";
    if (
      !center ||
      disabled ||
      r.width < 24 ||
      r.height < 16 ||
      area.right - area.left < r.width - 1 ||
      area.bottom - area.top < r.height - 1 ||
      el.closest(busy)
    )
      continue;
    // Two points on the same edge must hit the same outside layer.
    for (const [side, ax, ay, bx, by] of [
      ["左", 0.12, 0.35, 0.12, 0.65],
      ["右", 0.88, 0.35, 0.88, 0.65],
      ["上", 0.35, 0.15, 0.65, 0.15],
      ["下", 0.35, 0.85, 0.65, 0.85],
    ] as const) {
      const at = (u: number, v: number) =>
        document.elementFromPoint(r.left + u * r.width, r.top + v * r.height);
      const hit = at(ax, ay);
      if (
        !hit ||
        el.contains(hit) ||
        hit.contains(el) ||
        hit.closest(popup) ||
        hit !== at(bx, by)
      )
        continue;
      if (!/fixed|sticky|absolute/.test(getComputedStyle(hit).position))
        continue;
      flag(el, "控件", "局部遮挡", side + "侧两处被其他元素覆盖，中心仍可命中");
      explain(hit, "局部遮挡层");
      break;
    }
  }

  for (let i = 0; i < Math.min(candidates.length, 2500); i++) {
    const el = candidates[i];
    if (!(el instanceof HTMLElement) || !visible(el) || el.closest(hidden))
      continue;
    // Allow transparent inline wrappers inside a constrained text box.
    const nested = el.childElementCount > 0;
    if (
      nested &&
      (!el.clientWidth ||
        (el.scrollWidth <= el.clientWidth + 2 &&
          el.scrollHeight <= el.clientHeight + 2) ||
        el.childElementCount > 4 ||
        ![...el.children].every((c) =>
          c.matches("span,b,strong,em,small,a,br"),
        ))
    )
      continue;
    const text = el.innerText?.trim();
    if (!text) continue;
    const s = getComputedStyle(el);
    const horizontal =
      el.clientWidth > 0 &&
      el.scrollWidth > el.clientWidth + 2 &&
      /hidden|clip/.test(s.overflowX);
    const vertical =
      el.clientHeight > 0 &&
      el.scrollHeight > el.clientHeight + 2 &&
      /hidden|clip/.test(s.overflowY);
    if (horizontal || vertical) {
      if (!inView(el)) continue;
      const lines = parseInt(s.webkitLineClamp);
      const ellipsis =
        (horizontal && s.textOverflow === "ellipsis") ||
        (vertical && lines > 0);
      const hint = el.closest("[title],[aria-describedby]");
      const full =
        hint?.getAttribute("title")?.includes(text) ||
        hint
          ?.getAttribute("aria-describedby")
          ?.split(/\s+/)
          .some((id) =>
            document.getElementById(id)?.textContent?.includes(text),
          );
      const axis = vertical ? "垂直" : "水平";
      const loss = vertical
        ? el.scrollHeight - el.clientHeight
        : el.scrollWidth - el.clientWidth;
      if (ellipsis && !full)
        flag(
          el,
          "文字",
          "省略内容待核",
          axis +
            "溢出 " +
            loss +
            " px，未发现包含全文的 title 或描述，请悬停复核",
        );
      else if (!ellipsis && (vertical || nested))
        flag(
          el,
          "文字",
          "文字裁切",
          axis + "溢出 " + loss + " px，容器不可滚动",
        );
    }
    if (nested) continue;
    const invalid =
      /^(?:[¥￥$€]?\s*(?:NaN|[+-]?Infinity|undefined|null|Invalid Date|\[object Object\])\s*(?:%|元|个|次)?)$/i.test(
        text,
      );
    const number = /^[¥￥$€]?\s*[+-]?[\d,]+(?:\.\d+)?\s*(?:%|元|个|次)?$/.test(
      text,
    );
    const large = number && text.replace(/\D/g, "").length >= 8;
    const zero = number && /0/.test(text) && !/[1-9]/.test(text);
    const long = text.length >= 30;
    const message = text.length <= 160 && !el.closest(interactive);
    const error =
      message &&
      /(?:加载|请求|查询|获取|更新|网络|连接|服务|操作|刷新)(?:数据)?(?:出错|错误|失败|异常|超时)|无法(?:加载|连接)|请(?:稍后)?重试|^出错了|network error|ERR_[A-Z_]+|failed to fetch|timeout of \d+ms|request failed|HTTP\s*[45]\d{2}/i.test(
        text,
      );
    const empty =
      message &&
      /^(?:暂无(?:相关)?数据|没有(?:更多)?数据|未找到符合条件的结果|暂无结果|无数据|no (?:data|results)|nothing found)/i.test(
        text,
      );
    const loading =
      message &&
      /^(?:正在(?:加载|查询)|加载中|查询中|loading)[.。…\s]*$/i.test(text);
    if (
      !(invalid || large || zero || long || error || empty || loading) ||
      !inView(el)
    )
      continue;
    if (error) {
      states.error = true;
      states.technicalError ||=
        /timeout of \d+ms|request failed with status code|ERR_[A-Z_]+|failed to fetch/i.test(
          text,
        );
      states.zeroTimeout ||= /timeout of 0ms/i.test(text);
    }
    states.empty ||= empty;
    states.loading ||= loading;
    if (el.closest(busy)) continue;
    if (invalid) {
      states.invalid++;
      flag(
        el,
        "数据",
        "异常占位值",
        "出现未格式化的空值、对象、无效日期或非有限数字",
      );
    }
    if (zero) states.zeros++;
    if (large) states.largeNumbers++;
    if (long) states.longTexts++;
    if (!long && !large) continue;
    const box = s.display === "inline" ? el.parentElement : el;
    if (
      !box ||
      !box.clientWidth ||
      getComputedStyle(box).overflowX !== "visible" ||
      /absolute|fixed/.test(s.position) ||
      box.matches("body,html")
    )
      continue;
    const range = document.createRange();
    range.selectNodeContents(el);
    const ink = range.getBoundingClientRect(),
      b = box.getBoundingClientRect();
    const loss = Math.round(Math.max(ink.right - b.right, b.left - ink.left));
    if (loss >= 4)
      flag(
        box,
        large ? "大数值" : "长文本",
        "数据越界",
        "文字超出容器约 " + loss + " px，复核相邻内容是否被挤压",
      );
  }
  return states;
}
