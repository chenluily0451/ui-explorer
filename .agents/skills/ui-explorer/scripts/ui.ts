import { loginRoute } from "./login.ts";
import {
  checkSimulation,
  simulationTargets,
  injection,
  isEndpointMode,
} from "./scenarios.ts";
import {
  compareLayout,
  visualSignals,
  viewportPlan,
  layoutSummary,
} from "./layout.ts";
import {
  createPolicy,
  isFormOp,
  type FormResult,
  type CreatePolicy,
} from "./forms.ts";
import { sitePolicyFor, mergePostGrants } from "./site-policy.ts";
import { networkConfig, type NetworkConfig } from "./network.ts";
import { advance } from "./graph.ts";
import { limitsFor, remaining, resolveLimits, takeLimits } from "./limits.ts";
import { completion, planNext } from "./planner.ts";
import { interactionReview } from "./interaction.ts";
import { compare } from "./transition.ts";
import { settle, type Sample } from "./stability.ts";
import { guard, mark, type Exploration } from "./explore.ts";
import { randomUUID, createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, realpathSync } from "node:fs";
import { withSessionLock, logSession } from "./session-lock.ts";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import {
  doctor,
  root,
  loginStatus,
  launch,
  verify,
  dir,
  cleanup,
} from "./browser.ts";
import { checkForUpdate } from "./update.ts";
import { native } from "./native.ts";
import { attach, request } from "./attach.ts";
import type { View } from "./page.ts";
import { reviewUI, feedbackSignals, describe, simulation } from "./signals.ts";
import { frameScope } from "./frames.ts";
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

function print(v: unknown) {
  if (v !== undefined) console.log(JSON.stringify(v));
}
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
    item.fieldLabel && item.fieldLabel !== item.label
      ? "[" + item.fieldLabel + "]"
      : "",
    item.checked === false
      ? "未选"
      : item.checked || item.selected || item.valueState[0]
        ? "已选"
        : "",
    item.readOnly ? "只读" : "",
    item.maxLength !== undefined ? "上限" + item.maxLength : "",
    item.special ? "仅 " + item.special : "",
    item.checked === undefined && item.valueState[1]
      ? "字数" + item.valueState[1]
      : "",
    item.blocked && !item.special ? "禁止" : "",
    item.covered ? "遮挡" : "",
  ]
    .filter(Boolean)
    .join(" ");
}
function runState(
  r: Run,
  guidance = r.plan && r.last && planNext(r.plan, r.last, r.native),
) {
  const limits = limitsFor(r);
  const clock = remaining(
    limits,
    r.steps.length,
    r.loginPath ? Date.now() : r.started,
  );
  const budget = {
    ...clock,
    shotsLeft: Math.max(0, limits.maxScreenshots - shotCount(r.steps)),
  };
  const stop = clock.reached
    ? {
        action: "finish",
        reason:
          clock.reached === "maxSteps"
            ? "已达到观察次数上限"
            : "已达到探索时间上限",
      }
    : r.needsRescan
      ? {
          action: "rescan",
          reason: "会话异常中断，请先复查页面，不要重复上次操作。",
        }
      : guidance && r.last && r.plan
        ? completion(
            r.plan,
            r.last,
            guidance,
            !!r.steps.at(-1)?.stability?.timeout,
          )
        : undefined;
  return { limits, budget, stop };
}

