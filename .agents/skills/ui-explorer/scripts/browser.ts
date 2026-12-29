import { selectLoginTab, type TabInfo } from "./login.ts";
import type { Simulation } from "./signals.ts";
import { spawn } from "node:child_process";
import {
  persistentProfile,
  startChrome,
  waitForProfileRelease,
} from "./profile.ts";
import { existsSync, rmSync } from "node:fs";
import { resolve, join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import type { FrameScope } from "./frames.ts";
import type { Limits } from "./limits.ts";

export const root = resolve(import.meta.dirname, "../../../..");
export const chrome =
  process.env.CHROME_PATH ||
  (process.platform === "darwin"
    ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
    : ["/usr/bin/google-chrome", "/usr/bin/chromium"].find(existsSync) ||
      "/usr/bin/google-chrome");

export const doctor = () =>
  Object.entries({
    chrome,
    frames: join(root, "node_modules/playwright-core/package.json"),
  }).map(([name, path]) => ({
    name,
    path,
    installed: existsSync(path),
  }));
export type Session = {
  limits?: Limits;
  createPolicy?: import("./forms.ts").CreatePolicy;
  diagnostics?: import("./network.ts").NetworkConfig;
  sitePolicy?: import("./site-policy.ts").SitePolicy;
  monitoring?: boolean;
  native?: boolean;
  nativePoint?: number[];
  deep?: boolean;
  attached?: string;
  route?: string;
  persistent?: boolean;
  loginPath?: string;
  loginRoute?: string;
  priorTabs?: string[];
  simulationTargets?: import("./scenarios.ts").SimulationTarget[];
  scopes?: FrameScope[];
  simulation?: Simulation;
  id: string;
  origin: string;
  endpoint: string;
  tab: string;
  ws: string;
};
export function dir(s: Session) {
  return join(root, ".ui-explorer/runs", s.id);
}
export async function verify(s: Session) {
  const info = (await (
    await fetch(s.endpoint + "/json/version", {
      signal: AbortSignal.timeout(2000),
    })
  ).json()) as any;
  if (info.webSocketDebuggerUrl !== s.ws)
    throw Error("Chrome session changed. Stop this run.");
}
export async function launch(
  s: Session,
  url: string,
  visible: boolean,
  beforeNavigation?: () => Promise<void>,
) {
  // The login fixture exercises --visible --manual-login without showing a window.
  const headless = !visible || process.env.UI_EXPLORER_TEST_HEADLESS === "1";
  const profile = s.persistent ? persistentProfile : join(dir(s), "profile");
  const connection = await startChrome(profile, () =>
    spawn(
      chrome,
      [
        "--user-data-dir=" + profile,
        "--remote-debugging-address=127.0.0.1",
        "--remote-debugging-port=0",
        "--no-first-run",
        "--no-default-browser-check",
        "--disable-background-networking",
        "--window-size=1366,860",
        ...(headless ? ["--headless"] : []),
        "about:blank",
      ],
      { detached: true, stdio: "ignore" },
    ),
  );
  await verify({ ...s, ...connection });
  Object.assign(s, connection);
  const marker = "about:blank#" + s.id;
  const { chromium } = await import("playwright-core");
  const browser = await chromium.connectOverCDP(s.ws, { timeout: 5000 });
  try {
    const page = await browser.contexts()[0].newPage();
    await page.goto(marker);
    const client = await page.context().newCDPSession(page);
    s.tab = (await client.send("Target.getTargetInfo")).targetInfo.targetId;
    await client.detach();
    if (!s.tab || page.url() !== marker)
      throw Error("Cannot identify test tab");
    await page.bringToFront();
    if (s.loginPath)
      s.priorTabs = (await listTabs(s))
        .filter((t) => t.type === "page" && t.id !== s.tab)
        .map((t) => t.id);
    await beforeNavigation?.();
    try {
      await page.goto(url, { waitUntil: "domcontentloaded", timeout: 25000 });
    } catch (error) {
      // An SSO redirect can replace the navigation or close its opener.
      if (
        !s.loginPath ||
        !(page.isClosed() || String(error).includes("net::ERR_ABORTED"))
      )
        throw error;
    }
  } finally {
    await browser.close();
  }
}
export async function cleanup(s: Session) {
  if (!s.endpoint) return;
  try {
    await verify(s);
    await new Promise<void>((resolve, reject) => {
      const socket = new WebSocket(s.ws);
      const timer = setTimeout(() => {
        socket.close();
        reject(Error("close timeout"));
      }, 3000);
      socket.onopen = () =>
        socket.send(JSON.stringify({ id: 1, method: "Browser.close" }));
      socket.onerror = () => reject(Error("Chrome close failed"));
      socket.onclose = () => {
        clearTimeout(timer);
        resolve();
      };
    });
    await wait(400);
    if (s.persistent) await waitForProfileRelease();
    else
      rmSync(join(dir(s), "profile"), {
        recursive: true,
        force: true,
        maxRetries: 4,
      });
  } catch (cause) {
    throw Error("Check cleanup: Chrome/profile", { cause });
  }
}

// Compare tab metadata only. Never evaluate scripts in a login document.
async function listTabs(s: Session): Promise<TabInfo[]> {
  return (
    await fetch(s.endpoint + "/json/list", {
      signal: AbortSignal.timeout(2000),
    })
  ).json() as Promise<TabInfo[]>;
}

export async function loginStatus(s: Session, initialWait = false) {
  const deadline = Date.now() + (initialWait ? 15000 : 0);
  let match = selectLoginTab(s, await listTabs(s));
  while (match.id || Date.now() < deadline) {
    await wait(initialWait ? 500 : 250);
    const next = selectLoginTab(s, await listTabs(s));
    if (match.id && match.id === next.id) {
      if (next.id === s.tab)
        return { waitingForLogin: false, loginState: "ready" };
      // Check again in case SSO opened another tab between samples.
      if (selectLoginTab(s, await listTabs(s)).id !== next.id)
        return { waitingForLogin: true, loginState: "ambiguous" };
      s.tab = next.id;
      return { waitingForLogin: false, loginState: "recovered" };
    }
    match = next;
    if (Date.now() >= deadline) break;
  }
  return {
    waitingForLogin: true,
    loginState: match.id ? "waiting" : match.reason,
  };
}
