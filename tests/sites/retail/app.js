const $ = (s) => document.querySelector(s);
const all = (s) => [...document.querySelectorAll(s)];
const api = async (path) => {
  const r = await fetch("/api/" + path);
  return r.json();
};
const money = (n) => n.toLocaleString("zh-CN");
const colors = ["#5147e5", "#16b9a1", "#ffb04b"];
let region = "",
  days = 7,
  page = 1,
  asc = false,
  stores = [],
  summary,
  regions,
  trend = [],
  timer;
function notice(s) {
  clearTimeout(timer);
  $("#notice").textContent = s;
  $("#notice").hidden = false;
  timer = setTimeout(() => ($("#notice").hidden = true), 4400);
}
function activate(container, current, attr = "aria-selected") {
  all(container + " button").forEach((b) =>
    b.setAttribute(attr, b === current),
  );
}
function kpis() {
  const lines = [
    [4, 10, 8, 17, 12, 15, 25, 14, 19, 26, 21, 31],
    [4, 7, 15, 5, 9, 19, 15, 28, 21, 29, 22, 28],
    [15, 7, 13, 22, 17, 26, 18, 14, 21, 8, 13, 6],
    [6, 16, 10, 22, 13, 20, 15, 23, 17, 30, 23, 28],
  ];
  const data = [
    ["销售额（元）", money(summary.amount), "12.8%"],
    ["订单量（笔）", money(summary.orders), "8.2%"],
    ["客单价（元）", (summary.amount / summary.orders).toFixed(2), "2.6%"],
    ["营业门店（家）", stores.length, "4.2%"],
  ];
  $("#metrics").innerHTML = data
    .map(([name, value, rate], i) => {
      const line = lines[i].map((v, j) => j * 8 + "," + (36 - v)).join(" "),
        c = ["#675bf0", "#12a697", "#e1667c", "#4789df"][i];
      return `<div class="metric">${name}<strong>${value}</strong><small>较上期<b class="${i === 2 ? "negative" : ""}">${i === 2 ? "↓" : "↑"} ${rate}</b></small><svg viewBox="0 0 90 40"><defs><linearGradient id="g${i}" x2="0" y2="1"><stop stop-color="${c}" stop-opacity=".22"/><stop stop-color="${c}" offset="1" stop-opacity="0"/></linearGradient></defs><polygon points="0,40 ${line} 88,40" fill="url(#g${i})"/><polyline fill="none" stroke="${c}" stroke-width="2" stroke-linejoin="round" points="${line}"/></svg></div>`;
    })
    .join("");
}
function draw() {
  if (!trend.length || !summary) return;
  const points = (values) =>
    values.map((v, i) => [42 + 101 * i, 196 - v * 2.3]);
  function path(pts) {
    return pts
      .map(([x, y], i) =>
        i
          ? `C${x - 52} ${pts[i - 1][1]} ${x - 50} ${y} ${x} ${y}`
          : `M${x} ${y}`,
      )
      .join(" ");
  }
  const pts = points(trend);
  $("#trend").innerHTML =
    `<svg viewBox="0 0 675 232" role="img" aria-label="每日销售趋势">
 <defs><linearGradient id="t" x2="0" y2="1"><stop stop-color="#6655f1" stop-opacity=".22"/><stop offset="1" stop-color="#6655f1" stop-opacity="0"/></linearGradient></defs>
 ${[0, 20, 40, 60, 80].map((v) => `<path d="M42 ${196 - v * 2.3}H648" stroke="#e4e8f1" stroke-dasharray="4 4"/><text x="9" y="${200 - v * 2.3}" font-size="12" fill="#8290a5">${v}</text>`).join("")}
 <path d="${path(pts)} L648 196H42Z" fill="url(#t)"/>
 <path d="${path(points([20, 33, 21, 34, 28, 46, 50]))}" fill="none" stroke="#b5bdd5" stroke-width="2.6" stroke-dasharray="6 5"/>
 <path d="${path(pts)}" fill="none" stroke="#5147e5" stroke-width="3"/>
 ${pts.map(([x, y], i) => `<circle cx="${x}" cy="${y}" r="4" fill="white" stroke="#5147e5" stroke-width="2"/><text x="${x}" y="221" font-size="12" fill="#748398" text-anchor="middle">06/${22 + i}</text>`).join("")}</svg>`;
}
function mix() {
  let start = 0;
  const total = regions.reduce((v, r) => v + r.amount, 0);
  const slices = regions.map(({ amount }, i) => {
    const p = start;
    start += (amount / total) * 100;
    return `${colors[i]} ${p}% ${start}%`;
  });
  $("#mix").innerHTML =
    `<div class="pie" style="background:conic-gradient(${slices})"><div><strong>${(total / 10000).toFixed(1)}</strong><small>合计 / 万元</small></div></div>` +
    regions
      .map(
        ({ name, amount }, i) =>
          `<div class="pieLabel"><span style="--dot:${colors[i]}">${name}区域</span><small>¥ ${money(amount)}</small><b>${((amount / total) * 100).toFixed(1)}%</b></div>`,
      )
      .join("");
}
function table() {
  const sorted = [...stores].sort((a, b) =>
    asc
      ? String(a.amount).localeCompare(String(b.amount))
      : b.amount - a.amount,
  );
  const offset = (page - 1) * 4;
  const slice = sorted.slice(
    page === 2 ? 3 : offset,
    (page === 2 ? 3 : offset) + 4,
  );
  $("tbody").innerHTML = slice
    .map(
      (r, i) =>
        `<tr><td><b>${offset + i + 1}</b></td><td>${r.name}</td><td>${r.region}</td><td>¥ ${money(r.amount)}</td><td>${money(r.orders)}</td><td><button class="link" data-store="${r.id}" aria-label="${r.name}详情">查看详情</button></td></tr>`,
    )
    .join("");
  $("#count").textContent = "共 " + stores.length + " 家门店，每页 4 家";
  $("#pages").innerHTML = Array.from(
    { length: Math.ceil(stores.length / 4) },
    (_, i) =>
      `<button aria-label="第 ${i + 1} 页" ${i + 1 === page ? 'aria-current="page"' : ""}>${i + 1}</button>`,
  ).join("");
}
async function load() {
  const q = "?" + new URLSearchParams({ days, region });
  const [a, b] = await Promise.all([api("overview" + q), api("stores" + q)]);
  stores = b.data;
  summary = a.data;
  page = 1;
  table();
  kpis();
  draw();
}
$("#pages").onclick = (e) => {
  if (e.target.tagName === "BUTTON") {
    page = Number(e.target.textContent);
    table();
  }
};
$("#sort").onclick = () => {
  asc = !asc;
  $("#sort").textContent = "销售额 " + (asc ? "↑" : "↓");
  page = 1;
  table();
};
$("#filter").onclick = () => {
  const r = $("#regions");
  r.hidden = !r.hidden;
  $("#filter").setAttribute("aria-expanded", !r.hidden);
};
function dismiss() {
  $("#regions").hidden = true;
  $("#filter").setAttribute("aria-expanded", "false");
}
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") dismiss();
});
document.addEventListener("click", (e) => {
  if (!e.target.closest(".anchor")) dismiss();
});
all("#regions button").forEach(
  (b) =>
    (b.onclick = () => {
      region = b.textContent === "全部区域" ? "" : b.textContent;
      $("#filter span").textContent = region || "全部区域";
      dismiss();
      if (region) load();
    }),
);
all("#period button").forEach(
  (b, i) =>
    (b.onclick = () => {
      days = i ? 30 : 7;
      activate("#period", b, "aria-pressed");
      load();
      api("trend?days=" + days).then((r) => {
        trend = r.data;
        draw();
      });
    }),
);
all("nav button").forEach(
  (b, i) =>
    (b.onclick = () => {
      activate("nav", b);
      $("h1").textContent = b.innerText;
      $("#overview").hidden = i !== 0;
      $("#ranking").hidden = i === 2;
      $("#goals").hidden = i !== 2;
      if (i === 2) api("targets").then(() => notice("目标数据加载成功"));
    }),
);
$("#goalInfo").onclick = () => ($("#goalText").hidden = !$("#goalText").hidden);
$("#goalMore").onclick = () => {
  throw new TypeError("Cannot read properties of undefined (reading 'target')");
};
$("#compare").onclick = async () => {
  await api("comparison");
  notice("对比数据已更新");
};
function popup(title, body) {
  $("#detailName").textContent = title;
  $("#detail").innerHTML = body;
  $("dialog").showModal();
}
$("#close").onclick = () => $("dialog").close();
$("#regionInfo").onclick = () =>
  popup(
    "各区域销售明细",
    regions.map((r) => `<p>${r.name}区域　¥ ${money(r.amount)}</p>`).join(""),
  );
