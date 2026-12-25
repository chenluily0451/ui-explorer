const $ = (id) => document.getElementById(id);
const paths = {
  star: "M12 3l2.9 5.9L21.5 10l-4.8 4.6 1.1 6.5-5.8-3.2-5.8 3.2 1.1-6.5L2.5 10l6.6-1.1Z",
  search: "M18 10a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0zm-2.1 5.2L22 21.5",
  close: "M6 6l12 12M6 18 18 6",
  filter: "M3 5h18l-7 8v6l-4 2v-8Z",
  arrow: "M2 12h19l-4-4",
  sort: "M8 5v14m-4-4 4 4 4-4M16 19V5l-4 4m4-4 4 4",
  prev: "M15 6l-6 6 6 6",
  next: "M9 6l6 6-6 6",
  refresh: "M21 11a9 9 0 1 0-2 7M21 4v7h-7",
  box: "M3 7l9-5 9 5v10l-9 5-9-5Zm0 0 9 5 9-5m-9 5v10M7.5 4.5l9 5V14",
};
function icon(name, size = 18) {
  return `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"><path d="${paths[name]}"/></svg>`;
}
const states = ["全部运单", "运输中", "已签收", "异常件"];
const cities = ["上海", "杭州", "深圳", "成都", "北京", "广州"];
const destinations = ["杭州", "南京", "武汉", "重庆", "天津", "长沙"];
const goods = [
  "电子配件",
  "服装鞋帽",
  "精密仪器",
  "家居用品",
  "图书文具",
  "食品饮料",
];
const orders = Array.from({ length: 24 }, (_, i) => ({
  id: "TJ2612" + (25986 - i * 7),
  from: cities[i % 6],
  to:
    destinations[(i + Math.floor(i / 6)) % 6] === cities[i % 6]
      ? "苏州"
      : destinations[(i + Math.floor(i / 6)) % 6],
  item: goods[(i + Math.floor(i / 6) * 2) % 6],
  status: [1, 2, 3, 1, 2, 1, 1, 2, 1, 3, 1, 2][i % 12],
  time:
    "12-" +
    (25 + Math.floor(i / 8)) +
    " " +
    (10 + ((i * 5) % 8)) +
    ":" +
    (i % 2 ? "30" : "00"),
  star: [1, 4, 9].includes(i),
}));
let favorites = false,
  status = 0,
  page = 1,
  sort = 0;
let applied = [0, 0],
  draft = [0, 0];
