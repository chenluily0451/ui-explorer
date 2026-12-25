import { spawn, spawnSync } from "node:child_process";
import { createServer, createConnection } from "node:net";
import { homedir } from "node:os";
import { join } from "node:path";
import { openSync, closeSync, existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Session } from "./browser.ts";
import { collect, type Packet, type Message } from "./signals.ts";
import { scanFrame, actFrame, cssEvidence } from "./frames.ts";
import { budget } from "./explore.ts";
import { dir } from "./browser.ts";
import { setTimeout as wait } from "node:timers/promises";

// A single browser connection per run so interactive Chrome permission is
// requested once. The socket is local to the private 0700 run directory.
const socket = "chrome.sock";
export async function attach(s: Session) {
  const child = spawn(
    process.execPath,
    [fileURLToPath(import.meta.url), "serve"],
    { cwd: dir(s), stdio: "ignore", detached: true },
  );
  child.unref();
  for (let i = 0; i < 3500; i++) {
    if (existsSync(dir(s) + "/" + socket)) return;
    if (child.exitCode === 6)
      throw Error("文件选择已超时（5 分钟），未连接 Chrome。");
    if (child.exitCode === 7) throw Error("已取消选择，未连接 Chrome。");
    if (child.exitCode === 4)
      throw Error(
        "未获准读取指定的 Chrome 调试入口。请检查所选文件或改用隔离窗口。",
      );
    if (child.exitCode === 5)
      throw Error(
        "请在 Chrome 打开 chrome://inspect/#remote-debugging 并启用远程调试。",
      );
    if (child.exitCode === 3)
      throw Error("连接超时，请核对 Chrome 的连接确认弹窗。");
    if (child.exitCode !== null)
      throw Error(
        child.exitCode === 2
          ? "请保留一个与目标域名和路径匹配的 Chrome 标签页后重试。"
          : "Enable chrome://inspect/#remote-debugging and allow the connection.",
      );
    await wait(100);
  }
  child.kill();
  throw Error("Chrome attachment timed out");
}
export async function request(
  s: Session,
  op: string,
  ...args: string[]
): Promise<any> {
  // Relative name avoids the short Unix-domain path limit on macOS.
  const cwd = process.cwd();
  process.chdir(dir(s));
  const stream = (() => {
    try {
      return createConnection(socket);
    } finally {
      process.chdir(cwd);
    }
  })();
  stream.setTimeout(20000, () =>
    stream.destroy(Error("Chrome connection timeout")),
  );
  stream.write(JSON.stringify({ op, args, scopes: s.scopes }) + "\n");
  let body = "";
  for await (const chunk of stream.setEncoding("utf8")) body += chunk;
  const reply = JSON.parse(body);
  if (reply.error) throw Error(reply.error);
  return reply.result;
}
// Only accept the exact local Chrome metadata file explicitly selected by
// the user. Keep the endpoint inside this worker, never in argv or reports.
export function localEndpoint(raw: string) {
  const m = /^(\d{1,5})\r?\n(\/devtools\/browser\/[a-f0-9-]{36})$/i.exec(
    raw.trim(),
  );
  if (!m || Number(m[1]) < 1 || Number(m[1]) > 65535)
    throw Error("Invalid local Chrome endpoint");
  return "ws://127.0.0.1:" + m[1] + m[2];
}
function chromeEndpoint() {
  const endpoint = new URL("remote-debugging://chrome");
  const custom = process.env.UI_EXPLORER_CHROME_DIR;
  if (custom) endpoint.searchParams.set("userDataDir", custom);
  if (process.platform !== "darwin" || custom) return endpoint.href;
  const directory = join(
    homedir(),
    "Library/Application Support/Google/Chrome",
  );
  try {
    closeSync(openSync(join(directory, "DevToolsActivePort"), "r"));
    return endpoint.href;
  } catch (error) {
    if (
      !["EPERM", "EACCES"].includes((error as NodeJS.ErrnoException).code || "")
    )
      process.exit(5);
  }
  const picker = spawnSync(
    "/usr/bin/osascript",
    [
      "-l",
      "JavaScript",
      "-e",
      `
 ObjC.import("AppKit");
 function run(argv){
  const directory=argv[0];
  const app=$.NSApplication.sharedApplication;
  app.activateIgnoringOtherApps(true);
  const panel=$.NSOpenPanel.openPanel;
  panel.title="UI Explorer";
  panel.message="请选中 DevToolsActivePort 文件，授权 UI Explorer 连接本机 Chrome。只读取这个文件，可取消。";
  panel.prompt="允许读取";
  panel.directoryURL=$.NSURL.fileURLWithPath(directory);
  panel.canChooseDirectories=false;
  panel.allowsMultipleSelection=false;
  if(panel.runModal!==1)return "cancel";
  if(ObjC.unwrap(panel.URL.path)!==directory+"/DevToolsActivePort")return "";
  const raw=$.NSString.stringWithContentsOfURLUsedEncodingError(panel.URL,null,null);
  return ObjC.unwrap(raw)||"";
 }`,
      directory,
    ],
    { encoding: "utf8", timeout: 300000, maxBuffer: 4096 },
  );
  if ((picker.error as NodeJS.ErrnoException | undefined)?.code === "ETIMEDOUT")
    process.exit(6);
  if (picker.stdout?.trim() === "cancel") process.exit(7);
  if (picker.status !== 0 || !picker.stdout?.trim()) process.exit(4);
  return localEndpoint(picker.stdout);
}
async function serve() {
  const { chromium } = await import("playwright-core");
  const session = JSON.parse(readFileSync("session.json", "utf8")) as Session;
  const browser = await chromium.connectOverCDP(
    session.attached ? chromeEndpoint() : session.ws,
    {
      noDefaults: true,
      timeout: 40000,
    },
  );
  const match = (raw: string) => {
    const u = URL.parse(raw);
    return (
      !!u &&
      u.origin === session.origin &&
      (!session.attached || u.pathname === session.attached) &&
      (!session.route || u.hash.split("?")[0] === session.route)
    );
  };
  const tabs = [];
  for (const page of browser.contexts().flatMap((c) => c.pages())) {
    if (!match(page.url())) continue;
    if (!session.attached) {
      const client = await page.context().newCDPSession(page);
      const { targetInfo } = await client
        .send("Target.getTargetInfo")
        .finally(() => client.detach());
      if (targetInfo.targetId !== session.tab) continue;
    }
    tabs.push(page);
  }
  if (tabs.length !== 1) {
    await browser.close();
    process.exit(2);
  }
  const page = tabs[0];
  const client = await page.context().newCDPSession(page);
  // Keep interception alive across CLI calls, including debounced writes.
  // Abort unknown POSTs too. A block is a test limitation, not a product failure.
  const prevented: string[] = [];
  if (session.deep) {
    await page.route("**/*", async (route) => {
      const req = route.request();
      if (["GET", "HEAD", "OPTIONS"].includes(req.method()))
        return route.continue();
      if (prevented.length < 50)
        prevented.push("深度模式已拦截 " + req.method() + " 请求");
      await route.abort("blockedbyclient");
    });
  }
  let resized = false;
  let closing = false;
  let requestId = 0,
    messageId = 0;
  const packets: Packet[] = [],
    messages: Message[] = [];
  function network(method: string, url: string, status: string, kind: string) {
    if (!match(page.url())) return;
    packets.push({
      requestId: ++requestId,
      method,
      url,
      status,
      api: ["fetch", "xhr"].includes(kind),
    });
    if (packets.length > 500) packets.shift();
  }
  page.on("response", (res) =>
    network(
      res.request().method(),
      res.url(),
      String(res.status()),
      res.request().resourceType(),
    ),
  );
  page.on("requestfailed", (req) =>
    network(req.method(), req.url(), "failed", req.resourceType()),
  );
  function error() {
    if (!match(page.url())) return;
    messages.push({ id: ++messageId, type: "error" });
    if (messages.length > 100) messages.shift();
  }
  page.on("pageerror", error);
  page.on("console", (m) => {
    if (m.type() === "error") error();
  });
  async function disconnect() {
    if (closing) return;
    closing = true;
    server.close();
    if (session.deep)
      await page.unrouteAll({ behavior: "wait" }).catch(() => {});
    if (resized)
      await client.send("Emulation.clearDeviceMetricsOverride").catch(() => {});
    await client.detach().catch(() => {});
    // This is a CDP connection, never issue Browser.close or close the tab.
    await browser.close();
  }
  async function handle(line: string) {
    const { op, args, scopes = [] } = JSON.parse(line);
    if (op === "finish") {
      await disconnect();
      return true;
    }
    if (op === "guard" && session.deep) return prevented.splice(0);
    if (page.isClosed() || !match(page.url()))
      throw Error("Attached page moved or closed");
    const s = { ...session, scopes };
    if (
      !session.attached &&
      !["click", "hover", "pan", "scroll", "escape"].includes(op)
    )
      throw Error("Unsupported operation");
    if (op === "scan") {
      const view = await scanFrame(s, page);
      const observation = collect(
        packets,
        messages,
        args[0] ? JSON.parse(args[0]) : undefined,
      );
      return { view, observation, styles: await cssEvidence(s, view, page) };
    }
    if (op === "cursor")
      return { request: requestId, message: messageId, pending: [] };

    if (op === "shot" && /^step-\d{3}\.png$/.test(args[0])) {
      const bytes = await page.screenshot({ timeout: 5000, scale: "css" });
      if (!match(page.url())) throw Error("Target moved");
      const { writeFileSync } = await import("node:fs");
      writeFileSync(args[0], bytes, { mode: 0o600 });
      return true;
    }
    if (op === "resize") {
      resized = true;
      await client.send("Emulation.setDeviceMetricsOverride", {
        width: Number(args[0]),
        height: Number(args[1]),
        deviceScaleFactor: 1,
        mobile: false,
      });
      return true;
    }
    if (
      !["click", "hover", "type", "escape", "scroll"].includes(op) &&
      !(session.deep && op === "pan")
    )
      throw Error("Unsupported operation");
    await actFrame(s, op, args[0], args[1], page);
    return true;
  }
  const server = createServer((stream) => {
    stream.on("error", () => {});
    let data = "";
    stream.setEncoding("utf8").on("data", (chunk) => {
      data += chunk;
      if (!data.includes("\n")) return;
      stream.pause();
      void handle(data).then(
        (result) => stream.end(JSON.stringify({ result })),
        (err) => {
          const detail = String(err.message).match(
            /Unexpected iframe origin|Outside (test origin|frame scope)|covered|stale|Unsupported iframe transform|Attached page moved or closed/i,
          );
          stream.end(
            JSON.stringify({
              error:
                detail?.[0] ??
                "Attached Chrome action failed. Check target and scan again.",
            }),
          );
        },
      );
    });
  });
  server.listen(socket);
  const timer = setTimeout(
    () => void disconnect(),
    budget(session.deep).minutes * 60000 + 10000,
  );
  timer.unref();
  browser.on("disconnected", () => {
    clearTimeout(timer);
    if (server.listening) server.close();
  });
}
if (
  process.argv[1] === fileURLToPath(import.meta.url) &&
  process.argv[2] === "serve"
)
  serve().catch((e) => process.exit(e.name === "TimeoutError" ? 3 : 1));
