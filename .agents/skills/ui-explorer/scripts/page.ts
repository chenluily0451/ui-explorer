// Serialized into the test page. Keep this function self-contained.
export function inspect(
  origin: string,
  ref?: string,
  scope = "",
  focus = false,
) {
  if (location.origin !== origin || (scope && self.origin !== origin))
    throw Error("Unexpected origin");
  const visible = (el: Element) => {
    const r = el.getBoundingClientRect();
    return (
      r.width > 0 &&
      r.height > 0 &&
      r.top < innerHeight &&
      r.bottom > 0 &&
      r.left < innerWidth &&
      r.right > 0 &&
      el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
    );
  };
  const name = (e: HTMLElement) =>
    (
      e.getAttribute("aria-label") ||
      e.getAttribute("placeholder") ||
      e.innerText ||
      e.title ||
      e.getAttribute("data-icon") ||
      e.querySelector("[data-icon]")?.getAttribute("data-icon") ||
      e.id ||
      e.tagName
    )
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 60);
  const controls = [
    ...document.querySelectorAll<HTMLElement>(
      'button,a[href],input,textarea,select,summary,[role=button],[role=tab],[role=option],[role=combobox],[role=checkbox],[role=menuitem],[tabindex="0"]',
    ),
  ].filter(visible);
  // Many dashboard controls are custom clickable spans, without a role.
  // Only add independent pointer targets outside semantic controls.
  if (scope) {
    const semantic = new Set(controls);
    const extra = [
      ...document.querySelectorAll<HTMLElement>("span,div,i,li,label"),
    ]
      .slice(0, 4000)
      .filter((e) => {
        if (!visible(e) || getComputedStyle(e).cursor !== "pointer")
          return false;
        for (
          let parent: HTMLElement | null = e;
          parent;
          parent = parent.parentElement
        )
          if (semantic.has(parent)) return false;
        return (
          !e.querySelector(
            "button,a,input,textarea,select,[role=button],[role=combobox]",
          ) &&
          (!!e.innerText.trim() ||
            !!e.title ||
            !!e.getAttribute("aria-label") ||
            !!e.querySelector("svg"))
        );
      });
    const parents = new Set<HTMLElement>();
    for (const el of extra)
      for (let p = el.parentElement; p; p = p.parentElement) parents.add(p);
    controls.push(...extra.filter((e) => !parents.has(e)));
  }
  const issues: string[] = [];
  const layout: { selector: string; kind: string; detail: string }[] = [];
  function explain(el: Element, kind: string) {
    if (layout.length >= 6) return;
    const path: string[] = [];
    for (
      let n: Element | null = el;
      n && n !== document.documentElement;
      n = n.parentElement
    ) {
      if (!n.parentElement || path.length >= 32) return;
      path.unshift(
        ":nth-child(" +
          (Array.prototype.indexOf.call(n.parentElement.children, n) + 1) +
          ")",
      );
    }
    const style = getComputedStyle(el),
      rect = el.getBoundingClientRect();
    const detail = [
      el.localName,
      Math.round(rect.width) + "×" + Math.round(rect.height),
      "width=" + style.width,
      "max-width=" + style.maxWidth,
      "overflow=" + style.overflow,
      "white-space=" + style.whiteSpace,
      "position=" + style.position,
      "z-index=" + style.zIndex,
      el.scrollWidth > el.clientWidth ? "内容宽 " + el.scrollWidth + "px" : "",
      rect.right > innerWidth
        ? "右侧越界 " + Math.ceil(rect.right - innerWidth) + "px"
        : "",
    ]
      .filter(Boolean)
      .join(" ");
    layout.push({ selector: "html>" + path.join(">"), kind, detail });
  }
  const hash = (s: string) => {
    let n = 0;
    for (const c of s) n = (Math.imul(31, n) + c.charCodeAt(0)) | 0;
    return (n >>> 0).toString(36);
  };
  const items = controls.slice(0, 150).map((e, i) => {
    const r = e.getBoundingClientRect();
    const x = Math.floor(
      (Math.max(0, r.left) + Math.min(innerWidth, r.right)) / 2,
    );
    const y = Math.floor(
      (Math.max(0, r.top) + Math.min(innerHeight, r.bottom)) / 2,
    );
    const label = name(e);
    const role =
      e.getAttribute("role") ||
      (e instanceof HTMLInputElement ? e.type : e.localName);
    const signature = [
      ...(scope ? [scope, origin, performance.timeOrigin, location.href] : []),
      i,
      role,
      label,
      e.id,
      e.getAttribute("aria-expanded"),
      e.getAttribute("aria-checked"),
      e.getAttribute("href"),
      Math.round(r.left),
      Math.round(r.top),
    ];
    const id =
      (scope ? "f" + scope + "-" : "") +
      i +
      "-" +
      hash(JSON.stringify(signature));
    const hit = document.elementFromPoint(x, y);
    const state = ["expanded", "selected", "pressed", "checked"]
      .map((k) => e.getAttribute("aria-" + k))
      .join("/");
    const disabled =
      e.matches(":disabled,[aria-disabled=true]") || !!e.closest("[inert]");
    const covered = !hit || !e.contains(hit);
    const link = e.closest("a");
    const risk =
      /推送|分享|同步|新建|删除|发布|提交|保存|支付|移除|发送|登出|退出登录|确认|确定|创建|新增|上传|清空数据库|重置密码|授权|购买|导出|下载|delete|submit|publish|remove|save|send|purchase|logout|sign out|download|upload|confirm/i;
    const blocked =
      disabled ||
      !!(
        scope &&
        hit &&
        hit.closest("a,button,input,select,textarea,[role=button]") &&
        !hit
          .closest("a,button,input,select,textarea,[role=button]")!
          .contains(e)
      ) ||
      !!e.closest(
        "form button:not([type]),button[type=submit],input[type=submit],input[type=file],input[type=password]",
      ) ||
      risk.test(
        label +
          " " +
          e.title +
          " " +
          e.id +
          " " +
          e.innerText +
          " " +
          (e instanceof HTMLInputElement && e.type === "button" ? e.value : ""),
      ) ||
      !!(
        link &&
        (link.origin !== origin ||
          link.target ||
          link.hasAttribute("download") ||
          risk.test(link.href))
      );
    if (
      covered &&
      !disabled &&
      !document.querySelector("[aria-modal=true],dialog[open]") &&
      !e.closest("[inert],[aria-hidden=true]") &&
      hit &&
      !hit.contains(e)
    ) {
      issues.push("控件中心被遮挡 · " + label);
      if (!ref) {
        explain(e, "遮挡目标");
        explain(hit, "遮挡层");
      }
    }
    const valueState =
      e instanceof HTMLInputElement && e.type !== "password"
        ? [e.checked, e.value.length]
        : [];
    return {
      id,
      label,
      role,
      state: state === "///" ? "" : state,
      blocked,
      covered,
      x,
      y,
      valueState,
    };
  });
  if (ref) {
    const item = items.find((t) => t.id === ref);
    if (!item || item.blocked || item.covered)
      throw Error("Stale, blocked or covered control");
    if (focus) {
      const el = controls[items.indexOf(item)];
      if (
        document.activeElement !== el ||
        !el.matches(
          "input:not([type]),input[type=text],input[type=search],textarea",
        ) ||
        el.matches(":read-only")
      )
        throw Error("Input lost focus");
    }
    return item;
  }
  const w = document.documentElement.scrollWidth;
  if (w > innerWidth + 2)
    issues.push("页面横向溢出 " + (w - innerWidth) + "px");
  const candidates = document.querySelectorAll<HTMLElement>(
    "button,label,p,span,td,th,h1,h2,h3,[role=dialog],dialog,img,div",
  );
  let overflowTarget: HTMLElement | undefined;
  for (const el of [...candidates].slice(0, 2500)) {
    if (!visible(el)) continue;
    const r = el.getBoundingClientRect();
    if (
      w > innerWidth + 2 &&
      !overflowTarget &&
      r.right >= w - window.scrollX - 1
    )
      overflowTarget = el;
    if (
      el.matches("dialog,[role=dialog]") &&
      (r.left < 0 ||
        r.top < 0 ||
        r.right > innerWidth + 1 ||
        r.bottom > innerHeight + 1)
    ) {
      issues.push("弹窗超出视口 · " + name(el));
      explain(el, "弹窗越界");
    }
    if (
      el instanceof HTMLImageElement &&
      el.complete &&
      !el.naturalWidth &&
      el.currentSrc
    )
      issues.push("图片加载失败 · " + (el.alt || "未命名"));
    if (!el.childElementCount && el.innerText?.trim() && el.clientWidth) {
      const s = getComputedStyle(el);
      if (
        /hidden|clip/.test(s.overflowX) &&
        s.textOverflow !== "ellipsis" &&
        el.scrollWidth > el.clientWidth + 2
      ) {
        issues.push("文字疑似截断 · " + name(el));
        explain(el, "文字裁切");
      }
    }
  }
  if (overflowTarget && !overflowTarget.matches("dialog,[role=dialog]"))
    explain(overflowTarget, "横向溢出候选");
  const content = (document.body?.innerText || "").replace(/\s+/g, " ").trim();
  const feedback = [
    ...document.querySelectorAll<HTMLElement>(
      "[role=status],[role=alert],[aria-live]:not([aria-live=off]),.toast,.ant-message-notice,.el-message,[role=dialog],dialog[open]",
    ),
  ]
    .filter(visible)
    .flatMap((el) => {
      const text = el.innerText.replace(/\s+/g, " ").trim();
      if (!text || (el.matches("dialog,[role=dialog]") && text.length > 100))
        return [];
      return [
        text
          .replace(
            /https?:\/\/\S+|\S+@\S+|(?:token|password|authorization|cookie)\s*[:=].*/gi,
            "[隐藏]",
          )
          .slice(0, 120),
      ];
    });
  return {
    contentHash: hash(content),
    feedback: [...new Set(feedback)].slice(-8),
    layout,
    items,
    frames: [...document.querySelectorAll("iframe")].map((el, index) => ({
      index,
      origin: URL.parse(el.src)?.origin || "unknown",
      visible: visible(el),
    })),
    textSample: content.slice(0, 320),
    issues: [...new Set(issues)].slice(0, 30),
    viewport: [innerWidth, innerHeight],
    scroll: [scrollX, scrollY],
    truncated: controls.length > 150 || candidates.length > 2500,
    path: location.pathname,
    dialogs: document.querySelectorAll("dialog[open],[role=dialog]").length,
  };
}
export type View = Extract<ReturnType<typeof inspect>, { items: unknown }>;