async function observe(
  r: Run,
  action: string,
  force = false,
  update?: Promise<string | undefined>,
  target?: View["items"][number],
  op?: string,
  expected?: string,
  form?: FormResult,
  capture?: { tracking?: boolean; path?: import("./frames.ts").HoverPath },
) {
  if (r.monitoring && !r.actionStarted) await begin(r);
  // The cursor is committed once, so polling cannot lose or duplicate diagnostics.
  async function read(): Promise<Sample> {
    if (r.native) {
      const result = native(r, "scan");
      return { ...result, view: result.view! };
    }
    return request(r, "probe", JSON.stringify(r.cursor ?? null));
  }
  const { sample, stability } = await settle(read, r.last, op);
  const { view, observation: observed } = sample;
  const motion = capture?.tracking ? await request(r, "motion") : undefined;
  const elapsedMs = r.actionStarted ? Date.now() - r.actionStarted : undefined;
  delete r.actionStarted;
  if (r.monitoring) {
    await request(
      r,
      "begin",
      "0",
      r.simulation && !isEndpointMode(r.simulation.mode)
        ? describe(r.simulation)
        : "",
    );
    if (action === "打开页面") r.navigation = await request(r, "navigation");
  }
  const previous = new Set(r.last?.items.map(label));
  r.cursor = observed.cursor;
  const feedback = view.feedback.filter((x) => !r.last?.feedback?.includes(x));
  const changedText = r.last?.textSample !== view.textSample;
  const state = createHash("sha256")
    .update(JSON.stringify(view))
    .digest("hex")
    .slice(0, 12);
  const seen = r.steps.some((s) => s.state === state);
  const prevented: string[] = r.guarded ? await request(r, "guard") : [];
  const uiReview = reviewUI(view, observed, stability, r.steps.length + 1);
  const interaction = interactionReview(
    r.last,
    view,
    op,
    target,
    capture?.path,
    motion,
    !!prevented.length || stability.timeout,
  );
  const events = [
    ...(interaction?.warnings.map((w) => "交互待核 · " + w) ?? []),
    ...(uiReview?.warnings.map((w) => "界面待核 · " + w) ?? []),
    ...prevented,
    ...observed.alerts,
    ...feedbackSignals(
      r.last?.feedback ?? [],
      view.feedback,
      observed,
      view.visual?.states?.error,
    ),
  ];
  if (form) {
    if ("matches" in form) {
      if (form.matches)
        feedback.push(
          op === "verify-created"
            ? "侧栏选中项名称与授权名称一致"
            : "字段与预期一致",
        );
      else events.push("待核查 · 字段与预期不符");
    } else
      feedback.push(
        "名称匹配，外链为否，" +
          (form.submitted
            ? "已点击一次确定，请核对创建结果"
            : "提交前校验通过"),
      );
  }
  const visual = visualSignals(view);
  const prior = new Set(visualSignals(r.last));
  const layoutChange = compareLayout(r.last, view, op);
  const alerts = [...view.issues, ...visual, ...events];
  const fresh = [
    ...view.issues.filter((a) => !r.last?.issues.includes(a)),
    ...visual.filter((a) => !prior.has(a)),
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
    sample.styles ??
    (sameLayout
      ? previousStyles
      : view.layout.length
        ? (await request(r, "scan", JSON.stringify(r.cursor))).styles
        : []);
  const { file, canvas, screenshotWarning, digest, reused } =
    await captureEvidence(r, view, force, fresh.length > 0, op);
  const result =
    r.plan && r.last && op
      ? compare(r.last, view, op, target, !!prevented.length, stability.timeout)
      : undefined;
  if (
    op === "hover" &&
    capture?.path &&
    !capture.path.reached &&
    result &&
    !prevented.length &&
    !stability.timeout
  ) {
    result.status = "UNEXPECTED";
    result.observed = "悬停未到达目标，需按最新页面重新定位";
  }
  const node =
    r.plan &&
    advance(
      r.plan,
      r.last,
      view,
      r.steps.length + 1,
      op ?? "scan",
      target,
      result,
      r.scopes,
      expected,
    );
  const guidance = r.plan && planNext(r.plan, view, r.native);
  r.steps.push({
    elapsedMs,
    form,
    metrics: observed.metrics,
    runtime: observed.runtime,
    stability,
    result,
    node: node?.id,
    loop: guidance?.loop,
    action,
    at: new Date().toISOString(),
    state,
    screen: view.viewport.join("×"),
    frame: r.scopes?.map((x) => x.index).join(".") || undefined,
    visual: view.visual,
    interaction,
    uiReview,
    layoutChange,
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

  r.last = view;
  delete r.needsRescan;
  save(r);
  const stateInfo = runState(r, guidance);
  const controls = view.items.map(label);
  const next = force ? controls : controls.filter((x) => !previous.has(x));
  return {
    id: r.id,
    ...stateInfo,
    updateNotice: await update,
    screenshotWarning,
    recordingWarning: r.steps.length === 1 ? r.recordingWarning : undefined,
    reused,
    mode: r.native ? "native" : undefined,
    step: r.steps.length,
    elapsedMs,
    navigation: r.steps.length === 1 ? r.navigation : undefined,
    form,
    metrics: observed.metrics?.slice(-20),
    persistent: r.persistent,
    action,
    seen,
    stability,
    result,
    tips: view.tips,
    prevented: prevented.length || undefined,
    explore: r.plan
      ? {
          ...guidance,
          node: node?.id,
          total: r.plan.branches.length,
          shotsLeft: stateInfo.budget.shotsLeft,
          remaining: stateInfo.budget.stepsLeft,
          next: guidance!.next.slice(0, 8),
        }
      : undefined,
    state,
    viewport: view.viewport,
    visual: view.visual,
    interaction,
    uiReview,
    layoutChange,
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
      force || fresh.some((a) => view.issues.includes(a) || visual.includes(a))
        ? styles
        : undefined,
    shot: file && join(dir(r), file),
  };
}
async function begin(r: Run) {
  r.actionStarted = await request(
    r,
    "begin",
    String(r.steps.length + 1),
    r.simulation && !isEndpointMode(r.simulation.mode)
      ? describe(r.simulation)
      : "",
  );
}
async function checkLogin(r: Run, initialWait = false) {
  await verify(r);
  const state = await loginStatus(r, initialWait);
  if (state.loginState === "recovered") {
    r.notes.push("登录跳转后已重新绑定唯一匹配的目标标签页，未采集登录内容。");
    save(r);
  }
  return state;
}
async function connect(r: Run) {
  r.monitoring = true;
  // With an explicit allowlist, install the guard before initial navigation.
  if (
    r.deep &&
    (r.sitePolicy || r.diagnostics?.rules?.some((x) => x.readOnlyPost))
  )
    r.guarded = true;
  save(r);
  await attach(r);
  await begin(r);
}
function allowedPaths(r: Run) {
  return (
    r.diagnostics?.rules?.filter((x) => x.readOnlyPost).map((x) => x.path) ?? []
  );
}
async function start(
  url: string,
  flags: string[],
  existing: boolean,
  diagnostics?: NetworkConfig,
  policy?: CreatePolicy,
  overrides: ReturnType<typeof takeLimits> = {},
  targets?: Run["simulationTargets"],
) {
  if (flags.includes("--standard") && flags.includes("--deep"))
    throw Error("Choose either --deep or --standard");
  // The explicit single-create policy has always required an ordinary session.
  const deep =
    flags.includes("--deep") || (!policy && !flags.includes("--standard"));
  const limits = resolveLimits(deep, overrides);
  const visible = flags.includes("--visible");
  const manual = flags.includes("--manual-login");
  const useNative = flags.includes("--native");
  if (targets && (!existing || !deep || useNative))
    throw Error("simulationTargets require deep CDP attach");
  let temporary = flags.includes("--temporary");
  let recording = flags.includes("--record");
  if (policy && (deep || useNative || recording))
    throw Error("Dashboard authorization requires ordinary CDP mode");
  if (manual && !visible) throw Error("--manual-login requires --visible");
  if (useNative && diagnostics) throw Error("Network diagnostics require CDP");
  if (!deep && diagnostics?.rules?.some((x) => x.readOnlyPost))
    throw Error("readOnlyPost requires --deep");
  const u = new URL(url);
  if (!["https:", "http:"].includes(u.protocol) || u.username || u.password)
    throw Error("Use an HTTP(S) test URL without credentials");
  if (
    existing &&
    (u.search || (u.hash && !/^#\/[a-zA-Z0-9_./-]*$/.test(u.hash)))
  )
    throw Error("Use an origin and path with optional #/route only for attach");
  // Resolve from the trusted local configuration once, before connecting or navigating.
  const sitePolicy = sitePolicyFor(u);
  if (sitePolicy) {
    if (!deep || useNative)
      throw Error(
        "此站点已配置接口策略，仅支持深度 CDP 模式。普通或原生模式无法执行该策略。",
      );
    diagnostics = mergePostGrants(sitePolicy, diagnostics);
  }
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
    limits,
    createPolicy: policy,
    sitePolicy,
    diagnostics,
    ...(deep ? { deep, plan: { branches: [] } as Exploration } : {}),
    persistent: !existing && !recording && !temporary,
    loginPath: manual ? u.pathname : undefined,
    loginRoute: manual ? loginRoute(u) : undefined,
    simulationTargets: targets,
    native: useNative || undefined,
    attached: existing ? u.pathname : undefined,
    route: existing && (u.hash || targets) ? u.hash : undefined,
    recording,
    id: randomUUID(),
    origin: u.origin,
    tab: "",
    endpoint: "",
    ws: "",
    started: Date.now(),
    steps: [],
    recordingWarning,
    notes: recordingWarning ? [recordingWarning] : [],
    closed: false,
  };
  if (policy)
    r.notes.push(
      "已配置新建仪表盘的一次性授权。仅允许指定页面、名称完全一致、外链为否的普通仪表盘，提交后需复查实际结果。",
    );
  if (sitePolicy)
    r.notes.push(
      "站点接口策略 · " +
        sitePolicy.origin +
        (sitePolicy.allowOnly
          ? " · 严格白名单"
          : " · 默认允许 " + (sitePolicy.allowedMethods.join("、") || "无")) +
        " · 白名单 " +
        (sitePolicy.allow.join("、") || "无") +
        " · 黑名单 " +
        (sitePolicy.deny.join("、") || "无") +
        "。黑名单优先。",
    );
  const allowed = allowedPaths(r);
  if (allowed?.length)
    r.notes.push(
      "深度模式允许主文档同源只读 POST · " +
        allowed.join("、") +
        "。保护开启后由 Playwright 代发，不跟随重定向，耗时包含转发开销。",
    );
  mkdirSync(dir(r), { recursive: true, mode: 0o700 });
  const update = checkForUpdate(root);
  try {
    if (useNative) {
      r.notes.push(
        "Chrome 原生模式 · 仅主文档 DOM，深度模式支持受限点击、滚动与模拟悬停。无请求拦截、网络诊断或录像。截图仅保留目标窗口的网页区域。",
      );
    } else if (existing) {
      if (targets)
        r.notes.push(
          "已限定当前标签页的模拟范围 · " +
            targets.map((t) => t.method + " " + t.path).join("、") +
            "。模拟授权不会放行真实 POST。",
        );
      await connect(r);
      r.guarded = r.deep;
      if (r.deep)
        r.notes.push(
          "已接入现有标签页，深度模式会拦截未获放行的非 GET、HEAD、OPTIONS 请求。被拦截的查询可能影响显示。",
        );
      r.started = Date.now();
    } else
      await launch(r, u.href, visible, manual ? undefined : () => connect(r));
    if (manual) {
      save(r);
      const login = await checkLogin(r, true);
      return {
        run: r,
        output: {
          id: r.id,
          persistent: r.persistent,
          updateNotice: await update,
          ...login,
          ...runState(r),
        },
      };
    }
    const output = await observe(
      r,
      existing ? "接入已打开的页面" : "打开页面",
      false,
      update,
    );
    return { run: r, output };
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
  const { limits, budget, stop } = runState(r);
  const warnings: string[] = [];
  if (r.needsRescan) warnings.push("中断后尚未复查页面，末次操作结果不确定。");
  const ending =
    stop?.action === "finish"
      ? { code: budget.reached ?? "explored", reason: stop.reason }
      : { code: "explicit", reason: "会话已主动结束" };
  try {
    if (r.guarded) {
      await wait(750);
      const late: string[] = await request(r, "guard").catch(() => {
        warnings.push("请求保护连接已断开，请复查末次操作。");
        return [];
      });
      r.notes.push(...late);
      // The dedicated guard stays connected until Chrome closes. This also
      // protects late, debounced requests during browser shutdown.
    }
    if (r.monitoring) {
      const tail = await request(
        r,
        "drain",
        JSON.stringify(r.cursor ?? null),
      ).catch(() => undefined);
      if (tail) {
        r.tail = tail.metrics;
        r.runtimeTail = tail.runtime;
        r.notes.push(...tail.alerts);
      } else warnings.push("未能采集结束前的网络事件。");
    }
    if (r.attached) {
      if (!r.native)
        await request(r, "finish").catch((e) => {
          if (!["ENOENT", "ECONNREFUSED"].includes(e.code)) throw e;
          warnings.push("浏览器连接已断开。");
        });
      delete r.simulation;
    } else await cleanup(r);
  } catch (e) {
    logSession(dir(r), "finish", "cleanup-failed", e);
    warnings.push("未能确认浏览器资源已释放，请检查原浏览器和连接。");
  }
  try {
    await finishEvidence(r);
  } catch (e) {
    logSession(dir(r), "finish", "evidence-failed", e);
    warnings.push("录像整理失败，请核对已保存的截图。");
  }
  if (warnings.length) {
    ending.code = "interrupted";
    ending.reason = "阶段性报告。" + warnings.join("");
  }
  r.closed = true;
  r.ending = ending;
  r.notes.push(
    ending.reason +
      "。本次上限 " +
      limits.maxSteps +
      " 次观察、" +
      limits.maxScreenshots +
      " 张截图、" +
      limits.maxMinutes +
      " 分钟。",
  );
  save(r);
  return finalReport(r, limits, budget);
}

function finalReport(
  r: Run,
  limits: ReturnType<typeof limitsFor>,
  budget: ReturnType<typeof runState>["budget"],
) {
  return {
    limits,
    budget,
    ending: r.ending,
    layout: layoutSummary(r.steps),
    report: join(dir(r), "report.html"),
    summary: join(dir(r), "summary.json"),
  };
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
      const guidance = planNext(r.plan, r.last, r.native);
      const state = runState(r, guidance);
      return {
        truncated: r.plan.truncated,
        ...guidance,
        ...state,
        viewportPlan: viewportPlan(r, state.budget),
        node: r.plan.graph?.current,
        branches: r.plan.branches.map((b) => ({ ...b, ref: ids.get(b.key) })),
      };
    }
    mark(
      r.plan,
      r.last.items.find((i) => i.id === ref)?.key ?? ref,
      op,
      text,
      r.steps.length,
    );
    save(r);
    return { ok: true, ...runState(r) };
  }
  if (op === "list") {
    return r.last?.items.map(label) ?? [];
  }
  if (r.loginPath) {
    const login = await checkLogin(r);
    if (login.waitingForLogin || op === "status") return { id: r.id, ...login };
    if (!["scan", "shot"].includes(op)) throw Error("Run scan after sign-in");
    await connect(r);
    delete r.loginPath;
    delete r.loginRoute;
    delete r.priorTabs;
    r.started = Date.now();
    save(r);
  }
  if (
    !(op === "network" && ref === "reset") &&
    r.attached &&
    r.simulationTargets &&
    r.simulation &&
    !(await request(r, "simulating"))
  ) {
    delete r.simulation;
    r.notes.push("目标标签页地址已变化或已关闭，已撤销接口模拟。");
    save(r);
    if (!["status", "scan", "shot", "network"].includes(op))
      throw Error(
        "接口模拟已撤销，本次未操作。请用 ui_status 和 ui_scan 核实页面后重新设置。",
      );
  }
  if (op === "status")
    return {
      id: r.id,
      waitingForLogin: false,
      step: r.steps.length,
      deep: !!r.deep,
      origin: r.origin,
    };
  const { reached } = remaining(limitsFor(r), r.steps.length, r.started);
  if (
    reached &&
    !(
      op === "network" &&
      ref === "reset" &&
      !text &&
      (r.simulation || r.simulationTargets)
    )
  )
    throw Error("Budget reached (" + reached + "). Add notes and finish.");
  if (
    r.native &&
    !["scan", "shot", "scroll", "pan", "hover", "click"].includes(op)
  )
    throw Error("原生模式仅支持扫描、截图、滚动、模拟悬停与受限点击");
  if (!r.attached) await verify(r);
  if (op === "scan" || op === "shot")
    return observe(r, "复查页面", op === "shot");
  const recovery =
    r.plan && r.last && planNext(r.plan, r.last, r.native).recovery;
  const expected =
    recovery?.action === [op, ref, text].filter(Boolean).join(" ")
      ? recovery.expected
      : undefined;
  if (op === "frame") {
    if (r.attached && r.simulation && ref !== "top")
      throw Error("Reset the attached simulation before entering a frame");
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
      undefined,
      undefined,
      "frame",
      expected,
    );
  }
  if (!r.last)
    throw Error("After sign-in return to the test origin and scan first");
  if (op === "network") {
    if (
      isEndpointMode(ref) ||
      (ref === "reset" &&
        (isEndpointMode(r.simulation?.mode) || !!r.simulationTargets))
    ) {
      if (!r.monitoring || (r.scopes?.length && ref !== "reset"))
        throw Error("Endpoint simulation requires the main frame");
      if (ref !== "reset" && r.simulation)
        throw Error("Reset the previous network simulation first");
      if (ref === "reset" && text)
        throw Error("Reset takes no other arguments");
      const next = ref === "reset" ? undefined : injection(ref, text).scenario;
      checkSimulation(r, next);
      const ruleStep = r.steps.length + 1;
      const inScope = await request(r, "simulate", ref, text, String(ruleStep));
      if (next)
        (r.simulationRules ??= []).push({
          step: ruleStep,
          label: describe(next),
        });
      if (r.deep) r.guarded = true;
      r.simulation = next;
      if (!next && r.attached && !inScope) {
        save(r);
        return {
          network: describe(undefined),
          targetUnavailable: true,
          ...runState(r),
        };
      }
    } else {
      if (r.deep)
        throw Error(
          "Network simulation cannot be combined with deep request protection. Use timeout, http or mock in a temporary run.",
        );
      if (r.attached || r.persistent !== false || r.scopes?.length)
        throw Error(
          "Network simulation requires --temporary in the main frame",
        );
      const next = simulation(ref, text);
      if (r.simulation && next)
        throw Error("Reset the previous network simulation first");
      await request(r, "conditions", ref, text);
      r.simulation = next;
    }
    save(r);
    if (reached || r.needsRescan)
      return { network: describe(r.simulation), ...runState(r) };
    return observe(r, "网络条件 · " + describe(r.simulation));
  }
  const item = r.last?.items.find((i) => i.id === ref);
  const formOp = isFormOp(op);
  if (formOp) {
    if (r.native || r.deep || !r.monitoring)
      throw Error("Form commands require ordinary CDP mode");
    if (
      ["preflight", "submit-create", "verify-created"].includes(op) &&
      !r.createPolicy
    )
      throw Error("Missing --dashboard-create authorization");
    if (
      ((op === "choose" || op === "fill") && !text) ||
      text.length > 200 ||
      /[\r\n]/.test(text) ||
      (!["choose", "fill", "expect"].includes(op) && text)
    )
      throw Error("Invalid form arguments");
    if (
      op === "submit-create" &&
      r.steps.at(-1)?.action.split(" ")[0] !== "preflight"
    )
      throw Error("Dashboard preflight required");
  }
  const special =
    item?.special &&
    (op === item.special ||
      (op === "preflight" && item.special === "submit-create"));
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
  } else if (op !== "escape" && op !== "verify-created") {
    if (
      !(
        formOp ||
        ["click", "type", "hover"].includes(op) ||
        (r.deep && op === "pan")
      ) ||
      !item ||
      item.covered ||
      (item.blocked && !special)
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
      expected,
    );
  }
  if (r.deep && !r.guarded) {
    if (r.attached) throw Error("Restart this session with deep protection");
    await request(r, "protect");
    r.guarded = true;
    r.notes.push(
      "深度模式自首次交互起拦截未获放行的非 GET、HEAD、OPTIONS 请求。被拦截的查询可能影响页面显示。",
    );
    save(r);
  }
  if (r.guarded && op === "resize") {
    const late: string[] = await request(r, "guard");
    r.notes.push(...late);
  }
  const stop = r.recording ? await startClip(r) : undefined;
  let success = false;
  try {
    await begin(r);
    const result = await request(r, op, ref, text);
    const output = await observe(
      r,
      op +
        " " +
        (op === "pan" ? text + " " : "") +
        (item?.label ?? ref) +
        (op === "resize" ? "×" + text : ""),
      op === "resize" ||
        op === "preflight" ||
        op === "submit-create" ||
        op === "verify-created",
      undefined,
      item,
      op,
      expected,
      formOp && typeof result === "object" ? result : undefined,
      !formOp && typeof result === "object" ? result : undefined,
    );
    success = true;
    return output;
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
    const { run: r, output } = await start(
      url,
      ["--standard", "--temporary"],
      false,
    );
    print(output);
    try {
      const target = (name: string) =>
        r.last!.items.find((i) => i.label === name)!.id;
      print(await step(r, "click", target("更多筛选")));
      print(await step(r, "type", target("搜索地区"), "Shanghai"));
      print(await step(r, "click", target("查询")));
      print(await step(r, "shot"));
      const found = r.steps.flatMap((s) => s.alerts).join("\n");
      for (const signal of [
        "横向溢出",
        "被遮挡",
        "文字疑似截断",
        "弹窗超出",
        "HTTP · GET /stats 503",
        "Console · 控制台报错",
      ]) {
        if (!found.includes(signal))
          throw Error("Missing demo signal: " + signal);
      }
      if (!r.last?.items.some((i) => i.valueState[1] === 8))
        throw Error("Text input did not reach the page");
      await step(
        r,
        "note",
        "本地演示 · Playwright 通过 CDP 操作 Chrome，已验证输入、点击和六类预埋信号。",
      );
    } finally {
      print(await finish(r));
    }
  } finally {
    await server.terminate();
  }
}
// Both transports share argument validation, locks, safety gates and evidence.
export async function runCommand(
  args: string[],
  transport: "cli" | "mcp",
  signal?: AbortSignal,
) {
  const [op, id, ref, text] = args;
  if (op === "doctor") return doctor();
  const flags = args.slice(2);
  let config: NetworkConfig | undefined;
  let policy: CreatePolicy | undefined;
  if (op === "open" || op === "attach") {
    const createIndex = flags.indexOf("--dashboard-create");
    if (createIndex >= 0) {
      const file = flags.splice(createIndex, 2)[1];
      if (!file || file.startsWith("--"))
        throw Error("Expected --dashboard-create FILE");
      policy = createPolicy(readFileSync(file, "utf8"));
    }
    const inline = flags.indexOf("--read-only-posts");
    if (inline >= 0 && transport === "mcp") {
      const paths: string[] = JSON.parse(flags.splice(inline, 2)[1]);
      config = networkConfig(
        JSON.stringify({
          rules: paths.map((path) => ({ path, readOnlyPost: true })),
        }),
      );
    }
    const index = flags.indexOf("--network-config");
    if (index >= 0) {
      const file = flags.splice(index, 2)[1];
      if (!file || file.startsWith("--"))
        throw Error("Expected --network-config FILE");
      config = networkConfig(readFileSync(file, "utf8"));
    }
    const targetIndex = flags.indexOf("--simulation-targets");
    const targets =
      targetIndex < 0
        ? undefined
        : simulationTargets(flags.splice(targetIndex, 2)[1]);
    const overrides = takeLimits(flags);
    const existing = op === "attach";
    const allowed = existing
      ? ["--native", "--deep", "--standard"]
      : [
          "--deep",
          "--standard",
          "--visible",
          "--record",
          "--manual-login",
          "--temporary",
        ];
    if (
      !id ||
      flags.some((f) => !allowed.includes(f)) ||
      new Set(flags).size !== flags.length
    )
      throw Error(
        (existing
          ? "Use attach URL [--deep | --standard] [--native | --network-config FILE] [--simulation-targets JSON]"
          : "Use open URL [--deep | --standard] [--temporary] [--visible [--manual-login] | --record]") +
          " [--max-steps N] [--max-screenshots N] [--max-minutes N]",
      );
    const { run, output } = await start(
      id,
      flags,
      existing,
      config,
      policy,
      overrides,
      targets,
    );
    return {
      ...output,
      transport,
      deep: !!run.deep,
      readOnlyPostPaths: allowedPaths(run),
      sitePolicy: run.sitePolicy,
      simulationTargets: run.simulationTargets,
    };
  }
  if (!/^[a-f0-9-]{36}$/.test(id || ""))
    throw Error(
      "Usage: doctor | demo | attach URL [--deep | --standard] [--native] | open URL [--deep | --standard] [--temporary] [--visible [--manual-login]|--record] | network RUN slow|offline|abort /path|timeout JSON|http JSON|mock JSON|reset | status RUN | frame RUN INDEX ORIGIN | frame RUN top | click|hover|type|open-form|fill|clear|choose|expect|preflight|submit-create|verify-created|scroll|pan|plan|checked|skip|resize|escape|scan|shot|list|issue|note|finish RUN_ID [target] [text]",
    );
  if (
    isFormOp(op) &&
    args.length !==
      (op === "verify-created"
        ? 2
        : ["expect", "fill", "choose"].includes(op)
          ? 4
          : 3)
  )
    throw Error("Use form operation RUN REF [value]");
  if (op === "network" && args.length > 4)
    throw Error("Pass one network rule per call");
  const folder = dir({ id } as Run);
  return withSessionLock(
    folder,
    op,
    async (recovered) => {
      const r: Run = JSON.parse(
        readFileSync(join(folder, "session.json"), "utf8"),
      );
      if (r.id !== id) throw Error("Invalid session");
      // A crash can happen between committing the closed snapshot and writing HTML.
      if (r.closed && (op === "finish" || op === "status")) {
        const { limits, budget } = runState(r);
        const report = finalReport(r, limits, budget);
        if (
          recovered ||
          !existsSync(report.report) ||
          !existsSync(report.summary)
        )
          save(r);
        return {
          ...report,
          id,
          closed: true,
          transport,
          deep: !!r.deep,
        };
      }
      if (op === "review" && r.closed) {
        const items = JSON.parse(ref);
        if (!Array.isArray(items)) throw Error("Expected an array of issues");
        r.issues = items.map((x) =>
          validateEvidence(
            parseIssue(JSON.stringify(x), r.steps.length),
            r.steps,
          ),
        );
        save(r, true);
        return { report: join(dir(r), "review.html") };
      }
      if (r.closed) throw Error("Invalid or closed session");
      if (recovered) {
        r.needsRescan = true;
        r.notes.push(
          "第 " +
            r.steps.length +
            " 步后检测到持锁进程已退出。已恢复保存的进度，未重放操作。",
        );
        save(r);
      }
      signal?.throwIfAborted();
      if (
        r.needsRescan &&
        !(op === "network" && ref === "reset" && r.simulationTargets) &&
        ![
          "status",
          "scan",
          "shot",
          "plan",
          "list",
          "issue",
          "note",
          "finish",
          "skip",
          "checked",
        ].includes(op)
      )
        throw Error(
          "会话已恢复。请先用 ui_scan 复查页面，勿重放操作。无法复查时用 ui_finish 生成阶段性报告。",
        );
      const output = await step(r, op, ref, text);
      if (op === "status")
        return {
          ...output,
          readOnlyPostPaths: allowedPaths(r),
          sitePolicy: r.sitePolicy,
          simulationTargets: r.simulationTargets,
          network: describe(r.simulation),
          ...runState(r),
          transport,
          deep: !!r.deep,
          ...(r.needsRescan && {
            needsRescan: true,
            report: join(folder, "report.html"),
          }),
        };
      return output;
    },
    signal,
  );
}
// Node 23.11 supports TypeScript but does not expose import.meta.main.
if (
  import.meta.main ??
  (process.argv[1] &&
    existsSync(process.argv[1]) &&
    realpathSync(process.argv[1]) === import.meta.filename)
) {
  try {
    const raw = process.argv.slice(2);
    // Older installers run a standalone doctor after updating the checkout.
    // Reject implicit CLI use before reading any session or policy file.
    const explicit = raw[0] === "--cli";
    if (!explicit && !(raw.length === 1 && raw[0] === "doctor"))
      throw Error(
        "UI Explorer 默认仅使用 MCP。请检查 ui-explorer 服务，新测试用 ui_open，恢复会话用 ui_status。禁止自动回退 CLI。仅当用户明确指定 CLI 时才可在子命令前加 --cli。",
      );
    if (!explicit) {
      // The pre-migration installer keeps running after git merge. Its bare
      // doctor requires an executable "dt" path. Chrome now hosts CDP itself.
      const checks = doctor();
      const chrome = checks.find((check) => check.name === "chrome")!;
      print([...checks, { ...chrome, name: "dt", backend: "cdp" }]);
    } else if (raw[1] === "demo") await demo();
    else print(await runCommand(raw.slice(1), "cli"));
  } catch (e) {
    console.error(e instanceof Error ? e.message : String(e));
    process.exitCode = 1;
  }
}