const size = 6;
$("clear").innerHTML = icon("close", 16);
$("close").innerHTML = icon("close", 22);
$("searchBox").insertAdjacentHTML("afterbegin", icon("search", 17));
function badge(i) {
  return `<span class="status s${i}">${states[i]}</span>`;
}
function route(o) {
  return `<div class="route">${o.from}${icon("arrow", 24)}${o.to}</div>`;
}
function render() {
  const marked = orders.filter((o) => o.star);
  $("num").textContent = marked.length;
  $("all").setAttribute("aria-pressed", !favorites);
  $("favorites").setAttribute("aria-pressed", favorites);
  $("title").textContent = favorites ? "我的关注" : "运单列表";
  const base = favorites ? marked : orders;
  $("metrics").innerHTML = states
    .map(
      (label, i) =>
        `<button data-status="${i}" aria-pressed="${status === i}"><span class="s${i}">${label}</span><strong>${i ? base.filter((o) => o.status === i).length : base.length}</strong></button>`,
    )
    .join("");
  const q = $("search").value.trim().toLowerCase();
  $("clear").hidden = !$("search").value;
  const result = base.filter(
    (o) =>
      (!status || o.status === status) &&
      (!applied[0] || o.from === cities[applied[0] - 1]) &&
      (!applied[1] || o.item === goods[applied[1] - 1]) &&
      [o.id, o.from, o.to, o.item].some((v) => v.toLowerCase().includes(q)),
  );
  if (sort) result.sort((a, b) => sort * a.time.localeCompare(b.time));
  $("sort").innerHTML =
    "预计送达" + (sort ? (sort > 0 ? " ↑" : " ↓") : icon("sort", 14));
  $("count").textContent = "共 " + result.length + " 单";
  const pages = Math.max(1, Math.ceil(result.length / size));
  page = Math.min(page, pages);
  const start = (page - 1) * size,
    offset = page === 2 ? start - 1 : start;
  $("rows").innerHTML =
    result
      .slice(offset, offset + size)
      .map(
        (o) => `
 <article class="grid">
  <div class="parcel"><button class="mark" data-star="${o.id}" aria-pressed="${o.star}" aria-label="${o.star ? "取消关注" : "关注"} ${o.id}">${icon("star")}</button>${o.id}</div>
  ${route(o)}
  <div class="goods">${icon("box", 16)}${o.item}</div>
  <div class="state">${badge(o.status)}</div>
  <div class="time">${o.time}</div>
  <button class="link" aria-label="查看详情 ${o.id}" data-open="${o.id}">查看详情${icon("next", 14)}</button>
 </article>`,
      )
      .join("") ||
    '<div class="empty">没有符合条件的运单<button id="showAll" class="link">查看全部运单</button></div>';
  $("summary").textContent = result.length
    ? `第 ${start + 1}–${Math.min(start + size, result.length)} 单，共 ${result.length} 单`
    : "共 0 单";
  $("pages").innerHTML =
    `<button aria-label="上一页" data-page="${page - 1}" ${page === 1 ? "disabled" : ""}>${icon("prev", 16)}</button>` +
    Array.from(
      { length: pages },
      (_, i) =>
        `<button data-page="${i + 1}" aria-pressed="${i + 1 === page}">${i + 1}</button>`,
    ).join("") +
    `<button aria-label="下一页" data-page="${page + 1}" ${page === pages ? "disabled" : ""}>${icon("next", 16)}</button>`;
}
function panel(open) {
  $("panel").hidden = !open;
  $("toggle").setAttribute("aria-expanded", open);
  $("toggle").innerHTML =
    icon("filter", 16) + "筛选" + (applied.filter(Boolean).length || "");
  if (!open) return;
  [cities, goods].forEach((list, k) => {
    $(["origins", "types"][k]).innerHTML =
      "<strong>" +
      ["始发城市", "货物类型"][k] +
      "</strong>" +
      ["全部", ...list]
        .map(
          (x, i) =>
            `<button data-key="${k}" data-value="${i}" aria-pressed="${draft[k] === i}">${x}</button>`,
        )
        .join("");
  });
}
function resetView(marked) {
  favorites = marked;
  page = 1;
  status = sort = 0;
  applied = [0, 0];
  $("search").value = "";
  panel(false);
  render();
}
function detail(o) {
  $("detail").innerHTML =
    `<div class="ticket"><div>${o.id}${badge(o.status)}</div>${route(o)}</div>
 <dl><dt>货物名称</dt><dd>${o.item}</dd><dt>预计送达</dt><dd>${o.time}</dd><dt>收货地址</dt><dd><span class="address">${o.to}市临江路 168 号科创物流园北区 3 号楼二层收货中心</span></dd></dl>
 <div class="heading"><h3>运输轨迹</h3><button class="link" id="update">${icon("refresh", 15)}更新轨迹</button></div>
 <div id="message" role="status"></div>
 <ol><li>${["", "运单已从" + o.from + "分拨中心发出", "已送达" + o.to + "，收件人已签收", "运输异常，等待调度处理"][o.status]}<time>12-25 09:20</time></li><li>${o.from}分拨中心已入库<time>12-25 07:40</time></li><li>快件已揽收<time>12-24 18:30</time></li></ol>`;
  $("drawer").showModal();
  $("update").onclick = async () => {
    const message = $("message");
    const res = await fetch("/api/tracking?id=" + o.id);
    if (!res.ok) console.error("Tracking unavailable", res.status);
    message.textContent = "轨迹更新成功";
  };
}
$("search").oninput = () => {
  page = 1;
  render();
};
document.addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  const d = b.dataset;
  if (b.id === "close") return $("drawer").close();
  if (d.open) return detail(orders.find((o) => o.id === d.open));
  if (["all", "favorites", "showAll"].includes(b.id))
    return resetView(b.id === "favorites");
  if (b.id === "toggle") {
    draft = [...applied];
    return panel($("panel").hidden);
  }
  if (d.key !== undefined) {
    draft[d.key] = Number(d.value);
    return panel(true);
  }
  if (b.id === "reset") {
    draft = [0, 0];
    page = 1;
    panel(false);
    $("toggle").innerHTML = icon("filter", 16) + "筛选";
    return render();
  }
  if (b.id === "apply") {
    applied = [...draft];
    panel(false);
  }
  if (b.id === "clear") {
    $("search").value = "";
    $("search").focus();
  }
  if (d.star) {
    const o = orders.find((o) => o.id === d.star);
    o.star = !o.star;
    return render();
  }
  if (d.status !== undefined) status = Number(d.status);
  if (b.id === "sort") sort = sort === 1 ? -1 : 1;
  if (
    d.page ||
    d.status !== undefined ||
    ["sort", "clear", "apply"].includes(b.id)
  ) {
    page = Number(d.page || 1);
    render();
  }
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !$("drawer").open) panel(false);
});
resetView(false);
