import { spawn, spawnSync } from "node:child_process";
import {
  persistentProfile,
  startChrome,
  waitForProfileRelease,
} from "./profile.ts";
import { existsSync, rmSync } from "node:fs";
import { resolve, join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { scanFrame, actFrame, type FrameScope } from "./frames.ts";
import { inspect, type View } from "./page.ts";

export const root = resolve(import.meta.dirname, "../../../..");
const chrome =
  process.env.CHROME_PATH ||
  (process.platform === "darwin"
    ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
    : ["/usr/bin/google-chrome", "/usr/bin/chromium"].find(existsSync) ||
      "/usr/bin/google-chrome");
const bu = join(root, ".venv/bin/browser-use");
const dt = join(root, "node_modules/.bin/chrome-devtools");
export const doctor = () =>
  Object.entries({
    chrome,
    bu,
    dt,
    frames: join(root, "node_modules/playwright-core/package.json"),
  }).map(([name, path]) => ({
    name,
    path,
    installed: existsSync(path),
  }));
export type Session = {
  attached?: string;
  persistent?: boolean;
  loginPath?: string;
  scopes?: FrameScope[];
  id: string;
  origin: string;
  endpoint: string;
  tab: string;
  page: number;
  ws: string;
};
export function dir(s: Session) {
  return join(root, ".ui-explorer/runs", s.id);
}
function run(s: Session, bin: string, args: string[], input?: string) {
  const env = {
    ...process.env,
    BU_NAME: "uie-" + s.id.slice(0, 12),
    BU_CDP_URL: s.endpoint,
    BU_CDP_WS: "",
    BROWSER_USE_API_KEY: "",
    BH_TELEMETRY: "0",
    ANONYMIZED_TELEMETRY: "false",
    CHROME_DEVTOOLS_SESSION_ID: s.id,
    CHROME_DEVTOOLS_MCP_NO_USAGE_STATISTICS: "1",
  };
  const r = spawnSync(bin, args, {
    cwd: root,
    env,
    input,
    timeout: 25000,
    maxBuffer: 12 * 1024 * 1024,
    encoding: "utf8",
  });
  if (r.error || r.status !== 0)
    throw Error(
      `${bin === bu ? "Browser Use" : "DevTools"} ${args[0] || "action"}: ${r.error?.message || (r.stderr || r.stdout).slice(-500)}`,
    );
  return r.stdout.trim();
}
function dev(s: Session, ...args: string[]) {
  const data = JSON.parse(run(s, dt, [...args, "--output-format=json"]));
  if (data.isError || data.error) throw Error("DevTools failed: " + args[0]);
  return data;
}
function python(s: Session, code: string) {
  const out = run(s, bu, [], code + '\nprint("UIE_DONE")\n');
  if (!out.includes("UIE_DONE"))
    throw Error("No confirmation from Browser Use");
  return out.split("UIE_DONE")[0];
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
function evaluate(s: Session, body: string) {
  const msg =
    dev(s, "evaluate_script", body, "--pageId=" + s.page).message || "";
  const json = msg.match(/\x60{3}json\n([\s\S]*)\n\x60{3}/);
  if (!json)
    throw Error(
      "Page inspection failed. Check origin, page identity or sign-in: " +
        msg.slice(0, 160),
    );
  return JSON.parse(json[1]);
}
export async function launch(s: Session, url: string, visible: boolean) {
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
        ...(visible ? [] : ["--headless"]),
        "about:blank",
      ],
      { detached: true, stdio: "ignore" },
    ),
  );
  await verify({ ...s, ...connection });
  Object.assign(s, connection);
  run(s, dt, [
    "start",
    "--browserUrl=" + s.endpoint,
    "--workspace=" + dir(s),
    "--performanceCrux=false",
    "--idleTimeout=45m",
  ]);
  const marker = "about:blank#" + s.id;
  const out = python(s, `print("UIE_TAB",new_tab("${marker}"))`);
  s.tab = out.match(/UIE_TAB ([a-fA-F0-9]+)/)?.[1] || "";
  const matches = dev(s, "list_pages").pages.filter(
    (p: any) => p.url === marker,
  );
  if (!s.tab || matches.length !== 1) throw Error("Cannot identify shared tab");
  s.page = matches[0].id;
  if (evaluate(s, "() => location.href") !== marker)
    throw Error("Shared tab mismatch");
  diagnostics(s);
  python(
    s,
    `switch_tab("${s.tab}",activate=True)\ngoto_url(${JSON.stringify(url)})`,
  );
}
export async function scan(s: Session): Promise<View> {
  if (s.scopes?.length) return scanFrame(s);
  return evaluate(s, `() => (${inspect})(${JSON.stringify(s.origin)})`);
}
export function diagnostics(s: Session): string[] {
  const c =
    dev(s, "list_console_messages", String(s.page)).consoleMessages ?? [];
  const n =
    dev(s, "list_network_requests", String(s.page)).networkRequests ?? [];
  return [
    ...new Set<string>([
      ...c
        .filter((m: any) => ["error", "exception", "assert"].includes(m.type))
        .map(
          (m: any) =>
            "Console · " +
            String(m.text)
              .replace(/https?:\/\/\S+/g, "[URL]")
              .replace(
                /(token|cookie|authorization|password)[\s:=]+.*/gi,
                "[redacted]",
              )
              .slice(0, 150),
        ),
      ...n
        .filter((r: any) => /^[45]\d\d|ERR_|failed/i.test(String(r.status)))
        .map(
          (r: any) =>
            `HTTP · ${r.method} ${URL.parse(r.url)?.pathname || "/"} ${r.status}`,
        ),
    ]),
  ].slice(-25);
}
export function shot(s: Session, file: string) {
  if (evaluate(s, "() => location.origin") !== s.origin)
    throw Error("Outside test origin");
  run(s, dt, [
    "take_screenshot",
    String(s.page),
    "--filePath=" + join(dir(s), file),
  ]);
  if (!existsSync(join(dir(s), file))) throw Error("Missing screenshot");
}
export async function act(s: Session, op: string, ref: string, text: string) {
  if (s.scopes?.length && op !== "resize") return actFrame(s, op, ref, text);
  const steps = [
    `switch_tab("${s.tab}")`,
    `assert js("location.origin")==${JSON.stringify(s.origin)}`,
  ];
  if (op === "resize") {
    if (evaluate(s, "() => location.origin") !== s.origin)
      throw Error("Outside test origin");
    dev(s, "emulate", String(s.page), "--viewport=" + ref + "x" + text + "x1");
    return;
  }
  if (op === "escape") steps.push('press_key("Escape")');
  else if (op === "scroll")
    steps.push(`js("window.scrollBy(0,${Number(ref)})")`);
  else {
    const check = `(${inspect})(${JSON.stringify(s.origin)},${JSON.stringify(ref)})`;
    steps.push(`el=js(${JSON.stringify(check)})`, 'x,y=el["x"],el["y"]');
    if (op === "hover")
      steps.push('cdp("Input.dispatchMouseEvent",type="mouseMoved",x=x,y=y)');
    else {
      steps.push("click_at_xy(x,y)");
      if (op === "type")
        steps.push(
          'assert js("document.activeElement.matches(\\x27input:not([type=password]),textarea\\x27)")',
          `type_text(${JSON.stringify(text)})`,
        );
    }
  }
  python(s, steps.join("\n"));
}
export async function cleanup(s: Session) {
  const errors: string[] = [];
  if (s.endpoint) {
    for (const [bin, args] of [
      [dt, ["stop"]],
      [bu, ["--reload"]],
    ] as const) {
      try {
        run(s, bin, [...args]);
      } catch {
        errors.push(bin);
      }
    }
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
    } catch {
      errors.push("Chrome/profile");
    }
  }
  if (errors.length) throw Error("Check cleanup: " + errors.join(", "));
}

// Only compare the target URL. Do not inspect the login document or its fields.
export async function returnedToTarget(s: Session) {
  const pages = (await (
    await fetch(s.endpoint + "/json/list", {
      signal: AbortSignal.timeout(2000),
    })
  ).json()) as { id: string; url: string }[];
  const target = pages.find((p) => p.id === s.tab);
  const url = target && URL.parse(target.url);
  return !!url && url.origin === s.origin && url.pathname === s.loginPath;
}
