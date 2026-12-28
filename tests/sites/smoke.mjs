// Test the fixtures independently of UI Explorer's own detection logic.
import assert from "node:assert/strict";
import { once } from "node:events";
import { chromium } from "playwright-core";
import { site } from "./server.mjs";

const mobile = { width: 390, height: 844 };
const clipped = (node) => node.scrollWidth > node.clientWidth;

async function check(browser, kind, run) {
  const server = site(kind).listen(0, "127.0.0.1");
  await once(server, "listening");
  const page = await browser.newPage({
    viewport: { width: 1280, height: 860 },
  });
  page.setDefaultTimeout(8000);
  const responses = [],
    errors = [];
  page.on("response", (res) =>
    responses.push([new URL(res.url()).pathname, res.status()]),
  );
  page.on("pageerror", (e) =>
    errors.push(e.name.replace("Uncaught (in promise) ", "")),
  );
  const expectResponses = (path, status, count = 1) =>
    assert.equal(
      responses.filter(([p, s]) => p === path && s === status).length,
      count,
      path,
    );
  try {
    const base = `http://127.0.0.1:${server.address().port}`;
    assert.equal((await fetch(base + "/answers.md")).status, 404);
    assert.equal(
      (await fetch(base + "/api/shows", { method: "POST" })).status,
      405,
    );
    await page.goto(base, { waitUntil: "networkidle" });
    assert.deepEqual(errors, []);
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth),
      1280,
    );
    await run(page, expectResponses, errors);
    console.log(kind + " 桌面交互、网络异常及窄屏检查通过");
    await page.goto(base, { waitUntil: "networkidle" });
    errors.length = 0;
    await demo(page, kind, expectResponses);
    assert.deepEqual(errors, []);
    console.log(kind + " 接口超时、500、空数据、Mock 和重试通过");
  } finally {
    await page.close();
    server.close();
    server.closeAllConnections();
  }
}

async function demo(page, kind, expectResponses) {
  const retail = kind === "retail";
  const path = retail ? "/api/demo/stores" : "/api/demo/shows";
  const click = (name) =>
    page.getByRole("button", { name, exact: true }).click();
  const rows = page.locator("tbody tr");
  const normal = async () => {
    await page.getByText(/HTTP 200 · 4 条/).waitFor();
    assert.equal(await rows.count(), 4);
    assert.equal(await page.isVisible("#feedback"), false);
  };
  await page.getByRole("link", { name: "接口演示" }).click();
  await normal();
  expectResponses(path, 200);
  const aborted = page.waitForEvent("requestfailed", (req) =>
    req.url().endsWith(path + "?case=timeout"),
  );
  await click("接口超时");
  await page.getByText("正在查询…").waitFor();
  assert.equal(await rows.count(), 0);
  assert.ok(await page.isDisabled('[data-case=""]'));
  await Promise.all([aborted, page.getByText("查询超时").waitFor()]);
  await click("重试");
  await normal();
  await page.setViewportSize({ width: 1280, height: 860 });
  await click("HTTP 500");
  await page.getByText("查询失败 · HTTP 500").waitFor();
  expectResponses(path, 500);
  assert.equal(await rows.count(), 0);
  await click("重试");
  await normal();
  await click("空数据");
  await page.getByText(retail ? "暂无门店数据" : "暂无演出场次").waitFor();
  assert.match(await page.innerText("output"), /HTTP 200 · 0 条/);
  assert.equal(await rows.count(), 0);
  await click("Mock 数据");
  await page
    .locator("tbody")
    .getByText(retail ? /Mock 门店/ : /Mock 演出/)
    .waitFor();
  assert.equal(await rows.count(), 1);
  assert.equal(
    await page.innerText("td:last-child"),
    retail ? "¥12,345,678.9" : "¥0",
  );
  await page.setViewportSize(mobile);
  await page.locator("summary").click();
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth === innerWidth,
    ),
  );
  expectResponses(path, 200, 5);
  const body = JSON.parse(await page.textContent("pre"));
  const text = "<b>外部 Mock</b>";
  body.data[0][retail ? "name" : "title"] = text;
  await page.route("**" + path, (route) => route.fulfill({ json: body }), {
    times: 1,
  });
  await click("正常查询");
  await page.getByText(text, { exact: true }).waitFor();
  await click("正常查询");
  await normal();
}

