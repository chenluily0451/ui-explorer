import { createServer } from "node:http";
import { once } from "node:events";
export async function fixture() {
  const server = createServer((req, res) => {
    if (req.url === "/stats") {
      res.writeHead(503);
      res.end();
      return;
    }
    if (req.url !== "/") {
      res.writeHead(204);
      res.end();
      return;
    }
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.end(`<!doctype html><title>区域销售</title>
<style>
body{background:#eef3f9;margin:0;color:#1e324b;font:16px system-ui}
main{margin:64px auto;width:75%;background:white;padding:40px;border-radius:16px}
button,input{background:#1559af;color:white;border:0;border-radius:8px;padding:14px 24px;font:inherit}
input{background:#f0f4fa;color:#182a40}section{margin-top:32px}h1{font-size:36px}
p{width:110px;white-space:nowrap;overflow:hidden}
aside{position:absolute;right:-80px;top:300px;background:#f5c96b;width:280px;padding:40px}
i{position:relative;display:inline-block}b{position:absolute;inset:0;background:#173a5c77}
</style><main><small>UI EXPLORER　/　演示环境</small><h1>区域销售概览</h1>
<button onclick="filters.hidden=false">更多筛选</button>
<button aria-expanded="false" onclick="trend.hidden=!trend.hidden;this.setAttribute('aria-expanded',String(!trend.hidden))">趋势</button>
<i><button>查看详情</button><b></b></i> <button>删除报表</button>
<section id="trend" hidden>最近 7 天 · 销售额
<div style="display:flex;gap:12px;align-items:end;margin:20px 0" id="bars"></div>
<button onclick="trend.hidden=true;document.querySelector('[aria-expanded]').setAttribute('aria-expanded','false')">收起</button></section>
<script>bars.innerHTML=[58,42,100,70,86,93,120].map(v=>'<div style="border-radius:4px;width:10%;background:#1b7f77;height:'+v+'px"></div>').join('')</script>
<section id="filters" hidden><input placeholder="搜索地区"><button onclick="result.hidden=false;console.error('demo-error');fetch('/stats')">查询</button>
<p>华东区全部门店销售明细</p></section>
<aside id="result" role="dialog" hidden>数据加载失败，请稍后再试</aside></main>`);
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const addr = server.address();
  if (!addr || typeof addr === "string") throw Error("Fixture startup failed");
  return { server, url: "http://127.0.0.1:" + addr.port };
}
import { parentPort } from "node:worker_threads";
if (parentPort) parentPort.postMessage((await fixture()).url);
