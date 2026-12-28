const $ = (s) => document.querySelector(s);
const all = (s) => [...document.querySelectorAll(s)];
async function api(path) {
  const r = await fetch("/api/" + path);
  return r.json();
}
let shows = [],
  city = "全部城市",
  genre = "全部",
  mode = 0,
  search = "",
  sort = 0;
const likes = new Set();
const colors = [
  ["#dc513d", "#ffd57d", "#592436"],
  ["#efdfba", "#d64224", "#2e211d"],
  ["#243687", "#62dfd9", "#f9e4c4"],
  ["#2b482d", "#c5e661", "#ff9774"],
  ["#292744", "#fa9aaa", "#ffc978"],
  ["#dc95a0", "#4b244c", "#f6d8b3"],
  ["#5931a0", "#ffaf52", "#fff4c7"],
  ["#286767", "#c9ea89", "#fefadc"],
];
function poster(s) {
  const [bg, light, ink] = colors[s.id - 1];
  const n = Array.from({ length: 13 }, (_, i) => i);
  const drawing = [
    `<circle cx="223" cy="98" r="88" fill="${light}"/>${n.map((i) => `<path d="M96 ${106 + i * 7}h250" stroke="${bg}" stroke-width="${1 + i * 0.32}"/>`).join("")}<path d="M0 179L80 112 168 170 224 140 380 203V265H0Z" fill="${ink}"/>`,
    `<circle cx="130" cy="92" r="70" fill="${light}"/><path d="M300 0V215H174V100L194 82 175 77 210 40 210 0Z" fill="${ink}"/><path d="M204 70Q235 57 256 70Q231 83 204 70" fill="${bg}"/><circle cx="226" cy="69" r="6" fill="${ink}"/>`,
    n
      .map(
        (i) =>
          `<ellipse cx="202" cy="105" rx="125" ry="51" transform="rotate(${i * 12 + 14} 202 105)" fill="none" stroke="${i % 3 ? light : ink}" stroke-width="4"/>`,
      )
      .join(""),
    `<g transform="rotate(-14 190 110)"><path d="M31 80L339 24 310 155 42 185Z" fill="${light}"/><path d="M102 103Q160 208 254 98M108 84l30-17M201 78l36-7" stroke="${bg}" stroke-width="12" fill="none"/></g>`,
    `<circle cx="190" cy="107" r="84" fill="${light}"/><circle cx="225" cy="78" r="78" fill="${bg}"/>${n.map((i) => `<ellipse cx="190" cy="107" rx="151" ry="${8 + 3 * i}" transform="rotate(-27 190 107)" fill="none" stroke="${ink}"/>`).join("")}`,
    `<path d="M25 215V96A75 75 0 0 1 175 96V215Z" fill="${ink}"/><path d="M117 225V123A100 100 0 0 1 317 123V225Z" fill="${light}"/><circle cx="210" cy="107" r="44" fill="${bg}"/>`,
    n
      .map(
        (i) =>
          `<path transform="rotate(${i * 28} 180 112)" d="M180 112L290 0H370Z" fill="${light}"/>`,
      )
      .join(""),
    n
      .map(
        (i) =>
          `<path d="M-20 ${50 + i * 12} Q85 ${i * 14 - 70} 164 ${90 + i * 9} T390 ${50 + i * 13}" fill="none" stroke="${i % 2 ? light : ink}" stroke-width="5"/>`,
      )
      .join(""),
  ][s.id - 1];
  return `<svg viewBox="0 0 360 260" aria-hidden="true"><rect width="360" height="260" fill="${bg}"/>${drawing}<rect x="0" y="201" width="360" height="59" fill="${s.id === 1 ? ink : bg}"/><text x="19" y="241" fill="${s.id === 2 || s.id === 6 ? light : "#fff9ed"}" font-size="36" font-family="Georgia,serif" font-weight="bold" letter-spacing="-1">${s.poster}</text><text x="332" y="237" text-anchor="end" font-size="14" font-weight="bold" fill="${s.id === 2 || s.id === 6 ? light : "#fff9ed"}">07 / ${s.day}</text></svg>`;
}
function toggleRole(parent, button, key = "aria-pressed") {
  all(parent + " button").forEach((b) => b.setAttribute(key, b === button));
}
function render() {
  const list = shows.filter(
    (s) =>
      (mode !== 2 || likes.has(s.id)) &&
      (city === "全部城市" || s.city === city) &&
      (genre === "全部" || genre === s.genre) &&
      s.title.includes(search),
  );
  if (sort) list.sort((a, b) => sort * (a.price - b.price));
  $("#shows").innerHTML =
    list
      .map(
        (s) => `<article class="card">
 <button aria-label="查看${s.title}" class="poster" data-open="${s.id}">${poster(s)}<span class="genre">${s.genre}</span></button>
 <button class="like" data-like="${s.id}" aria-label="想看${s.title}" aria-pressed="${likes.has(s.id)}">${likes.has(s.id) ? "♥" : "♡"}</button>
 <h3>${s.title}</h3><p>07.${s.day}　${s.city} · ${s.hall}</p>
 <div class="ticket"><div><strong>¥${s.price}</strong> <small>起</small></div><button data-open="${s.id}" aria-label="${s.title}场次">选场次 ↗</button></div></article>`,
      )
      .join("") || '<p class="empty">没有符合条件的演出</p>';
}
let timeout;
function toast(s) {
  const node = $(".toast");
  node.hidden = false;
  node.textContent = s;
  clearTimeout(timeout);
  timeout = setTimeout(() => (node.hidden = true), 4200);
}
$("#shows").onclick = (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  if (b.dataset.like) {
    const id = +b.dataset.like;
    if (likes.has(id)) likes.delete(id);
    else {
      likes.add(id);
      $("#number").textContent = likes.size;
    }
    render();
  } else openShow(+b.dataset.open);
};
$("#feature").onclick = () => openShow(1);
$("#place").onclick = () => {
  const m = $("#cities");
  m.hidden = !m.hidden;
  $("#place").setAttribute("aria-expanded", !m.hidden);
};
function hideMenu() {
  $("#cities").hidden = true;
  $("#place").setAttribute("aria-expanded", false);
}
document.addEventListener("click", (e) => {
  if (!e.target.closest(".place")) hideMenu();
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") hideMenu();
});
$("#cities").onclick = (e) => {
  if (!e.target.matches("button")) return;
  city = e.target.textContent;
  $("#place").textContent = city + " ⌄";
  hideMenu();
  render();
};
all("#genres button").forEach(
  (b) =>
    (b.onclick = () => {
      genre = b.innerText;
      toggleRole("#genres", b);
      render();
    }),
);
$("#sort").onclick = () => {
  sort = sort === 1 ? -1 : 1;
  $("#sort").textContent = "价格排序 " + (sort === 1 ? "↑" : "↓");
  render();
};
$("#find").onclick = async () => {
  search = $(".search input").value.trim();
  await api("search?q=" + encodeURIComponent(search));
  if (!search) return;
  render();
};
$(".search input").onkeydown = (e) => {
  if (e.key === "Enter") $("#find").click();
};
all("nav button").forEach(
  (b, i) =>
    (b.onclick = async () => {
      mode = i;
      toggleRole("nav", b, "aria-selected");
      $("h2").textContent = ["近期演出", "演出日历", "我的想看"][i];
      $("#featured").hidden = i !== 0;
      $("#calendar").hidden = i !== 1;
      $("#shows").hidden = i === 1;
      $(".filters").hidden = i === 1;
      $(".search").hidden = i === 1;
      if (i === 1) {
        $("#calendar").innerHTML = "<p>加载日历中…</p>";
        await api("calendar");
        toast("演出日历已更新");
        $("#calendar").innerHTML = '<p class="empty">7 月没有演出</p>';
      } else render();
    }),
);
$("#close").onclick = () => $("dialog").close();
async function openShow(id) {
  const s = shows.find((x) => x.id === id);
  if (!s) return;
  let price = s.price,
    qty = 1,
    session = 0;
  const selected = new Set();
  $("#body").innerHTML =
    `<div class="showHead">${poster(s)}<div><h2>${s.title}</h2><p>${s.city} · ${s.hall}</p></div></div>
 <div role="tablist" class="sub"><button role="tab" aria-selected="true">演出介绍</button><button role="tab">场馆指南</button><button role="tab">观众评价</button><button role="tab">相似演出</button></div>
 <div id="tabbody"></div><h4>演出场次</h4><div class="sessions" aria-live="polite">正在获取场次…</div><h4>票档</h4>
 <div class="prices">${[0, 100, 200].map((v, i) => `<button aria-pressed="${i === 0}">${["C", "B", "A"][i]} 区 ¥${v + s.price}</button>`).join("")}</div>
 <div class="line"><h4>张数 <small>（每人限 4 张）</small></h4><div class="stepper"><button aria-label="减少票数">−</button><b id="qty">1</b><button aria-label="增加票数">+</button></div></div>
 <div id="seatView" hidden></div>
 <div class="actions"><strong class="total"></strong><button class="soft" id="seats">座位图</button><button class="hot" id="preview">费用预览</button></div>
 <div id="quote" hidden><label>优惠码 <input placeholder="输入优惠码" maxlength="12"></label><button id="promo">试算优惠</button><p role="status"></p></div>`;
  $("dialog").showModal();
  const body = $("#tabbody"),
    sessions = $(".sessions");
  const info = () => {
    body.innerHTML = `<p>${s.artist}　·　演出时长约 100 分钟</p><button id="rule" aria-expanded="false">入场须知 ⌄</button><p id="ruleText" hidden>开演前 30 分钟入场，对号入座。每个座位对应一张票。</p>`;
    $("#rule").onclick = () => {
      const t = $("#ruleText");
      t.hidden = !t.hidden;
      $("#rule").setAttribute("aria-expanded", !t.hidden);
    };
  };
  info();
  all(".sub button").forEach(
    (b, i) =>
      (b.onclick = async () => {
        toggleRole(".sub", b, "aria-selected");
        if (!i) return info();
        if (i === 1) {
          body.innerHTML = `<p>${s.hall}　·　南门检票</p><img alt="场馆入口示意图" src="/media/entrance.webp"><button id="map">场馆地图</button> <button id="bus">公共交通</button><p id="guide"></p>`;
          const guide = $("#guide");
          $("#map").onclick = async () => {
            guide.textContent = "加载地图中…";
            await api("venue/map?id=" + id);
          };
          $("#bus").onclick = async () => {
            guide.textContent = "查询路线中…";
            await api("venue/transport?id=" + id);
          };
        } else if (i === 2) {
          body.textContent = "加载评价中…";
          await api("reviews?show=" + id);
          body.textContent = "已有 0 条评价";
        } else {
          body.textContent = "查找相似演出中…";
          await api("similar?show=" + id);
        }
      }),
  );
  const total = () => {
    $(".total").textContent = "¥ " + price * qty;
    $("#qty").textContent = qty;
  };
  total();
  all(".prices button").forEach(
    (b, i) =>
      (b.onclick = () => {
        price = s.price + i * 100;
        toggleRole(".prices", b);
        if (qty === 1) total();
      }),
  );
  $(".stepper").firstElementChild.onclick = () => {
    qty = Math.max(1, qty - 1);
    total();
  };
  $(".stepper").lastElementChild.onclick = () => {
    if (qty <= 4) qty++;
    total();
  };
  $("#seats").onclick = async () => {
    const pane = $("#seatView");
    pane.hidden = !pane.hidden;
    if (pane.hidden) return;
    pane.textContent = "查询余座中…";
    const result = await api("availability?session=" + session);
    pane.innerHTML = `<div class="stage">舞台</div><div class="seats">${Array.from({ length: 16 }, (_, i) => `<button aria-pressed="false" class="${i % 3 === 1 ? "taken" : ""}" aria-label="${i + 1} 号座位 ${i % 3 === 1 ? "已售" : "可选"}">${i + 1}</button>`).join("")}</div><div class="legend">灰色已售　黑色已选　余 ${result.data.remaining} 座</div>`;
    pane.querySelectorAll("button").forEach(
      (b, i) =>
        (b.onclick = () => {
          if (selected.has(i)) selected.delete(i);
          else if (selected.size < qty) selected.add(i);
          b.setAttribute("aria-pressed", selected.has(i));
        }),
    );
  };
  $("#preview").onclick = async () => {
    const box = $("#quote");
    box.hidden = false;
    const path = "pricing?show=" + id + "&qty=" + qty;
    await Promise.all([api(path), api(path)]);
    box.querySelector("p").textContent =
      "票面合计 ¥" + price * qty + "，服务费 ¥0";
    box.scrollIntoView({ block: "nearest" });
  };
  $("#promo").onclick = async () => {
    const p = $("#quote p");
    await api("promo");
    p.textContent = "优惠已生效，立减 ¥30";
  };
  const r = await api("sessions?show=" + id);
  sessions.innerHTML = r.data
    .map(
      (h, i) => `<button aria-pressed="${i === 0}">07.${s.day}　${h}</button>`,
    )
    .join("");
  sessions.querySelectorAll("button").forEach(
    (b, i) =>
      (b.onclick = () => {
        session = i;
        toggleRole(".sessions", b);
      }),
  );
}
api("shows").then((r) => {
  shows = r.data;
  render();
});
Promise.all([api("cities"), api("cities")]).then(([r]) => {
  $("#cities").innerHTML = ["全部城市", ...r.data]
    .map((k) => `<button role="menuitem">${k}</button>`)
    .join("");
});
