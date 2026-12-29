// This function runs in the inspected document. Keep all runtime dependencies local.
export function visualAudit(
  visible: (el: Element) => boolean,
  clip: (el: HTMLElement) => {
    left: number;
    top: number;
    right: number;
    bottom: number;
  },
  explain: (el: Element, kind: string) => void,
  audit: typeof import("./content.ts").contentAudit,
  candidates: NodeListOf<HTMLElement>,
) {
  const kinds = [
    ["页签", "[role=tab]"],
    ["菜单项", "[role=menuitem]"],
    ["按钮", "button,[role=button]"],
    [
      "输入框",
      "input:not([type]),input[type=text],input[type=search],input[type=number],textarea",
    ],
    ["选择框", "select,[role=combobox]"],
    ["标签", "label"],
    [
      "卡片",
      'article,[data-widget-id],[role=region],.card,.panel,.ant-card,.el-card,[class*="-card" i]',
    ],
  ] as const;
  type Peer = {
    el: HTMLElement;
    rect: DOMRect;
    style: CSSStyleDeclaration;
    type: string;
  };
  const groups = new Map<HTMLElement, Map<string, Peer[]>>();
  const findings: {
    kind: string;
    target: string;
    detail: string;
    box: number[];
  }[] = [];
  const explained = new Set<Element>();
  const counts = new Map<string, number>();
  function add(
    peer: Pick<Peer, "el" | "rect" | "type">,
    kind: string,
    detail: string,
  ) {
    const n = counts.get(kind) ?? 0;
    if (n >= 3 || findings.length >= 15) {
      truncated = true;
      return;
    }
    const { el, rect, type } = peer;
    const path: number[] = [];
    for (
      let node: Element | null = el;
      node?.parentElement && path.length < 6;
      node = node.parentElement
    )
      path.unshift(
        Array.prototype.indexOf.call(node.parentElement.children, node) + 1,
      );
    const target = type + " [" + path.join(".") + "]";
    findings.push({
      kind,
      target,
      detail,
      box: [rect.left, rect.top, rect.width, rect.height].map(Math.round),
    });
    counts.set(kind, n + 1);
    if (!explained.has(el)) {
      explain(el, kind);
      explained.add(el);
    }
  }

  function unobscured(el: HTMLElement, rect: DOMRect) {
    const area = clip(el);
    if (
      area.right - area.left < rect.width - 1 ||
      area.bottom - area.top < rect.height - 1
    )
      return false;
    const hit = document.elementFromPoint(
      rect.left + rect.width / 2,
      rect.top + rect.height / 2,
    );
    return !!hit && el.contains(hit);
  }
  const selector = kinds.map(([, css]) => css).join(",");
  const nodes = document.querySelectorAll<HTMLElement>(selector);
  let truncated = nodes.length > 900 || candidates.length > 2500;
  const states = audit(
    candidates,
    visible,
    clip,
    explain,
    (el, type, kind, detail) =>
      add(
        {
          el,
          rect: el.getBoundingClientRect(),
          type,
        },
        kind,
        detail,
      ),
  );
  for (let i = 0; i < Math.min(nodes.length, 900); i++) {
    const el = nodes[i],
      parent = el.parentElement;
    if (
      !(el instanceof HTMLElement) ||
      !parent ||
      !visible(el) ||
      el.closest(
        "[aria-hidden=true],[aria-busy=true],[inert],.skeleton,.ant-skeleton",
      )
    )
      continue;
    const rect = el.getBoundingClientRect();
    if (rect.width < 12 || rect.height < 10) continue;
    const style = getComputedStyle(el);
    if (/absolute|fixed/.test(style.position) || style.transform !== "none")
      continue;
    if (!unobscured(el, rect)) continue;
    const type = kinds.find(([, css]) => el.matches(css))![0];
    const peer = { el, rect, style, type };
    if (
      type === "卡片" &&
      rect.width >= 220 &&
      rect.height >= 160 &&
      !el.innerText.trim() &&
      !el.querySelector(
        "img,svg,canvas,video,iframe,object,input,button,[role=progressbar],[aria-busy=true],.skeleton,.ant-skeleton",
      ) &&
      style.backgroundImage === "none" &&
      !el.childElementCount &&
      ["::before", "::after"].every(
        (p) => getComputedStyle(el, p).content === "none",
      )
    )
      add(
        peer,
        "异常留白",
        "空容器 " +
          Math.round(rect.width) +
          " × " +
          Math.round(rect.height) +
          " px，未发现文字或图形",
      );
    const byType = groups.get(parent) ?? new Map<string, Peer[]>();
    groups.set(parent, byType);
    const peers = byType.get(type) ?? [];
    if (peers.length < 48) peers.push(peer);
    else truncated = true;
    byType.set(type, peers);
  }

  // An outlier needs a two-thirds consensus. Ignore rounding and intentional wraps.
  function common<T>(values: T[]) {
    const counts = new Map<T, number>();
    for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
    for (const [v, n] of counts)
      if (n >= 2 && n * 3 >= values.length * 2) return v;
  }
  function middle(values: number[]) {
    return [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
  }
  function line(group: Peer[], vertical: boolean) {
    if (group.length < 3) return;
    const start = vertical ? "top" : "left",
      end = vertical ? "bottom" : "right";
    const cross = vertical ? "left" : "top",
      size = vertical ? "width" : "height";
    group.sort((a, b) => a.rect[start] - b.rect[start]);
    const coords = group.map((p) => p.rect[cross] + p.rect[size] / 2);
    const baseline = middle(coords);
    const aligned = (vals: number[]) => {
      const mid = middle(vals);
      return (
        vals.filter((x) => Math.abs(x - mid) <= 2).length * 3 >= vals.length * 2
      );
    };
    if (aligned(coords)) {
      const edges = group.map((p) => p.rect[cross]);
      const ends = group.map((p) => p.rect[cross] + p.rect[size]);
      const edge = middle(edges),
        far = middle(ends);
      group.forEach((p, i) => {
        const shift = Math.round(coords[i] - baseline);
        if (
          Math.abs(shift) >= 4 &&
          Math.abs(edges[i] - edge) > 2 &&
          Math.abs(ends[i] - far) > 2
        )
          add(
            p,
            "对齐偏差",
            (vertical ? "水平" : "垂直") +
              "中心偏移 " +
              shift +
              " px，同组中心线 " +
              Math.round(baseline) +
              " px",
          );
      });
    }
    const parentStyle = getComputedStyle(group[0].el.parentElement!);
    if (
      group.length < 4 ||
      /space-|distributed/.test(parentStyle.justifyContent)
    )
      return;
    const gaps = group
      .slice(1)
      .map((p, i) => Math.round(p.rect[start] - group[i].rect[end]));
    const typical = middle(gaps);
    if (typical < 0 || !aligned(gaps)) return;
    gaps.forEach((gap, i) => {
      if (gap < 0 || Math.abs(gap - typical) < Math.max(6, typical * 0.5))
        return;
      const before = group[i],
        after = group[i + 1];
      if (
        before.el.nextElementSibling !== after.el &&
        after.el.nextElementSibling !== before.el
      )
        return;
      // A trailing action often deliberately takes up all free space.
      if (
        before.el
          .computedStyleMap?.()
          .get("margin-" + end)
          ?.toString() === "auto" ||
        after.el
          .computedStyleMap?.()
          .get("margin-" + start)
          ?.toString() === "auto"
      )
        return;
      const axis = vertical ? "纵向" : "横向";
      add(
        after,
        gap >= Math.max(120, typical * 4) ? "异常留白" : "间距不一致",
        axis + "间距 " + gap + " px，同组常见 " + typical + " px",
      );
    });
  }

  // Compare the rendered label, including a nested span. Ignore compound labels
  // and multi-line text where a single line centre is not meaningful.
  function label(peer: Peer) {
    const el = peer.el;
    if (!["按钮", "页签", "菜单项", "标签"].includes(peer.type)) return;
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let result;
    for (let node = walk.nextNode(); node; node = walk.nextNode()) {
      const parent = node.parentElement;
      if (
        !parent ||
        !node.textContent?.trim() ||
        parent.closest("svg,[aria-hidden=true],.icon,[role=img]") ||
        !visible(parent)
      )
        continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      const lines = range.getClientRects();
      if (!lines.length) continue;
      if (result || lines.length !== 1) return;
      const r = lines[0];
      result = {
        el: parent,
        style: getComputedStyle(parent),
        offset: r.top + r.height / 2 - peer.rect.top - peer.rect.height / 2,
      };
    }
    return result;
  }

  for (const byType of groups.values())
    for (const peers of byType.values()) {
      if (peers.length < 3) continue;
      for (const vertical of [false, true]) {
        const cross = vertical ? "left" : "top",
          dim = vertical ? "width" : "height";
        const lines: Peer[][] = [];
        for (const peer of peers) {
          const r = peer.rect;
          const row = lines.find(([first]) => {
            const a = first.rect;
            const overlap =
              Math.min(a[cross] + a[dim], r[cross] + r[dim]) -
              Math.max(a[cross], r[cross]);
            return overlap >= Math.min(a[dim], r[dim]) * 0.55;
          });
          if (row) row.push(peer);
          else lines.push([peer]);
        }
        for (const row of lines) line(row, vertical);
      }
      const type = peers[0].type;
      for (const dimension of ["height", "width"] as const) {
        // Text naturally changes the width of buttons, labels and tabs.
        if (
          dimension === "width" &&
          !["卡片", "输入框", "选择框"].includes(type)
        )
          continue;
        const values = peers.map((p) => p.rect[dimension]);
        const typical = middle(values);
        if (
          values.filter((x) => Math.abs(x - typical) <= 1).length * 3 <
          values.length * 2
        )
          continue;
        values.forEach((value, i) => {
          if (
            Math.abs(value - typical) >=
            Math.max(4, typical * (type === "卡片" ? 0.18 : 0.1))
          )
            add(
              peers[i],
              "尺寸不一致",
              (dimension === "height" ? "高度" : "宽度") +
                " " +
                Math.round(value) +
                " px，同组常见 " +
                Math.round(typical) +
                " px",
            );
        });
      }
      const neutral = peers.filter(
        ({ el }) =>
          !el.matches(
            ":disabled,:focus,:hover,[aria-disabled=true],[aria-selected=true],[aria-pressed=true],[aria-current]:not([aria-current=false]),[aria-invalid=true],[type=submit]",
          ) &&
          !/(?:^|[\s_-])(primary|danger|active|selected|disabled|warning|success|error|highlight)(?:$|[\s_-])/i.test(
            el.className,
          ),
      );
      if (neutral.length < 3) continue;
      const labels = new Map(neutral.map((p) => [p, label(p)]));
      const measured = neutral.flatMap((p) => {
        const text = labels.get(p);
        return text ? [{ p, text }] : [];
      });
      if (measured.length >= 3) {
        const typical = middle(measured.map((x) => x.text.offset));
        if (
          measured.filter((x) => Math.abs(x.text.offset - typical) <= 1)
            .length *
            3 >=
          measured.length * 2
        )
          for (const { p, text } of measured) {
            const dy = Math.round(text.offset - typical);
            if (Math.abs(dy) >= 4)
              add(
                p,
                "文字对齐偏差",
                "文字相对控件中心的垂直偏移比同组" +
                  (dy > 0 ? "向下 " : "向上 ") +
                  Math.abs(dy) +
                  " px",
              );
          }
      }
      const bg = common(neutral.map((p) => p.style.backgroundColor));
      for (const [property, title] of [
        ["fontSize", "字号"],
        ["fontWeight", "字重"],
        ["fontFamily", "字体"],
        ["color", "文字颜色"],
        ["backgroundColor", "背景色"],
      ] as const) {
        const styleOf = (p: Peer) =>
          property === "backgroundColor"
            ? p.style
            : (labels.get(p)?.style ?? p.style);
        const typical = common(neutral.map((p) => styleOf(p)[property]));
        if (!typical) continue;
        for (const peer of neutral) {
          const value = styleOf(peer)[property];
          if (
            value === typical ||
            (property === "fontSize" &&
              Math.abs(parseFloat(value) - parseFloat(typical)) < 2)
          )
            continue;
          if (property === "color" && peer.style.backgroundColor !== bg)
            continue;
          const el =
            property === "backgroundColor"
              ? peer.el
              : (labels.get(peer)?.el ?? peer.el);
          add(
            { el, rect: el.getBoundingClientRect(), type: peer.type },
            property.startsWith("font") ? "字体不一致" : "颜色不一致",
            title +
              " " +
              value.slice(0, 40) +
              "，同组常见 " +
              typical.slice(0, 40),
          );
        }
      }
    }
  // Centered empty/error states often have a full-width, left-aligned text
  // block. Measure the actual line of text, not just its parent rectangle.
  for (const retry of Array.from(
    document.querySelectorAll<HTMLElement>("button,[role=button]"),
  ).slice(0, 100)) {
    if (
      !(retry instanceof HTMLElement) ||
      !visible(retry) ||
      !/^(重新加载|重试|retry|reload)$/i.test(retry.innerText?.trim())
    )
      continue;
    const message = retry.previousElementSibling;
    const title = message?.previousElementSibling;
    if (
      !(message instanceof HTMLElement) ||
      !(title instanceof HTMLElement) ||
      !visible(message) ||
      !visible(title) ||
      !/失败|错误|error|failed/i.test(title.innerText) ||
      [title, message, retry].some(
        (el) =>
          el.closest("[inert],[aria-hidden=true],[aria-busy=true]") ||
          !unobscured(el, el.getBoundingClientRect()),
      )
    )
      continue;
    function center(el: HTMLElement) {
      const range = document.createRange();
      range.selectNodeContents(el);
      const rects = range.getClientRects();
      if (rects.length !== 1 || !rects[0].width) return;
      return rects[0].left + rects[0].width / 2;
    }
    const a = center(title),
      b = center(message),
      c = retry.getBoundingClientRect();
    if (
      a === undefined ||
      b === undefined ||
      Math.abs(a - c.left - c.width / 2) > 3 ||
      Math.abs(b - a) < 24
    )
      continue;
    add(
      {
        el: message,
        rect: message.getBoundingClientRect(),
        type: "错误说明",
      },
      "对齐偏差",
      "文字中心相对标题与重试按钮偏移 " + Math.round(b - a) + " px",
    );
  }
  return { findings, truncated, states };
}
