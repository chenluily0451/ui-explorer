import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const stores = [
  [
    "上海西岸滨江旗舰店",
    "华东",
    "徐汇区龙腾大道 1128 号西岸艺术中心一层北区 B-12 铺",
  ],
  ["杭州湖滨银泰店", "华东"],
  ["深圳湾万象城店", "华南"],
  ["北京朝阳大悦城店", "华北"],
  ["广州天河城店", "华南"],
  ["南京新街口店", "华东"],
  ["北京三里屯店", "华北"],
  ["厦门白城店", "华南"],
  ["天津滨江道店", "华北"],
  ["苏州工业园区店", "华东"],
  ["佛山岭南天地店", "华南"],
  ["青岛市南店", "华北"],
].map(([name, region, address], i) => ({
  id: "CC" + (1068 + i),
  name,
  region,
  address: address || name + " · 商业中心 " + (i + 1) + " 层",
  amount: [
    186960, 159600, 142600, 130200, 116800, 112000, 98600, 94600, 76200, 69700,
    56480, 39900,
  ][i],
  orders: [1362, 1206, 1089, 990, 894, 882, 852, 807, 759, 708, 576, 355][i],
}));
const shows = [
  ["落日航线", "音乐", "上海", "西岸露天剧场", 12, 180, "SUNSET", "琥珀乐团"],
  ["白昼之下", "戏剧", "杭州", "运河小剧场", 13, 120, "DAYLIGHT", "岛屿剧团"],
  ["跃入深蓝", "舞蹈", "上海", "北外滩艺术中心", 15, 220, "PLUNGE", "青蓝舞社"],
  [
    "周五不加班",
    "喜剧",
    "上海",
    "河岸喜剧空间",
    18,
    99,
    "OFF DUTY",
    "漫游俱乐部",
  ],
  [
    "月亮的背面",
    "音乐",
    "杭州",
    "天目里音乐厅",
    21,
    160,
    "LUNAR",
    "黎明合奏团",
  ],
  [
    "我们在夏天的尽头重新相遇",
    "戏剧",
    "上海",
    "滨江戏剧中心",
    24,
    280,
    "REUNION",
    "木棉剧场",
  ],
  ["漫长假期", "喜剧", "杭州", "天街喜剧中心", 25, 88, "VACATION", "喜乐班"],
  ["风的形状", "舞蹈", "上海", "黄浦实验剧场", 27, 198, "BREEZE", "方圆舞团"],
].map(([title, genre, city, hall, day, price, poster, artist], i) => ({
  id: i + 1,
  title,
  genre,
  city,
  hall,
  day,
  price,
  poster,
  artist,
}));
const ok = (data = {}, delay = 70) => [200, { success: true, data }, delay];
const fail = (status, message) => [status, { success: false, message }, 100];

function demo(rows, mock, scenario) {
  switch (scenario) {
    case "timeout":
      // The client gives up after 4 seconds. Closing the request cancels the timer.
      return ok(rows, 8000);
    case "500":
      return fail(500, "查询服务暂不可用");
    case "empty":
      return ok([]);
    case "mock":
      return ok([mock]);
    case null:
      return ok(rows.slice(0, 4), 350);
    default:
      return fail(400, "未知演示场景");
  }
}