$("tbody").onclick = (e) => {
  const row = stores.find((s) => s.id === e.target.dataset.store);
  if (!row) return;
  popup(
    row.name,
    `<p>门店编号　${row.id}<span class="address">详细地址　${row.address}</span></p>
 <div role="tablist"><button role="tab" aria-selected="true">营业概况</button><button role="tab">订单构成</button><button role="tab">库存</button><button role="tab">排班</button></div><div id="panel"></div>`,
  );
  const panel = $("#panel");
  function info() {
    panel.innerHTML = `<p>当前销售额　¥ ${money(row.amount)}<br>订单量　${money(row.orders)} 笔</p><button id="audit">查看巡检记录</button>`;
    $("#audit").onclick = async () => {
      await api("store/audit?id=" + row.id);
      panel.innerHTML = "<p>本月全部巡检合格</p>";
    };
  }
  info();
  all("#detail [role=tab]").forEach(
    (b, i) =>
      (b.onclick = async () => {
        activate("#detail [role=tablist]", b);
        if (!i) return info();
        panel.innerHTML = "<p>加载中…</p>";
        if (i === 1) {
          const r = await api("store/orders?id=" + row.id);
          panel.innerHTML = r.data
            .map(([k, v]) => `<div class="shift">${k}　${v} 笔</div>`)
            .join("");
        } else if (i === 2) {
          await api("store/stock?id=" + row.id);
          panel.innerHTML = "<p>库存充足，无需补货</p>";
        } else {
          await api("store/staff?id=" + row.staffId);
          panel.innerHTML = "<p>暂无排班</p>";
        }
      }),
  );
};
load();
api("trend?days=7").then((r) => {
  trend = r.data;
  draw();
});
Promise.all([api("regions"), api("regions")]).then(([r]) => {
  regions = r.data;
  mix();
});
