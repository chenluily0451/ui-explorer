import {
  budget,
  discover,
  guard,
  mark,
  queue,
  type Exploration,
} from "./explore.ts";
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
} from "./browser.ts";
import { checkForUpdate } from "./update.ts";
import { native } from "./native.ts";
import { attach, request } from "./attach.ts";
import type { View } from "./page.ts";
import {
  feedbackSignals,
  describe,
  simulation,
  type Observation,
} from "./signals.ts";
import { frameScope, cssEvidence } from "./frames.ts";
import {
  checkRecording,
  startClip,
  finishEvidence,
  captureEvidence,
  shotCount,
  validateEvidence,
} from "./evidence.ts";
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
    item.group && "[" + item.group + "]",
    item.position?.join("/"),
    item.nativeClick ? "可展开" : "",
    item.hoverOnly ? "仅悬停" : "",
    item.readonly ? "只读" : "",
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
  target?: View["items"][number],
  op?: string,
) {
  await wait(400);
  let local = r.native
    ? native(r, "scan")
    : r.attached
      ? await request(r, "scan", JSON.stringify(r.cursor ?? null))
      : undefined;
  // Popovers are sometimes mounted before their interactive children.
  // Re-observe after animation without replaying the click.
  if (r.native && op === "click") {
    await wait(350);
    local = native(r, "scan");
  }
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
  const prevented: string[] = r.guarded ? await request(r, "guard") : [];
  const events = [
    ...prevented,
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
  const { file, canvas, screenshotWarning, digest, reused } =
    await captureEvidence(r, view, force, fresh.length > 0, op);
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
    digest,
    reused,
    canvas,
    screenshotWarning,
    clipped: view.truncated,
  });
  if (r.plan) discover(r.plan, view, r.steps.length, target, op);
  r.last = view;
  save(r);
  const controls = view.items.map(label);
  const next = force ? controls : controls.filter((x) => !previous.has(x));
  print({
    id: r.id,
    updateNotice: await update,
    screenshotWarning,
    recordingWarning: r.steps.length === 1 ? r.recordingWarning : undefined,
    reused,
    mode: r.native ? "native" : undefined,
    step: r.steps.length,
    persistent: r.persistent,
    action,
    seen,
    tips: view.tips,
    prevented: prevented.length || undefined,
    explore: r.plan
      ? {
          total: r.plan.branches.length,
          shotsLeft: budget(true).shots - shotCount(r.steps),
          remaining: budget(true).steps - r.steps.length,
          next: queue(r.plan, view, r.native).slice(0, 8),
        }
      : undefined,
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
  deep = false,
  useNative = false,
) {
  if (manual && !visible) throw Error("--manual-login requires --visible");
  const u = new URL(url);
  if (!["https:", "http:"].includes(u.protocol) || u.username || u.password)
    throw Error("Use an HTTP(S) test URL without credentials");
  if (
    existing &&
    (u.search || (u.hash && !/^#\/[a-zA-Z0-9_./-]*$/.test(u.hash)))
  )
    throw Error("Use an origin and path with optional #/route only for attach");
  if (doctor().some((x) => !x.installed))
    throw Error("Missing prerequisites. Run doctor.");
  let recordingWarning: string | undefined;
  if (recording) {
    if (visible) throw Error("请勿录制手动登录。移除 --visible 或 --record。");
    try {
      checkRecording();
    } catch {
      recordingWarning =
        "未找到支持 libvpx 的 FFmpeg，使用临时浏览器并仅保留截图回放。";
      temporary = true;
      recording = false;
    }
  }
  const r: Run = {
    ...(deep ? { deep, plan: { branches: [] } as Exploration } : {}),
    persistent: !existing && !recording && !temporary,
    loginPath: manual ? u.pathname : undefined,
    native: useNative || undefined,
    attached: existing ? u.pathname : undefined,
    route: existing && u.hash ? u.hash : undefined,
    recording,
    id: randomUUID(),
    origin: u.origin,
    tab: "",
    page: 0,
    endpoint: "",
    ws: "",
    started: Date.now(),
    steps: [],
    recordingWarning,
    notes: recordingWarning ? [recordingWarning] : [],
    closed: false,
  };
  mkdirSync(dir(r), { recursive: true, mode: 0o700 });
  const update = checkForUpdate(root);
  try {
    if (useNative) {
      r.notes.push(
        "Chrome 原生模式 · 仅主文档 DOM，深度模式支持受限点击、滚动与模拟悬停。无请求拦截、网络诊断或录像。截图仅保留目标窗口的网页区域。",
      );
    } else if (existing) {
      save(r);
      await attach(r);
      r.guarded = r.deep;
      if (r.deep)
        r.notes.push(
          "已接入现有标签页，深度模式会拦截可见的非 GET、HEAD、OPTIONS 请求。被拦截的查询可能影响显示。",
        );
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
      if (!r.native) await request(r, "finish").catch(() => {});
      r.closed = true;
      save(r);
    } else await cleanup(r);
    throw e;
  }
}
async function finish(r: Run) {
  try {
    if (r.guarded) {
      await wait(750);
      const late: string[] = await request(r, "guard").catch(() => [
        "请求保护连接已断开，请复查末次操作。",
      ]);
      r.notes.push(...late);
      // The dedicated guard stays connected until Chrome closes. This also
      // protects late, debounced requests during CLI cleanup.
    }
    if (r.attached) {
      if (!r.native)
        await request(r, "finish").catch((e) => {
          if (!["ENOENT", "ECONNREFUSED"].includes(e.code)) throw e;
          r.notes.push("浏览器连接已断开。");
        });
    } else await cleanup(r);
  } finally {
    await finishEvidence(r);
  }
  r.closed = true;
  save(r);
  print({ report: join(dir(r), "report.html") });
}
async function step(r: Run, op: string, ref = "", text = "") {
  if (op === "finish") return finish(r);
  if (op === "issue") {
    (r.issues ??= []).push(
      validateEvidence(parseIssue(ref, r.steps.length), r.steps),
    );
    save(r);
    return;
  }
  if (op === "note") {
    if (!ref.trim()) throw Error("Missing note");
    r.notes.push(ref.slice(0, 1000));
    save(r);
    return;
  }
  if (["plan", "checked", "skip"].includes(op)) {
    if (!r.plan || !r.last) throw Error("Open with --deep and scan first");
    if (op === "plan") {
      const ids = new Map(r.last.items.map((i) => [i.key, i.id]));
      print({
        truncated: r.plan.truncated,
        next: queue(r.plan, r.last, r.native),
        branches: r.plan.branches.map((b) => ({ ...b, ref: ids.get(b.key) })),
      });
      return;
    }
    mark(
      r.plan,
      r.last.items.find((i) => i.id === ref)?.key ?? ref,
      op,
      text,
      r.steps.length,
    );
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
  const limits = budget(r.deep);
  if (
    r.steps.length >= limits.steps ||
    Date.now() - r.started > limits.minutes * 60 * 1000
  )
    throw Error("Budget reached. Add notes and finish.");
  if (
    r.native &&
    !["scan", "shot", "scroll", "pan", "hover", "click"].includes(op)
  )
    throw Error("原生模式仅支持扫描、截图、滚动、模拟悬停与受限点击");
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
    if (r.deep)
      throw Error(
        "Network simulation cannot be combined with deep request protection",
      );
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
      !(["click", "type", "hover"].includes(op) || (r.deep && op === "pan")) ||
      !item ||
      item.covered ||
      item.blocked
    )
      throw Error("Unsupported action or unsafe target");
    if (r.deep) guard(item, op, text);
    if (
      op === "type" &&
      (!["text", "search", "textarea"].includes(item.role) ||
        !text ||
        text.length > 200 ||
        /[\r\n]/.test(text))
    )
      throw Error("Use single-line test text in a text/search field");
  }
  if (r.native) {
    if (op === "click" && (!r.deep || !item?.nativeClick))
      throw Error("原生模式只允许当前标记可展开的入口");
    native(r, op, ref, text);
    r.nativePoint = op === "hover" && item ? [item.x, item.y] : undefined;
    return observe(
      r,
      [op, op === "pan" ? text : "", item?.label ?? ref]
        .filter(Boolean)
        .join(" "),
      false,
      undefined,
      item,
      op,
    );
  }
  if (r.deep && !r.guarded) {
    if (r.attached) throw Error("Restart this session with deep protection");
    await attach(r);
    r.guarded = true;
    r.notes.push(
      "深度模式自首次交互起拦截目标页可见的非 GET、HEAD、OPTIONS 请求。被拦截的查询可能影响页面显示。",
    );
    save(r);
  }
  if (r.guarded && op === "resize") {
    const late: string[] = await request(r, "guard");
    r.notes.push(...late);
  }
  if (["click", "type", "hover", "escape", "pan"].includes(op))
    r.cursor = r.attached ? await request(r, "cursor") : eventCursor(r);
  const stop = r.recording ? await startClip(r) : undefined;
  let success = false;
  try {
    if (r.attached || (r.guarded && op !== "resize"))
      await request(r, op, ref, text);
    else await act(r, op, ref, text);
    await observe(
      r,
      op +
        " " +
        (op === "pan" ? text + " " : "") +
        (item?.label ?? ref) +
        (op === "resize" ? "×" + text : ""),
      op === "resize",
      undefined,
      item,
      op,
    );
    success = true;
  } finally {
    if (stop) {
      const captured = await stop(success);
      if (success) {
        r.steps.at(-1)!.motion = captured;
        if (!captured)
          r.notes.push(
            "第 " + r.steps.length + " 步录像未捕获，保留操作记录。",
          );
        save(r);
      }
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
        "本地演示 · Playwright 与 Chrome DevTools CLI 共享页面，已验证输入、点击和六类预埋信号。",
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
    const flags = process.argv.slice(4);
    if (
      !id ||
      flags.some((f) => !["--native", "--deep"].includes(f)) ||
      new Set(flags).size !== flags.length
    )
      throw Error("Use attach URL [--deep] [--native]");
    return start(
      id,
      false,
      false,
      false,
      true,
      false,
      flags.includes("--deep"),
      flags.includes("--native"),
    );
  }
  if (op === "demo") return demo();
  if (op === "open") {
    const flags = process.argv.slice(4);
    if (
      flags.some(
        (x) =>
          ![
            "--deep",
            "--visible",
            "--record",
            "--manual-login",
            "--temporary",
          ].includes(x),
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
      flags.includes("--deep"),
    );
  }
  if (!/^[a-f0-9-]{36}$/.test(id || ""))
    throw Error(
      "Usage: doctor | demo | attach URL [--deep] [--native] | open URL [--deep] [--temporary] [--visible [--manual-login]|--record] | network RUN slow|offline|abort /path|reset | status RUN | frame RUN INDEX ORIGIN | frame RUN top | click|hover|type|scroll|pan|plan|checked|skip|resize|escape|scan|shot|list|issue|note|finish RUN_ID [target] [text]",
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
        validateEvidence(
          parseIssue(JSON.stringify(x), r.steps.length),
          r.steps,
        ),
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
