const retail = document.documentElement.dataset.site === "retail";
const endpoint = retail ? "/api/demo/stores" : "/api/demo/shows";
const columns = retail
  ? { name: "门店名称", region: "区域", orders: "订单量", amount: "销售额" }
  : { title: "演出名称", city: "城市", hall: "场馆", price: "票价" };
const example = retail
  ? { name: "自定义门店", region: "华南", orders: 12, amount: 888.5 }
  : { title: "自定义演出", city: "上海", hall: "滨江剧场", price: 0 };
const $ = (selector) => document.querySelector(selector);
const brand = retail ? "澄川零售" : "暮场 MUTO";
$("#brand").textContent = brand;
$("h1").textContent = retail ? "门店销售查询" : "演出场次查询";
document.title = brand + " · 接口演示";
$("#endpoint").textContent = "GET " + endpoint;
$("pre").textContent = JSON.stringify(
  { success: true, data: [example] },
  null,
  2,
);
for (const label of Object.values(columns)) {
  const th = document.createElement("th");
  th.textContent = label;
  $("thead tr").append(th);
}

function renderRows(data) {
  for (const item of data) {
    const row = $("tbody").insertRow();
    for (const [key, label] of Object.entries(columns)) {
      const cell = row.insertCell();
      cell.dataset.label = label;
      const value = item[key];
      const currency = key === "amount" || key === "price";
      cell.textContent =
        typeof value === "number"
          ? (currency ? "¥" : "") + value.toLocaleString("zh-CN")
          : (value ?? "—");
    }
  }
  $("table").hidden = false;
}

function feedback(title, hint = "", retry = false) {
  $("#message").textContent = title;
  $("#hint").textContent = hint;
  $("#retry").hidden = !retry;
  $("#feedback").hidden = false;
}

const buttons = document.querySelectorAll("[data-case]");
async function query(scenario = "") {
  const controller = new AbortController();
  const start = performance.now();
  const timer = setTimeout(() => controller.abort(), 4000);
  for (const button of buttons) {
    button.disabled = true;
    button.setAttribute("aria-pressed", button.dataset.case === scenario);
  }
  $("section").setAttribute("aria-busy", "true");
  $("tbody").replaceChildren();
  $("table").hidden = true;
  $("output").textContent = "请求中";
  feedback("正在查询…");
  let status;
  try {
    const response = await fetch(
      endpoint + (scenario ? "?case=" + scenario : ""),
      {
        signal: controller.signal,
      },
    );
    status = "HTTP " + response.status;
    if (!response.ok) {
      feedback("查询失败 · " + status, "查询服务暂不可用，请稍后重试。", true);
      return;
    }
    const body = await response.json();
    const rows = Array.isArray(body) ? body : body?.data;
    if (
      body?.success === false ||
      !Array.isArray(rows) ||
      rows.some((row) => !row || typeof row !== "object" || Array.isArray(row))
    ) {
      feedback("查询失败", "请检查接口返回的数据格式或业务状态。", true);
      return;
    }
    status += " · " + rows.length + " 条";
    if (!rows.length) {
      feedback(
        retail ? "暂无门店数据" : "暂无演出场次",
        "可点击「正常查询」重新获取数据。",
      );
      return;
    }
    renderRows(rows);
    $("#feedback").hidden = true;
  } catch (error) {
    if (controller.signal.aborted) {
      status = "客户端超时";
      feedback("查询超时", "等待超过 4 秒，请重试。", true);
    } else if (error instanceof SyntaxError) {
      feedback("查询失败", "响应不是有效的 JSON。", true);
    } else {
      // Fetch hides the specific network error, including an injected timeout.
      status = "网络异常";
      feedback("连接失败或请求超时", "请检查网络后重试。", true);
    }
  } finally {
    clearTimeout(timer);
    $("output").textContent =
      status + " · " + Math.round(performance.now() - start) + " ms";
    $("section").setAttribute("aria-busy", "false");
    for (const button of buttons) button.disabled = false;
  }
}
for (const button of buttons) {
  button.onclick = () => query(button.dataset.case);
}
$("#retry").onclick = () => query();
query();
