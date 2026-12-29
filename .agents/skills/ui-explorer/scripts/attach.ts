import { matchLogin } from "./login.ts";
import { simulation } from "./signals.ts";
import { injection } from "./scenarios.ts";
import { DashboardGate, isFormOp } from "./forms.ts";
import { spawn, spawnSync } from "node:child_process";
import { createServer, createConnection } from "node:net";
import { homedir } from "node:os";
import { join } from "node:path";
import { openSync, closeSync, existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Session } from "./browser.ts";
import { monitor } from "./network.ts";
import { MotionCapture } from "./motion.ts";
import {
  scanFrame,
  actFrame,
  cssEvidence,
  type PointerTrack,
} from "./frames.ts";
import { limitsFor } from "./limits.ts";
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
      (session.route === undefined || u.hash.split("?")[0] === session.route)
    );
  };
  const tabs = [];
  for (const page of browser.contexts().flatMap((c) => c.pages())) {
    if (
      !match(page.url()) &&
      (session.attached || page.url() !== "about:blank#" + session.id)
    )
      continue;
    if (!session.attached) {
      const client = await page.context().newCDPSession(page);
      const { targetInfo } = await client
        .send("Target.getTargetInfo")
        .finally(() => client.detach());
      if (targetInfo.targetId !== session.tab) continue;
      if (session.loginPath && !matchLogin(session, page.url())) continue;
    }
    tabs.push(page);
  }
  if (tabs.length !== 1) {
    await browser.close();
    process.exit(2);
  }
  const page = tabs[0];
  const client = await page.context().newCDPSession(page);
  const gate = new DashboardGate(session.createPolicy);
  const network = monitor(page, session, match);
  if (
    session.deep &&
    (session.attached ||
      session.sitePolicy ||
      session.diagnostics?.rules?.some((r) => r.readOnlyPost) ||
      !session.monitoring)
  )
    await network.protect();
  // Keep the override on this target's CDP session across CLI and MCP calls.
  // Never change the network conditions of a user's attached Chrome.
  let abortTarget: ((url: URL) => boolean) | undefined;
  async function conditions(mode: string, path: string) {
    const next = simulation(mode, path);
    if (next?.mode === "abort") {
      const target = (url: URL) =>
        url.origin === session.origin && url.pathname === next.path;
      await page.route(target, (route) => route.abort("failed"));
      abortTarget = target;
    } else if (abortTarget) {
      await page.unroute(abortTarget);
      abortTarget = undefined;
    } else {
      // Slow 3G: 400 kbit/s in both directions, 2 seconds minimum latency.
      const slow = next?.mode === "slow";
      await client.send("Network.emulateNetworkConditions", {
        offline: next?.mode === "offline",
        latency: slow ? 2000 : 0,
        downloadThroughput: slow ? 50000 : -1,
        uploadThroughput: slow ? 50000 : -1,
      });
    }
  }
  let resized = false,
    closing = false;
  const motion = new MotionCapture();
  const pointer: PointerTrack = {};
  async function disconnect() {
    if (closing) return;
    closing = true;
    server.close();
    network.cancelPending();
    await motion.finish();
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
    if (op === "motion") return await motion.finish();
    if (op === "guard" && session.deep) return network.guard();
    if (op === "drain") return network.read(JSON.parse(args[0]));
    if (op === "begin") return network.begin(Number(args[0]), args[1]);
    if (op === "simulating") return network.simulating();
    if (op === "simulate" && args[0] === "reset") {
      await network.simulate();
      return !page.isClosed() && match(page.url());
    }
    if (page.isClosed() || !match(page.url()))
      throw Error("Attached page moved or closed");
    if (op === "simulate" && !scopes.length) {
      await network.simulate(injection(args[0], args[1]), Number(args[2]));
      return true;
    }
    if (op === "protect" && session.deep) {
      await network.protect();
      return true;
    }
    if (op === "navigation" && !session.attached)
      return page.evaluate(() => {
        const nav = performance.getEntriesByType(
          "navigation",
        )[0] as PerformanceNavigationTiming;
        const fcp = performance.getEntriesByName("first-contentful-paint")[0];
        return {
          domMs: Math.round(nav?.domContentLoadedEventEnd) || undefined,
          loadMs: Math.round(nav?.loadEventEnd) || undefined,
          fcpMs: Math.round(fcp?.startTime) || undefined,
        };
      });
    const s = { ...session, scopes };
    if (op === "conditions") {
      if (
        session.attached ||
        session.deep ||
        session.persistent !== false ||
        scopes.length
      )
        throw Error("Network simulation requires a temporary main frame");
      await conditions(args[0], args[1]);
      return true;
    }
    if (op === "scan" || op === "probe") {
      const view = await scanFrame(s, page);
      const observation = network.read(
        args[0] ? JSON.parse(args[0]) : undefined,
      );
      return {
        view,
        observation,
        styles: op === "probe" ? undefined : await cssEvidence(s, view, page),
      };
    }

    if (op === "shot" && /^step-\d{3,}\.png$/.test(args[0])) {
      const bytes = await page.screenshot({ timeout: 5000, scale: "css" });
      if (!match(page.url())) throw Error("Target moved");
      const { writeFileSync } = await import("node:fs");
      writeFileSync(args[0], bytes, { mode: 0o600 });
      return true;
    }
    if (op === "resize") {
      delete pointer.last;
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
      !isFormOp(op) &&
      !["click", "hover", "type", "escape", "scroll"].includes(op) &&
      !(session.deep && op === "pan")
    )
      throw Error("Unsupported operation");
    if (op !== "submit-create" && op !== "expect") await gate.reset();
    try {
      const result = await actFrame(
        s,
        op,
        args[0],
        args[1],
        page,
        gate,
        motion,
        pointer,
      );
      if (["click", "hover", "escape"].includes(op))
        return {
          tracking: !!motion.handle,
          ...(typeof result === "object" ? result : {}),
        };
      return result ?? true;
    } catch (err) {
      await motion.finish();
      throw err;
    }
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
            /Dashboard (?:submission unavailable or already used|preflight mismatch|preflight required|scope changed)|Unsupported form control or value|Blocked form action|Unexpected iframe origin|Outside (test origin|frame scope)|covered|stale|Unsupported iframe transform|Attached page moved or closed/i,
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
    limitsFor(session).maxMinutes * 60000 + 10000,
  );
  timer.unref();
  browser.on("disconnected", () => {
    network.cancelPending();
    void motion.finish();
    clearTimeout(timer);
    if (server.listening) server.close();
  });
}
if (
  process.argv[1] === fileURLToPath(import.meta.url) &&
  process.argv[2] === "serve"
)
  serve().catch((e) => process.exit(e.name === "TimeoutError" ? 3 : 1));
