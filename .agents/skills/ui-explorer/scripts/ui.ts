import { randomUUID, createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import {
  doctor,
  launch,
  verify,
  scan,
  act,
  dir,
  cleanup,
  diagnostics,
  shot,
} from "./browser.ts";
import { save, type Run } from "./report.ts";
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
async function observe(r: Run, action: string, force = false) {
  await wait(400);
  const view = scan(r);
  const previous = new Set(r.last?.items.map(label));
  const state = createHash("sha256")
    .update(JSON.stringify(view))
    .digest("hex")
    .slice(0, 12);
  const alerts = [...view.issues, ...diagnostics(r)];
  const seen = r.steps.some((s) => s.state === state);
  const fresh = alerts.filter(
    (a) => !r.steps.some((s) => s.alerts.includes(a)),
  );
  const capture =
    (force || fresh.length > 0 || !r.steps.length) &&
    r.steps.filter((s) => s.shot).length < 15;
  const file = capture
    ? `step-${String(r.steps.length + 1).padStart(3, "0")}.png`
    : undefined;
  if (file) shot(r, file);
  r.steps.push({
    action,
    at: new Date().toISOString(),
    state,
    screen: view.viewport.join("×"),
    alerts,
    shot: file,
    clipped: view.truncated,
  });
  const changedText = r.last?.textSample !== view.textSample;
  r.last = view;
  save(r);
  const controls = view.items.map(label);
  const next = force ? controls : controls.filter((x) => !previous.has(x));
  print({
    id: r.id,
    step: r.steps.length,
    action,
    seen,
    state,
    viewport: view.viewport,
    controls: next.slice(0, 35),
    removed: [...previous].filter((x) => !controls.includes(x)).slice(0, 10),
    text: changedText ? view.textSample : undefined,
    total: view.items.length,
    more: next.length > 35 || view.truncated,
    alerts: fresh,
    shot: file && join(dir(r), file),
  });
}
async function start(url: string, visible = false) {
  const u = new URL(url);
  if (!["https:", "http:"].includes(u.protocol) || u.username || u.password)
    throw Error("Use an HTTP(S) test URL without credentials");
  if (doctor().some((x) => !x.installed))
    throw Error("Missing prerequisites. Run doctor.");
  const r: Run = {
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
  try {
    await launch(r, u.href, visible);
    await observe(r, "打开页面");
    return r;
  } catch (e) {
    await cleanup(r);
    throw e;
  }
}
async function finish(r: Run) {
  await cleanup(r);
  r.closed = true;
  save(r);
  print({ report: join(dir(r), "report.html") });
}
async function step(r: Run, op: string, ref = "", text = "") {
  if (op === "finish") return finish(r);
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
  if (r.steps.length >= 60 || Date.now() - r.started > 10 * 60 * 1000)
    throw Error("Budget reached. Add notes and finish.");
  await verify(r);
  if (op === "scan" || op === "shot")
    return observe(r, "复查页面", op === "shot");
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
  act(r, op, ref, text);
  await observe(
    r,
    op + " " + (item?.label ?? ref) + (op === "resize" ? "×" + text : ""),
    op === "resize",
  );
}
async function demo() {
  const server = new Worker(new URL("./fixture.ts", import.meta.url));
  const [url] = await once(server, "message");
  try {
    const r = await start(url);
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
  if (op === "demo") return demo();
  if (op === "open") return start(id, ref === "--visible");
  if (!/^[a-f0-9-]{36}$/.test(id || ""))
    throw Error(
      "Usage: doctor | demo | open URL [--visible] | click|hover|type|scroll|resize|escape|scan|shot|list|note|finish RUN_ID [target] [text]",
    );
  const path = join(dir({ id } as Run), "session.json");
  const lock = path + ".lock";
  writeFileSync(lock, String(process.pid), { flag: "wx" });
  try {
    const r: Run = JSON.parse(readFileSync(path, "utf8"));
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
