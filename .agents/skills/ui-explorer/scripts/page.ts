import { contentAudit } from "./content.ts";
import { visualAudit } from "./visual.ts";

// Both browser transports evaluate the same self-contained inspector.
export const inspectSource =
  "((visualAudit, contentAudit) => (" +
  inspect +
  "))(" +
  visualAudit +
  "," +
  contentAudit +
  ")";
export function inspect(
  origin: string,
  ref?: string,
  scope = "",
  focus = false,
  deep = false,
  delta = 0,
  nativeAction = "",
  previousPoint?: number[],
  operation = "",
  returnElement = false,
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
  const radioSelector = 'input[type="checkbox"],input[type="radio"]';
  const fieldOf = (el: HTMLElement) =>
    el instanceof HTMLLabelElement && el.control?.matches(radioSelector)
      ? el.control
      : el;
  const compact = (s: string) =>
    s.normalize("NFKC").replace(/[\s\p{Cf}]+/gu, "");
  const dialogSelector = '[role="dialog"],dialog[open]';
  // Ant Design hides the input. Hit-test its label, read state from the input.
  const controls = [
    ...document.querySelectorAll<HTMLElement>(
      'button,a[href],input,textarea,select,summary,label:has(input[type=radio]),label:has(input[type=checkbox]),label[for],[role=radio],[role=switch],[role=button],[role=tab],[role=option],[role=combobox],[role=checkbox],[role=menuitem],[tabindex="0"]',
    ),
  ].filter((el) => {
    if (!visible(el)) return false;
    if (
      el.matches('div[tabindex="0"]:not([role])') &&
      el.closest(dialogSelector) &&
      el.querySelector("button,input,textarea,select")
    )
      return false;
    if (el instanceof HTMLLabelElement) return fieldOf(el) !== el;
    if (
      el instanceof HTMLInputElement &&
      el.matches(radioSelector) &&
      [...(el.labels ?? [])].some(visible)
    )
      return false;
    return true;
  });
  // Many dashboard controls are custom clickable spans, without a role.
  // Only add independent pointer targets outside semantic controls.
  if (scope || deep) {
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
          !(
            deep &&
            e.querySelector(
              "[role=tab],[role=menuitem],[role=option],[role=switch]",
            )
          ) &&
          !e.querySelector(
            "button,a,input,textarea,select,[role=button],[role=combobox]",
          ) &&
          (!!e.innerText.trim() ||
            !!e.title ||
            !!e.getAttribute("aria-label") ||
            !!e.querySelector("svg") ||
            (deep && e.hasAttribute("data-icon")))
        );
      });
    const parents = new Set<HTMLElement>();
    for (const el of extra)
      for (let p = el.parentElement; p; p = p.parentElement) parents.add(p);
    controls.push(...extra.filter((e) => !parents.has(e)));
  }
  const branches = new Map<HTMLElement, "region" | "scrollbox">();
  const cardSelector =
    'article,section,[role=region],[data-widget-id],[class*="card" i],[class*="widget" i],[class*="panel" i],[class*="drawer" i],[role=dialog],aside';
  const actionable =
    "a,button,input,select,textarea,label,summary,[role=button],[role=tab],[role=option],[role=switch],[role=checkbox],[contenteditable=true],[draggable=true]";
  const heading = (e: HTMLElement) =>
    (
      e.getAttribute("aria-label") ||
      e.querySelector<HTMLElement>(
        'h1,h2,h3,h4,[role=heading],[class*="title" i]',
      )?.innerText ||
      ""
    )
      .trim()
      .split("\n")[0]
      .slice(0, 40);
  const regions = new Map<HTMLElement, string>();
  const clip = (e: HTMLElement) => {
    const r = e.getBoundingClientRect();
    let left = Math.max(0, r.left),
      top = Math.max(0, r.top),
      right = Math.min(innerWidth, r.right),
      bottom = Math.min(innerHeight, r.bottom);
    for (let p = e.parentElement; p; p = p.parentElement) {
      const st = getComputedStyle(p);
      if (st.overflowX === "visible" && st.overflowY === "visible") continue;
      const b = p.getBoundingClientRect();
      if (st.overflowY !== "visible") {
        top = Math.max(top, b.top);
        bottom = Math.min(bottom, b.bottom);
      }
      if (st.overflowX !== "visible") {
        left = Math.max(left, b.left);
        right = Math.min(right, b.right);
      }
    }
    return { left, top, right, bottom };
  };
  if (deep) {
    for (const el of document.querySelectorAll<HTMLElement>(
      "[role=switch],[aria-haspopup],[aria-expanded],[role=treeitem]",
    )) {
      if (visible(el) && !controls.includes(el)) controls.push(el);
    }
    const boxes = [
      ...document.querySelectorAll<HTMLElement>(
        "div,section,aside,main,article,ul,dialog,form",
      ),
    ].slice(0, 5000);
    for (const e of boxes) {
      if (
        e === document.scrollingElement ||
        e.clientHeight < 55 ||
        e.clientWidth < 80 ||
        !visible(e) ||
        e.closest(actionable)
      )
        continue;
      const scroll =
        e.scrollHeight > e.clientHeight + 2 &&
        /auto|scroll/.test(getComputedStyle(e).overflowY);
      const region =
        e.matches(cardSelector) && e.clientWidth >= 150 && e.clientHeight >= 90;
      if (!region && !scroll) continue;
      if (region) regions.set(e, heading(e) || "区域 " + (regions.size + 1));
      if (!controls.includes(e))
        branches.set(e, scroll ? "scrollbox" : "region");
    }
    controls.unshift(...branches.keys());
    const keep = controls.filter((e) => {
      const b = clip(e);
      return b.bottom > b.top && b.right > b.left;
    });
    controls.splice(0, controls.length, ...keep);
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
      "font-size=" + style.fontSize,
      "line-height=" + style.lineHeight,
      el.scrollHeight > el.clientHeight
        ? "内容高 " + el.scrollHeight + "px"
        : "",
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
  // Prioritize portals on large dashboards before applying the scan limit.
  if (!deep) {
    const priority = (el: HTMLElement) =>
      el.closest(
        "[role=dialog],dialog[open],[role=menu],[role=listbox],.ant-select-dropdown",
      )
        ? 0
        : 1;
    controls.sort((a, b) => priority(a) - priority(b));
  }
  const limit = deep ? 350 : 150;
  const ids = new Map<string, number>();
  function componentOf(e: HTMLElement, branch?: string) {
    if (e.matches('[aria-haspopup="dialog"]')) return "弹窗";
    if (branch === "scrollbox") return "滚动区";
    if (branch === "region")
      return e.closest("[role=dialog],dialog[open],.ant-drawer,.el-drawer")
        ? "弹窗"
        : "卡片";
    if (e.matches("[role=tab]")) return "页签";
    if (e.closest("table,[role=grid],.ant-table,.el-table")) return "表格";
    if (
      e.matches(
        "[role=menuitem],[role=combobox],[aria-haspopup]:not([aria-haspopup=false])",
      )
    )
      return "菜单";
    if (e.matches("summary,[aria-expanded]")) return "折叠面板";
    if (e.matches("button,[role=button]")) return "按钮";
  }
  const items = controls.slice(0, limit).map((e, i) => {
    const r = e.getBoundingClientRect();
    let x = Math.floor(
      (Math.max(0, r.left) + Math.min(innerWidth, r.right)) / 2,
    );
    let y = Math.floor(
      (Math.max(0, r.top) + Math.min(innerHeight, r.bottom)) / 2,
    );
    const branch = branches.get(e);
    let hoverOnly = false;
    let group = "";
    const field = fieldOf(e);
    const toggle =
      field instanceof HTMLInputElement && field.matches(radioSelector);
    let label = name(e);
    if (toggle)
      label = (e.innerText || field.getAttribute("aria-label") || label)
        .trim()
        .slice(0, 60);
    const fieldLabel = field
      .closest(".ant-form-item")
      ?.querySelector<HTMLElement>(".ant-form-item-label label")
      ?.innerText?.trim()
      .slice(0, 60);
    if (
      !deep &&
      field === e &&
      e.matches("input,textarea,select") &&
      !e.hasAttribute("placeholder") &&
      !e.hasAttribute("aria-label")
    ) {
      const linked =
        e instanceof HTMLInputElement ||
        e instanceof HTMLTextAreaElement ||
        e instanceof HTMLSelectElement
          ? e.labels?.[0]
          : null;
      label = fieldLabel || linked?.innerText.trim().slice(0, 60) || label;
    }
    if (deep) {
      const b = clip(e);
      x = Math.floor((b.left + b.right) / 2);
      y = Math.floor((b.top + b.bottom) / 2);
      if (branch === "region") {
        hoverOnly = true;
        // Prefer blank title/header space. Never delegate a region click to a nested control.
        for (const [u, v] of [
          [0.4, 16],
          [0.15, 16],
          [0.6, 10],
          [0.5, 5],
          [0.5, (b.bottom - b.top) / 2],
        ]) {
          const px = Math.floor(b.left + (b.right - b.left) * u),
            py = Math.floor(b.top + v);
          const target = document.elementFromPoint(px, py);
          if (
            !target ||
            !e.contains(target) ||
            target.closest(actionable) ||
            getComputedStyle(target).cursor === "pointer" ||
            target.closest("svg,canvas,td,th,[onclick]")
          )
            continue;
          if (
            controls.some(
              (c) =>
                c !== e &&
                !branches.has(c) &&
                e.contains(c) &&
                c.contains(target),
            )
          )
            continue;
          x = px;
          y = py;
          hoverOnly = false;
          break;
        }
      }
      let parent = e.parentElement;
      while (parent && !regions.has(parent)) parent = parent.parentElement;
      group = parent ? regions.get(parent)! : "主页面";
      const pane = e.closest("[role=tabpanel]");
      const tab = pane?.getAttribute("aria-labelledby");
      const tabName =
        tab && document.getElementById(tab)?.innerText.trim().slice(0, 36);
      if (tabName) group += " / " + tabName;
      if (branch) label = regions.get(e) || heading(e) || "滚动区";
      else if (e.matches("input,textarea,[role=combobox]")) {
        const field = e
          .closest('label,[class*="form-item" i],[class*="formItem"]')
          ?.querySelector<HTMLElement>("label")?.innerText;
        if (field) label = field.trim().slice(0, 40);
      }
    }
    const role =
      branch ||
      (toggle ? field.type : "") ||
      e.getAttribute("role") ||
      (e instanceof HTMLInputElement ? e.type : e.localName);
    const readonly =
      deep &&
      (!!e.closest(
        "input:not([role=combobox]),textarea,select,[role=switch],[role=checkbox],[role=radio],[role=option],[contenteditable=true],label:has(input[type=checkbox],input[type=radio]),.ant-select-item-option,.ant-checkbox-wrapper,.ant-radio-wrapper,.ant-switch",
      ) ||
        /重置|清空|清除|复制|导入|移除|恢复默认|恢复生产|添加|开启|关闭合计|自动刷新|手动刷新|应用设置|切换开关|close-circle|clear|reset|duplicate|apply changes/i.test(
          label.replace(/\s+/g, ""),
        ));
    const key = JSON.stringify([
      scope,
      origin,
      location.pathname,
      location.hash.split("?")[0],
      group,
      role,
      label,
    ]);
    ids.set(key, (ids.get(key) ?? 0) + 1);
    const signature = [
      ...(deep ? [group, hoverOnly, readonly] : []),
      ...(scope ? [scope, origin, performance.timeOrigin, location.href] : []),
      i,
      role,
      label,
      e.id,
      field.id,
      e.getAttribute("data-testid"),
      fieldLabel,
      e.getAttribute("aria-expanded"),
      e.getAttribute("aria-checked"),
      ...(nativeAction && role === "summary"
        ? [e.closest("details")?.open]
        : []),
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
      field.matches(":disabled,[aria-disabled=true]") ||
      !!e.closest(
        "[inert],[aria-disabled=true],[aria-hidden=true],.ant-radio-wrapper-disabled,.ant-checkbox-wrapper-disabled,.ant-select-item-option-disabled,.ant-dropdown-menu-item-disabled,.ant-btn-loading",
      );
    const covered = !hit || !e.contains(hit);
    const link = e.closest("a");
    const risk =
      /推送|分享|同步|新建|删除|发布|提交|保存|支付|移除|发送|登出|退出登录|确认|确定|创建|新增|上传|清空数据库|重置密码|交给AI搭建|授权|购买|导出|下载|delete|submit|publish|remove|save|send|purchase|logout|signout|download|upload|confirm/i;
    const dialog = e.closest(dialogSelector);
    const marker =
      '[data-testid="workbench-sidebar-v2-create-dashboard-menu-item"]';
    const entry =
      e.matches("[role=menuitem]") &&
      !!(e.matches(marker) || e.querySelector(marker)) &&
      compact(label) === "新建仪表盘" &&
      compact(e.innerText) === "新建仪表盘" &&
      !dialog &&
      !e.closest("form,a") &&
      !e.querySelector("a,button,input,[role=button]") &&
      !e.matches("button,[form],[formaction]");
    const confirm =
      !!dialog &&
      e.matches(
        'button[data-testid="workbench-dashboard-v2-create-confirm"]',
      ) &&
      compact(label) === "确定" &&
      compact(e.innerText) === "确定" &&
      !e.closest("a,form") &&
      !e.matches("[form],[formaction],[type=submit],[type=reset]");
    const special =
      !deep && !nativeAction
        ? entry
          ? "open-form"
          : confirm
            ? "submit-create"
            : undefined
        : undefined;
    const hardBlock =
      disabled ||
      field.matches(
        "input[type=password],input[type=file],input[type=hidden],[autocomplete=current-password],[autocomplete=new-password],[autocomplete=one-time-code]",
      ) ||
      !!(
        !branch &&
        scope &&
        hit &&
        !(toggle && hit === field) &&
        hit.closest("a,button,input,select,textarea,[role=button]") &&
        !hit
          .closest("a,button,input,select,textarea,[role=button]")!
          .contains(e)
      ) ||
      !!e.closest(
        "form button:not([type]),button[type=submit],input[type=submit],input[type=file],input[type=password]",
      ) ||
      !!(
        link &&
        (link.origin !== origin ||
          link.target ||
          link.hasAttribute("download") ||
          risk.test(compact(link.href)))
      );
    const riskText = [
      label,
      e.title,
      e.id,
      field.id,
      field.title,
      field.getAttribute("aria-label"),
      branch ? "" : e.innerText,
      e instanceof HTMLInputElement && e.type === "button" ? e.value : "",
      e.closest<HTMLElement>("button,[role=button],[role=menuitem]")?.innerText,
    ].join(" ");
    const blocked = hardBlock || !!special || risk.test(compact(riskText));
    const allowedAction = !hardBlock ? special : undefined;
    if (
      !branch &&
      covered &&
      !disabled &&
      !document.querySelector("[aria-modal=true],dialog[open]") &&
      !e.closest("[inert],[aria-hidden=true]") &&
      hit &&
      !hit.closest(
        ".ant-popover,.ant-dropdown,[role=menu],[popover]:popover-open",
      ) &&
      !hit.contains(e)
    ) {
      issues.push("控件中心被遮挡 · " + label);
      if (!ref) {
        explain(e, "遮挡目标");
        explain(hit, "遮挡层");
      }
    }
    const valueState =
      (field instanceof HTMLInputElement && field.type !== "password") ||
      field instanceof HTMLTextAreaElement
        ? [
            field instanceof HTMLInputElement && field.checked,
            field.value.length,
          ]
        : [];
    // Plan and execute with exactly the same live DOM checks.
    const nativeClick =
      !!nativeAction &&
      deep &&
      !blocked &&
      !covered &&
      !readonly &&
      !hoverOnly &&
      !branch &&
      !!hit &&
      !e.closest("nav,[role=navigation],[role=menuitem],.ant-menu") &&
      !/^(close|关闭|叉号|x|×)$/i.test(label.trim()) &&
      !e.closest(
        "a,form,[contenteditable=true],[role=switch],[role=option],[role=checkbox],[role=radio],[aria-pressed],[aria-checked],[aria-disabled=true],[aria-hidden=true],[inert],[draggable=true]",
      ) &&
      !hit.closest(
        "a,input,select,textarea,label,[contenteditable=true],[role=option],[role=switch],[role=checkbox],[role=radio],[aria-checked]",
      ) &&
      !e.querySelector(
        "input,textarea,select,a[href],[contenteditable=true]",
      ) &&
      !e.matches(
        "input,select,textarea,button[form],button[formaction],button[type=submit],button[type=reset]",
      ) &&
      !risk.test(
        [e.innerText, e.title, e.getAttribute("aria-label"), label]
          .join("")
          .replace(/\s+/g, ""),
      ) &&
      !/(切换身份|授权|添加|移除|更改|更新|编辑|清空|刷新|应用|重置|启用|停用|设置为|重试|登录|退出|删除|创建|导入|变更|运行|执行|下一步|完成|解绑|绑定|取消订单|关闭账户|apply|update|create|reset|add |enable|disable|edit|run |login|sign in|upload|archive)/i.test(
        [e.innerText, e.title, e.getAttribute("aria-label"), label].join(" "),
      ) &&
      (role === "tab" ||
        e.localName === "summary" ||
        (e.matches("button,[role=button],[aria-expanded],[aria-haspopup]") &&
          (e.hasAttribute("aria-expanded") ||
            ["menu", "true", "dialog", "listbox"].includes(
              e.getAttribute("aria-haspopup") || "",
            ) ||
            /^(筛选器?|更多(操作)?|展开|收起|查看详情|详情|帮助|预览|全屏|退出全屏|折叠|基础配置|自定义配置|分析|更多筛选|更多设置|高级筛选|高级配置|打开菜单|菜单|filter(s)?|more|expand|collapse|details|preview|help|menu)$/i.test(
              label.trim(),
            ))));
    return {
      ...(deep
        ? {
            group,
            component: componentOf(e, branch),
            popup:
              (!!e.getAttribute("aria-haspopup") &&
                e.getAttribute("aria-haspopup") !== "false") ||
              undefined,
            ...(nativeAction ? { nativeClick } : {}),
            ...(e.closest(
              "[role=dialog],[role=menu],[role=listbox],dialog[open],[popover]:popover-open,.ant-popover,.ant-dropdown,.ant-drawer,.el-popper",
            )
              ? { overlay: true }
              : {}),
            key: hash(key) + "/" + ids.get(key),
            hoverOnly,
            position:
              branch === "scrollbox"
                ? [Math.round(e.scrollTop), e.scrollHeight - e.clientHeight]
                : undefined,
            readonly,
          }
        : {}),
      ...(allowedAction ? { special: allowedAction } : {}),
      ...(fieldLabel ? { fieldLabel } : {}),
      ...(toggle || ["radio", "checkbox", "switch"].includes(role)
        ? {
            checked: toggle
              ? field.checked
              : field.getAttribute("aria-checked") === "true",
          }
        : {}),
      ...(e.closest(
        '.ant-tree-node-selected,.ant-menu-item-selected,[aria-current="page"]',
      )
        ? { selected: true }
        : {}),
      ...(field instanceof HTMLInputElement ||
      field instanceof HTMLTextAreaElement
        ? {
            maxLength: field.maxLength >= 0 ? field.maxLength : undefined,
            readOnly: field.readOnly || undefined,
          }
        : {}),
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
    const specialAllowed =
      item?.special &&
      (item.special === operation ||
        (operation === "preflight" && item.special === "submit-create"));
    if (!item || (item.blocked && !specialAllowed) || item.covered)
      throw Error("Stale, blocked or covered control");
    if (
      ["open-form", "preflight", "submit-create"].includes(operation) &&
      !specialAllowed
    )
      throw Error("Blocked form action");
    if (returnElement) return controls[items.indexOf(item)];
    if (nativeAction === "click" || nativeAction === "hover") {
      const target = controls[items.indexOf(item)];
      const hit = document.elementFromPoint(item.x, item.y);
      if (
        !hit ||
        !target.contains(hit) ||
        document.visibilityState !== "visible"
      )
        throw Error("Target changed");
      if (nativeAction === "click") {
        if (!item.nativeClick || !(target instanceof HTMLElement))
          throw Error("Blocked native action");
        target.click();
      } else {
        const old = previousPoint
          ? document.elementFromPoint(previousPoint[0], previousPoint[1])
          : null;
        const emit = (node: Element, type: string, related: Element | null) => {
          const ctor = type.startsWith("pointer") ? PointerEvent : MouseEvent;
          node.dispatchEvent(
            new ctor(type, {
              bubbles: !/(enter|leave)$/.test(type),
              pointerType: "mouse",
              isPrimary: true,
              view: window,
              clientX: item.x,
              clientY: item.y,
              relatedTarget: related,
            }),
          );
        };
        if (old && old !== hit) {
          for (const t of ["pointerout", "mouseout"]) emit(old, t, hit);
          for (
            let n: Element | null = old;
            n && !n.contains(hit);
            n = n.parentElement
          )
            for (const t of ["pointerleave", "mouseleave"]) emit(n, t, hit);
        }
        if (old !== hit) {
          const path: Element[] = [];
          for (
            let n: Element | null = hit;
            n && (!old || !n.contains(old));
            n = n.parentElement
          )
            path.unshift(n);
          for (const t of ["pointerover", "mouseover"]) emit(hit, t, old);
          for (const n of path)
            for (const t of ["pointerenter", "mouseenter"]) emit(n, t, old);
        }
        for (const t of ["pointermove", "mousemove"]) emit(hit, t, null);
      }
    }
    if (delta) {
      if (
        !deep ||
        item.role !== "scrollbox" ||
        !Number.isInteger(delta) ||
        Math.abs(delta) > 9999
      )
        throw Error("Invalid scroll target");
      controls[items.indexOf(item)].scrollBy({
        top: delta,
        behavior: "instant",
      });
    }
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
  // Check actual pagination items against non-scrollable clipping ancestors.
  if (deep) {
    const bars = document.querySelectorAll<HTMLElement>(
      '.ant-pagination,.el-pagination,[aria-label*="pagination" i],[aria-label*="分页"]',
    );
    for (const bar of [...bars].slice(0, 60)) {
      if (!visible(bar)) continue;
      const item = bar.querySelector<HTMLElement>(
        "[aria-current=page],.ant-pagination-item-active,.is-active,button",
      );
      if (!item || !visible(item)) continue;
      const r = item.getBoundingClientRect();
      if (r.top < 0 || r.bottom > innerHeight || r.height < 10) continue;
      for (
        let p = item.parentElement;
        p && p !== document.body;
        p = p.parentElement
      ) {
        const overflow = getComputedStyle(p).overflowY;
        if (/auto|scroll/.test(overflow) && p.scrollHeight > p.clientHeight + 2)
          break;
        if (!/hidden|clip/.test(overflow)) continue;
        const b = p.getBoundingClientRect();
        const loss = Math.round(Math.max(b.top - r.top, r.bottom - b.bottom));
        if (loss >= 4 && loss < r.height && r.height - loss >= 3) {
          issues.push("分页控件疑似被裁切 · 约 " + loss + "px");
          explain(item, "分页控件");
          explain(p, "裁切容器");
          break;
        }
      }
    }
  }
  const w = document.documentElement.scrollWidth;
  if (w > innerWidth + 2)
    issues.push("页面横向溢出 " + (w - innerWidth) + "px");
  const candidates = document.querySelectorAll<HTMLElement>(
    "button,label,p,span,td,th,h1,h2,h3,[role=dialog],dialog,img,div,section,article,li,strong,b,output,dd,dt,small,a,em,h4,h5,h6,[role=cell],[role=gridcell],[role=alert],[role=status]",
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
  const visual = visualAudit(visible, clip, explain, contentAudit, candidates);
  const content = (document.body?.innerText || "").replace(/\s+/g, " ").trim();
  const feedback = [
    ...document.querySelectorAll<HTMLElement>(
      ".ant-form-item-explain-error,[role=status],[role=alert],[aria-live]:not([aria-live=off]),.toast,.ant-message-notice,.el-message,[role=dialog],dialog[open]",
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
  // A library wrapper and its ARIA child represent one layer. Two nested
  // semantic dialogs are distinct even when they share a backdrop.
  function layerCount(semantic: string, wrappers: string) {
    const layers = [...document.querySelectorAll(semantic + "," + wrappers)]
      .slice(0, 100)
      .filter(visible);
    return layers.filter(
      (el) =>
        el.matches(semantic) ||
        !layers.some(
          (other) =>
            other !== el &&
            (other.contains(el) ||
              (other.matches(semantic) && el.contains(other))),
        ),
    ).length;
  }
  // An opacity-zero mask can still intercept clicks. Count only hit-tested masks.
  const masks = [
    ...document.querySelectorAll(
      ".ant-modal-mask,.ant-modal-wrap,.ant-drawer-mask,.el-overlay,.el-overlay-dialog,.modal-backdrop,.MuiBackdrop-root,[data-backdrop],.mask,.backdrop",
    ),
  ]
    .slice(0, 100)
    .filter((el) => {
      const r = el.getBoundingClientRect();
      return (
        r.width >= innerWidth * 0.4 &&
        r.height >= innerHeight * 0.4 &&
        [0.2, 0.5, 0.8].some((x) =>
          [0.2, 0.5, 0.8].some(
            (y) =>
              document.elementFromPoint(innerWidth * x, innerHeight * y) === el,
          ),
        )
      );
    }).length;
  const layers = {
    dialogs: layerCount(
      "dialog[open],[role=dialog],[role=alertdialog]",
      ".ant-modal-content,.ant-drawer-content,.el-dialog,.el-drawer",
    ),
    menus: layerCount(
      "[role=menu],[role=listbox],[popover]:popover-open",
      ".ant-dropdown,.ant-select-dropdown,.el-dropdown-menu",
    ),
    masks,
    tips: layerCount(
      "[role=tooltip]",
      ".ant-tooltip-inner,.el-tooltip__popper",
    ),
  };
  return {
    layers,
    routeHash: hash(location.hash.split("?")[0]),
    loading:
      document.readyState === "loading" ||
      [
        ...document.querySelectorAll(
          '[aria-busy="true"],.ant-spin-spinning,.el-loading-mask,[role=progressbar]:not([aria-valuenow])',
        ),
      ].some(visible),
    animating: document
      .getAnimations()
      .some(
        (a) =>
          a.playState === "running" &&
          a.effect instanceof KeyframeEffect &&
          a.effect.target instanceof Element &&
          Number(a.effect.getComputedTiming().endTime) <= 3000 &&
          visible(a.effect.target),
      ),
    contentHash: hash(content),
    tips: deep
      ? [
          ...document.querySelectorAll<HTMLElement>(
            "[role=tooltip],.ant-tooltip-inner",
          ),
        ]
          .filter(visible)
          .map((e) => e.innerText.slice(0, 80))
          .slice(0, 3)
      : undefined,
    feedback: [...new Set(feedback)].slice(-8),
    layout,
    visual,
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
    moreBelow:
      (document.scrollingElement?.scrollHeight ?? 0) >
      scrollY + innerHeight + 2,
    truncated: controls.length > limit || candidates.length > 2500,
    path: location.pathname,
    dialogs: layers.dialogs,
  };
}
export type View = Extract<ReturnType<typeof inspect>, { items: unknown }>;