function retail(path, q) {
  const days = Number(q.get("days")) === 30 ? 30 : 7;
  const region = q.get("region");
  const rows = stores
    .filter((s) => !region || s.region === region)
    .map((s) => ({
      ...s,
      amount: s.amount * (days === 30 ? 4 : 1),
      orders: s.orders * (days === 30 ? 4 : 1),
    }));
  switch (path) {
    case "/api/demo/stores":
      return demo(
        stores,
        {
          name: "Mock 门店 · 上海徐汇西岸滨江艺术中心限时体验旗舰店",
          region: "华东",
          amount: 12345678.9,
          orders: 0,
        },
        q.get("case"),
      );
    case "/api/stores":
      return ok(rows);
    case "/api/overview":
      return ok({
        amount: rows.reduce((v, r) => v + r.amount, 0),
        orders: rows.reduce((v, r) => v + r.orders, 0),
      });
    case "/api/trend":
      return ok([31, 44, 38, 59, 49, 70, 63], 1550);
    case "/api/regions":
      return ok(
        ["华东", "华南", "华北"].map((name) => ({
          name,
          amount: stores
            .filter((s) => s.region === name)
            .reduce((v, s) => v + s.amount, 0),
        })),
      );
    case "/api/comparison":
      return fail(503, "对比服务繁忙");
    case "/api/targets":
      return [200, { success: false, message: "未配置区域目标" }, 120];
    case "/api/store/staff":
      return fail(403, "不可查看排班");
    case "/api/store/stock":
      return [200, { code: 500, message: "库存服务暂不可用" }, 80];
    case "/api/store/audit":
      return fail(500, "巡检服务异常");
    case "/api/store/orders":
      return ok(
        [
          ["线上商城", 986],
          ["门店自提", 352],
          ["到店零售", 1057],
        ],
        2250,
      );
  }
}
function stage(path, q) {
  switch (path) {
    case "/api/demo/shows":
      return demo(
        shows,
        {
          title: "Mock 演出 · 穿过城市的夜晚与星河巡回音乐会特别加场",
          city: "杭州",
          hall: "运河小剧场",
          price: 0,
        },
        q.get("case"),
      );
    case "/api/shows":
      return ok(shows);
    case "/api/cities":
      return ok(["上海", "杭州"]);
    case "/api/sessions":
      return ok(["14:00", "19:30"], 1300);
    case "/api/calendar":
      return fail(429, "稍后重试");
    case "/api/venue/map":
      return fail(404, "场地图暂缺");
    case "/api/venue/transport":
      return [200, '{"success":true,"data":', 80];
    case "/api/availability":
      return ok({ remaining: 7 }, 3400);
    case "/api/pricing":
      return ok({ fee: 0 });
    case "/api/promo":
      return [200, { success: false, message: "活动已结束" }, 150];
    case "/api/reviews":
      return [502, { success: false, message: "评论加载失败" }, 180];
    case "/api/similar":
      return [0];
    case "/api/search":
      return ok(shows.filter((s) => s.title.includes(q.get("q") || "")));
  }
}

export function site(kind) {
  if (!["retail", "stage"].includes(kind)) throw Error("Unknown site");
  const files = new Map([
    ["/", [kind + "/index.html", "text/html"]],
    ["/app.js", [kind + "/app.js", "text/javascript"]],
    ["/style.css", [kind + "/style.css", "text/css"]],
    ["/demo", ["demo/index.html", "text/html"]],
    ["/demo/app.js", ["demo/app.js", "text/javascript"]],
    ["/demo/style.css", ["demo/style.css", "text/css"]],
  ]);
  return createServer((req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    if (req.method !== "GET") {
      res.writeHead(405);
      res.end();
      return;
    }
    const url = URL.parse(req.url, "http://localhost");
    if (!url) {
      res.writeHead(400);
      res.end();
      return;
    }
    const path = url.pathname;
    function send(status, body, mime) {
      const bytes = Buffer.from(body);
      res.writeHead(status, {
        "Content-Type": mime + "; charset=utf-8",
        "Content-Length": bytes.length,
      });
      res.end(bytes);
    }
    if (files.has(path)) {
      const [file, mime] = files.get(path);
      const body = readFileSync(new URL(file, import.meta.url), "utf8");
      send(200, path === "/demo" ? body.replace("{{site}}", kind) : body, mime);
      return;
    }
    const result = (kind === "retail" ? retail : stage)(path, url.searchParams);
    if (!result) {
      send(404, "Not found", "text/plain");
      return;
    }
    const [status, data, delay] = result;
    if (!status) {
      res.destroy();
      return;
    }
    const timer = setTimeout(
      () =>
        send(
          status,
          typeof data === "string" ? data : JSON.stringify(data),
          "application/json",
        ),
      delay,
    );
    res.once("close", () => clearTimeout(timer));
  });
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const mode = process.argv[2];
  const servers = [];
  for (const [kind, title, port] of [
    ["retail", "澄川零售", process.env.RETAIL_PORT || 4187],
    ["stage", "暮场演出", process.env.STAGE_PORT || 4188],
  ]) {
    if (mode && mode !== kind) continue;
    const server = site(kind);
    servers.push(server);
    server.on("error", (e) => {
      console.error(title + " 启动失败 " + e.message);
      process.exitCode = 1;
      servers.forEach((s) => s.close());
    });
    server.listen(Number(port), "127.0.0.1", () =>
      console.log(title + "  http://127.0.0.1:" + server.address().port + "/"),
    );
  }
  console.log("仅本机可见，使用模拟数据。刷新重置，Ctrl+C 停止。");
}
