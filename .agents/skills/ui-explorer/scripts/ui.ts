import { randomUUID, createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import {
  doctor,
  root,
  returnedToTarget,
  launch,
  verify,
  scan,
  act,
  dir,
  cleanup,
  diagnostics,
  eventCursor,
  configureNetwork,
  shot,
} from "./browser.ts";
import { checkForUpdate } from "./update.ts";
import { attach, request } from "./attach.ts";
import type { View } from "./page.ts";
import {
  feedbackSignals,
  describe,
  simulation,
  type Observation,
} from "./signals.ts";
import { frameScope, cssEvidence } from "./frames.ts";
import { checkRecording, startClip, renderClips } from "./record.ts";
import { save, parseIssue, type Run } from "./report.ts";
import { Worker } from "node:worker_threads";
import { once } from "node:events";

const print = (v: unknown) => console.log(JSON.stringify(v));
function label(item: NonNullable<Run["last"]>["items"][number]) {
  return [
    item.id,
    item.role,
    item.label,
    item.state,
    item.valueState[0] ? "已选" : "",
    item.valueState[1] ? "字数" + item.valueState[1] : "",
    item.blocked ? "禁止" : "",
    item.covered ? "遮挡" : "",
  ]
    .filter(Boolean)
    .join(" ");
}
async function observe(
  r: Run,
  action: string,
  force = false,
  update?: Promise<string | undefined>,
) {
  await wait(400);
  const local = r.attached
    ? await request(r, "scan", JSON.stringify(r.cursor ?? null))
    : undefined;
  let view: View = local?.view ?? (await scan(r));
  const previous = new Set(r.last?.items.map(label));
  let observed: Observation = local?.observation ?? diagnostics(r, r.cursor);
  // Poll pending requests within a bounded window; collect against the same
  // cursor so a completed request is attributed only once.
  if (!local) {
    for (let i = 0; observed.pending && i < 3; i++) {
      await wait(450);
      observed = diagnostics(r, r.cursor);
    }
    if (observed.requests.length || observed.failures) view = await scan(r);
  }
  r.cursor = observed.cursor;
  const feedback = view.feedback.filter((x) => !r.last?.feedback?.includes(x));
  const changedText = r.last?.textSample !== view.textSample;
  const state = createHash("sha256")
    .update(JSON.stringify(view))
    .digest("hex")
    .slice(0, 12);
  const seen = r.steps.some((s) => s.state === state);
  const events = [
    ...observed.alerts,
    ...feedbackSignals(r.last?.feedback ?? [], view.feedback, observed),
  ];
  const alerts = [...view.issues, ...events];
  const fresh = [
    ...view.issues.filter((a) => !r.last?.issues.includes(a)),
    ...events,
  ];
  const previousStyles = r.steps.at(-1)?.styles;
  const sameLayout =
    !force &&
    previousStyles?.length &&
    r.last &&
    r.last.path === view.path &&
    JSON.stringify(view.layout) === JSON.stringify(r.last.layout);
  const styles: string[] =
    local?.styles ??
    (sameLayout
      ? previousStyles
      : view.layout.length
        ? await cssEvidence(r, view)
        : []);
  const capture =
    (force || fresh.length > 0 || !r.steps.length) &&
    r.steps.filter((s) => s.shot).length < 15;
  const file = capture
    ? `step-${String(r.steps.length + 1).padStart(3, "0")}.png`
    : undefined;
  if (file) {
    if (r.attached) await request(r, "shot", file);
    else shot(r, file);
  }
  r.steps.push({
    action,
    at: new Date().toISOString(),
    state,
    screen: view.viewport.join("×"),
    alerts,
    events,
    requests: observed.requests,
    feedback,
    styles,
    network: r.simulation ? describe(r.simulation) : undefined,
    shot: file,
    clipped: view.truncated,
  });
  r.last = view;
  save(r);
  const controls = view.items.map(label);
  const next = force ? controls : controls.filter((x) => !previous.has(x));
  print({
    id: r.id,
    updateNotice: await update,
    step: r.steps.length,
    persistent: r.persistent,
    action,
    seen,
    state,
    viewport: view.viewport,
    scope: r.scopes,
    frames: view.frames,
    controls: next.slice(0, 35),
    removed: [...previous].filter((x) => !controls.includes(x)).slice(0, 10),
    text: changedText ? view.textSample : undefined,
    total: view.items.length,
    more: next.length > 35 || view.truncated,
    alerts: fresh,
    requests: observed.requests,
    feedback,
    network: describe(r.simulation),
    pending: observed.pending,
    styles:
      force || fresh.some((a) => view.issues.includes(a)) ? styles : undefined,
    shot: file && join(dir(r), file),
  });
}
async function start(
  url: string,
  visible = false,
  recording = false,
  manual = false,
  existing = false,
  temporary = false,
) {
  if (manual && !visible) throw Error("--manual-login requires --visible");
  const u = new URL(url);
  if (!["https:", "http:"].includes(u.protocol) || u.username || u.password)
    throw Error("Use an HTTP(S) test URL without credentials");
  if (existing && (u.search || u.hash))
    throw Error("Use an origin and path only for attach");
  if (doctor().some((x) => !x.installed))
    throw Error("Missing prerequisites. Run doctor.");
  if (recording) {
    if (visible) throw Error("请勿录制手动登录。移除 --visible 或 --record。");
    checkRecording();
  }
  const r: Run = {
    persistent: !existing && !recording && !temporary,
    loginPath: manual ? u.pathname : undefined,
    attached: existing ? u.pathname : undefined,
    recording,
    id: randomUUID(),
    origin: u.origin,
    tab: "",
    page: 0,
    endpoint: "",
    ws: "",
    started: Date.now(),
    steps: [],
    notes: [],
    closed: false,
  };
  mkdirSync(dir(r), { recursive: true, mode: 0o700 });
  const update = checkForUpdate(root);
  try {
    if (existing) {
      save(r);
      await attach(r);
      r.started = Date.now();
    } else await launch(r, u.href, visible);
    if (manual) {
      save(r);
      // Give an existing SSO session time to redirect back before prompting.
      const deadline = Date.now() + 15000;
      let matches = 0;
      do {
        await wait(500);
        matches = (await returnedToTarget(r)) ? matches + 1 : 0;
      } while (matches < 2 && Date.now() < deadline);
      print({
        id: r.id,
        persistent: r.persistent,
        updateNotice: await update,
        waitingForLogin: matches < 2,
      });
    } else
      await observe(
        r,
        existing ? "接入已打开的页面" : "打开页面",
        false,
        update,
      );
    return r;
  } catch (e) {
    if (r.attached) {
      await request(r, "finish").catch(() => {});
      r.closed = true;
      save(r);
    } else await cleanup(r);
    throw e;
  }
}
async function finish(r: Run) {
  try {
    if (r.attached) {
      await request(r, "finish").catch((e) => {
        if (!["ENOENT", "ECONNREFUSED"].includes(e.code)) throw e;
        r.notes.push("浏览器连接已断开。");
      });
    } else await cleanup(r);
  } finally {
    if (r.recording) await renderClips(r);
  }
  r.closed = true;
  save(r);
  print({ report: join(dir(r), "report.html") });
}
async function step(r: Run, op: string, ref = "", text = "") {
  if (op === "finish") return finish(r);
  if (op === "issue") {
    (r.issues ??= []).push(parseIssue(ref, r.steps.length));
    save(r);
    return;
  }
  if (op === "note") {
    if (!ref.trim()) throw Error("Missing note");
    r.notes.push(ref.slice(0, 1000));
    save(r);
    return;
  }
  if (op === "list") {
    print(r.last?.items.map(label));
    return;
  }
  if (r.loginPath) {
    await verify(r);
    const ready = await returnedToTarget(r);
    if (!ready || op === "status")
      return print({ id: r.id, waitingForLogin: !ready });
    if (!["scan", "shot"].includes(op)) throw Error("Run scan after sign-in");
    delete r.loginPath;
    r.started = Date.now();
  }
  if (r.steps.length >= 60 || Date.now() - r.started > 10 * 60 * 1000)
    throw Error("Budget reached. Add notes and finish.");
  if (!r.attached) await verify(r);
  if (op === "scan" || op === "shot")
    return observe(r, "复查页面", op === "shot");
  if (op === "frame") {
    if (ref === "top") r.scopes = [];
    else {
      const next = frameScope(ref, text);
      if (!r.last?.frames?.some((f) => f.index === next.index && f.visible))
        throw Error("Scan first and select a visible iframe");
      if ((r.scopes?.length ?? 0) >= 5)
        throw Error("Frame depth limit reached");
      r.scopes = [...(r.scopes ?? []), next];
    }
    return observe(
      r,
      ref === "top" ? "返回主页面" : "进入 iframe " + ref + " " + text,
      true,
    );
  }
  if (!r.last)
    throw Error("After sign-in return to the test origin and scan first");
  if (op === "network") {
    const next = simulation(ref, text);
    configureNetwork(r, next);
    save(r);
    return observe(r, "网络条件 · " + describe(next));
  }
  const item = r.last?.items.find((i) => i.id === ref);
  if (op === "resize") {
    if (
      ![ref, text].every(
        (v) => /^\d{3,4}$/.test(v) && Number(v) >= 240 && Number(v) <= 3840,
      )
    )
      throw Error("Expected width and height from 240 to 3840");
  } else if (op === "scroll") {
    if (!/^-?\d{1,4}$/.test(ref))
      throw Error("Expected a scroll distance in px");
  } else if (op !== "escape") {
    if (
      !["click", "type", "hover"].includes(op) ||
      !item ||
      item.covered ||
      item.blocked
    )
      throw Error("Unsupported action or unsafe target");
    if (
      op === "type" &&
      (!["text", "search", "textarea"].includes(item.role) ||
        !text ||
        text.length > 200 ||
        /[\r\n]/.test(text))
    )
      throw Error("Use single-line test text in a text/search field");
  }
  if (["click", "type", "hover", "escape"].includes(op))
    r.cursor = r.attached ? await request(r, "cursor") : eventCursor(r);
  const stop = r.recording ? await startClip(r) : undefined;
  let success = false;
  try {
    if (r.attached) await request(r, op, ref, text);
    else await act(r, op, ref, text);
    await observe(
      r,
      op + " " + (item?.label ?? ref) + (op === "resize" ? "×" + text : ""),
      op === "resize",
    );
    success = true;
  } finally {
    if (stop && !(await stop(success)) && success) {
      r.notes.push("第 " + r.steps.length + " 步录像未捕获，保留操作记录。");
      save(r);
    }
  }
}
async function demo() {
  const server = new Worker(new URL("./fixture.ts", import.meta.url));
  const [url] = await once(server, "message");
  try {
    const r = await start(url, false, false, false, false, true);
    try {
      const target = (name: string) =>
        r.last!.items.find((i) => i.label === name)!.id;
      await step(r, "click", target("更多筛选"));
      await step(r, "type", target("搜索地区"), "Shanghai");
      await step(r, "click", target("查询"));
      await step(r, "shot");
      const found = r.steps.flatMap((s) => s.alerts).join("\n");
      for (const signal of [
        "横向溢出",
        "被遮挡",
        "文字疑似截断",
        "弹窗超出",
        "HTTP · GET /stats 503",
        "Console · demo-error",
      ]) {
        if (!found.includes(signal))
          throw Error("Missing demo signal: " + signal);
      }
      if (!r.last?.items.some((i) => i.valueState[1] === 8))
        throw Error("Text input did not reach the page");
      await step(
        r,
        "note",
        "本地演示 · 两个 CLI 共享页面，已验证输入、点击和六类预埋信号。",
      );
    } finally {
      await finish(r);
    }
  } finally {
    await server.terminate();
  }
}
async function main() {
  const [op, id, ref, text] = process.argv.slice(2);
  if (op === "doctor") {
    print(doctor());
    return;
  }
  if (op === "attach") {
    if (process.argv.length !== 4) throw Error("Use attach URL only");
    return start(id, false, false, false, true);
  }
  if (op === "demo") return demo();
  if (op === "open") {
    const flags = process.argv.slice(4);
    if (
      flags.some(
        (x) =>
          !["--visible", "--record", "--manual-login", "--temporary"].includes(
            x,
          ),
      )
    )
      throw Error("Unknown open flag");
    return start(
      id,
      flags.includes("--visible"),
      flags.includes("--record"),
      flags.includes("--manual-login"),
      false,
      flags.includes("--temporary"),
    );
  }
  if (!/^[a-f0-9-]{36}$/.test(id || ""))
    throw Error(
      "Usage: doctor | demo | attach URL | open URL [--temporary] [--visible [--manual-login]|--record] | network RUN slow|offline|abort /path|reset | status RUN | frame RUN INDEX ORIGIN | frame RUN top | click|hover|type|scroll|resize|escape|scan|shot|list|issue|note|finish RUN_ID [target] [text]",
    );
  const path = join(dir({ id } as Run), "session.json");
  const lock = path + ".lock";
  writeFileSync(lock, String(process.pid), { flag: "wx" });
  try {
    const r: Run = JSON.parse(readFileSync(path, "utf8"));
    if (op === "review" && r.id === id && r.closed) {
      const items = JSON.parse(ref);
      if (!Array.isArray(items)) throw Error("Expected an array of issues");
      r.issues = items.map((x) =>
        parseIssue(JSON.stringify(x), r.steps.length),
      );
      save(r, true);
      print({ report: join(dir(r), "review.html") });
      return;
    }
    if (r.id !== id || r.closed) throw Error("Invalid or closed session");
    await step(r, op, ref, text);
  } finally {
    unlinkSync(lock);
  }
}
main().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