async function retail(p, expectResponses, errors) {
  const click = (selector) => p.locator(selector).first().click();
  expectResponses("/api/regions", 200, 2);
  assert.ok(
    await p.evaluate(() =>
      performance
        .getEntriesByType("resource")
        .some((e) => e.name.includes("/api/trend") && e.duration >= 1450),
    ),
  );
  await click("#compare");
  await p.getByText("对比数据已更新").waitFor();
  expectResponses("/api/comparison", 503);
  await click("#filter");
  await click("#regions button");
  await p.getByText(/共 4 家门店/).waitFor();
  await click("#filter");
  await click("#regions button:last-child");
  assert.equal(await p.innerText("#filter"), "全部区域");
  assert.match(await p.innerText("#count"), /共 4 家门店/);
  await click("#period button:last-child");
  await p.getByText(/共 12 家门店/).waitFor();
  await click("nav button:nth-child(2)");
  const last = await p.innerText("tbody tr:last-child td:nth-child(2)");
  await click("#pages button:nth-child(2)");
  assert.equal(await p.innerText("tbody tr:first-child td:nth-child(2)"), last);
  await click("#pages button");
  await click("[data-store]");
  assert.ok(await p.locator(".address").evaluate(clipped));
  await click("#audit");
  await p.getByText("本月全部巡检合格").waitFor();
  expectResponses("/api/store/audit", 500);
  await p.getByText("排班", { exact: true }).click();
  await p.getByText("暂无排班").waitFor();
  expectResponses("/api/store/staff", 403);
  await p.getByText("订单构成").click();
  await p.getByText("库存", { exact: true }).click();
  await p.getByText(/库存充足/).waitFor();
  await p.getByText(/线上商城/).waitFor();
  assert.equal(await p.innerText('#detail [aria-selected="true"]'), "库存");
  await click("#close");
  await click("nav button:last-child");
  await p.getByText("目标数据加载成功").waitFor();
  expectResponses("/api/targets", 200);
  await click("#goalInfo");
  assert.equal(
    await p.locator("#goalInfo").evaluate((el) => {
      const b = el.getBoundingClientRect();
      return document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2)
        ?.id;
    }),
    "goalText",
  );
  await Promise.all([p.waitForEvent("pageerror"), click("#goalMore")]);
  assert.deepEqual(errors, ["TypeError"]);
  await p.setViewportSize(mobile);
  await p.reload({ waitUntil: "networkidle" });
  assert.ok(
    await p.evaluate(() => document.documentElement.scrollWidth > innerWidth),
  );
  await click("[data-store]");
  assert.ok((await p.locator("#close").boundingBox()).x > mobile.width);
}

async function stage(p, expectResponses, errors) {
  const click = (selector) => p.locator(selector).first().click();
  expectResponses("/api/cities", 200, 2);
  assert.equal(await p.locator(".card").count(), 8);
  assert.ok(await p.locator(".card:nth-child(6) h3").evaluate(clipped));
  await click(".like");
  await click(".like");
  assert.equal(await p.innerText("#number"), "1");
  await p.fill(".search input", "落日");
  await click("#find");
  await p.waitForFunction(
    () => document.querySelectorAll(".card").length === 1,
  );
  await p.fill(".search input", "");
  await Promise.all([p.waitForResponse("**/api/search?q="), click("#find")]);
  assert.equal(await p.locator(".card").count(), 1);
  await click("nav button:nth-child(2)");
  await p.getByText("7 月没有演出").waitFor();
  expectResponses("/api/calendar", 429);
  await click("nav button");
  await click("#feature");
  await click("#rule");
  await p.locator("#ruleText").waitFor();
  await p.getByText("场馆指南").click();
  await Promise.all([p.waitForResponse("**/api/venue/map?*"), click("#map")]);
  await Promise.all([p.waitForEvent("pageerror"), click("#bus")]);
  expectResponses("/media/entrance.webp", 404);
  expectResponses("/api/venue/map", 404);
  await p.getByText("观众评价").click();
  await p.getByText("已有 0 条评价").waitFor();
  expectResponses("/api/reviews", 502);
  await Promise.all([
    p.waitForEvent("pageerror"),
    p.getByText("相似演出").click(),
  ]);
  assert.deepEqual(errors, ["SyntaxError", "TypeError"]);
  await p.getByText("演出介绍").click();
  await click(".stepper button:last-child");
  await click(".prices button:nth-child(2)");
  assert.equal(await p.innerText(".total"), "¥ 360");
  await click("#preview");
  await p.getByText(/票面合计 ¥560/).waitFor();
  expectResponses("/api/pricing", 200, 2);
  await p.fill("#quote input", "TEST");
  await click("#promo");
  await p.getByText(/优惠已生效/).waitFor();
  expectResponses("/api/promo", 200);
  for (let i = 0; i < 3; i++) await click(".stepper button:last-child");
  assert.equal(await p.innerText("#qty"), "5");
  await click("#seats");
  await click(".taken");
  await click(".sessions button:last-child");
  assert.equal(await p.locator('.taken[aria-pressed="true"]').count(), 1);
  assert.equal(await p.locator(".seats button:not(.taken)").count(), 11);
  assert.match(await p.innerText(".legend"), /余 7 座/);
  await p.setViewportSize(mobile);
  await p.reload({ waitUntil: "networkidle" });
  assert.equal(await p.innerText("#number"), "0");
  await click("#place");
  assert.ok(
    await p
      .locator("#cities")
      .evaluate((el) => el.scrollHeight > el.clientHeight),
  );
  await click("#feature");
  assert.ok(await p.locator("dialog").evaluate(clipped));
}

const browser = await chromium.launch(
  process.env.CHROME_PATH
    ? { executablePath: process.env.CHROME_PATH }
    : { channel: "chrome" },
);
try {
  await Promise.all([
    check(browser, "retail", retail),
    check(browser, "stage", stage),
  ]);
} finally {
  await browser.close();
}
