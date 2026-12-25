import { createServer } from "node:http";
import { readFileSync } from "node:fs";

const files = new Map([
  ["/", ["index.html", "text/html"]],
  ["/freight.svg", ["freight.svg", "image/svg+xml"]],
  ["/app.js", ["app.js", "text/javascript"]],
  ["/style.css", ["style.css", "text/css"]],
]);
const server = createServer((req, res) => {
  const path = req.url.split("?")[0],
    asset = files.get(path);
  res.setHeader("Cache-Control", "no-store");
  if (path === "/api/tracking") {
    res.writeHead(503, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ message: "轨迹服务暂不可用" }));
    return;
  }
  if (!asset) {
    res.writeHead(404);
    res.end();
    return;
  }
  res.writeHead(200, { "Content-Type": asset[1] + "; charset=utf-8" });
  res.end(readFileSync(new URL(asset[0], import.meta.url)));
});
server.listen(Number(process.env.PORT ?? 4186), "127.0.0.1", () => {
  console.log(
    "仅本机访问，按 Ctrl+C 停止。\n用 UI Explorer 探索 http://127.0.0.1:" +
      server.address().port +
      "/ ，仅通过浏览器验收桌面端和手机宽度下的运单管理，附截图、复现步骤和 HTML 报告。",
  );
});
