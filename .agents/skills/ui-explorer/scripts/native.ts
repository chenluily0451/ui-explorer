import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { inspect, type View } from "./page.ts";
import type { Session } from "./browser.ts";
import { collect } from "./signals.ts";

export function nativeCode(
  url: string,
  deep: boolean,
  op: string,
  ref = "",
  text = "",
) {
  if (!["scan", "hover", "pan", "scroll"].includes(op))
    throw Error(
      "Chrome 原生模式仅支持 scan、hover、pan、scroll。点击请使用有请求保护的 CDP 深度模式。",
    );
  const delta = Number(op === "pan" ? text : ref);
  if (
    ["pan", "scroll"].includes(op) &&
    (!Number.isInteger(delta) || !delta || Math.abs(delta) > 9999)
  )
    throw Error("Invalid distance");
  if (["hover", "pan"].includes(op) && !ref) throw Error("Missing reference");
  return `(()=>{
 if(location.href!==${JSON.stringify(url)} || window!==top) return "";
 const read=(${inspect.toString()});
 const args=[${JSON.stringify(new URL(url).origin)},${JSON.stringify(ref)},"top",false,${deep}];
 ${
   op === "scan"
     ? "const v=read(...args);return JSON.stringify(v);"
     : op === "scroll"
       ? `window.scrollBy({top:${delta},behavior:"instant"})`
       : op === "pan"
         ? `read(...args,${delta})`
         : `
 const item=read(...args);
 const el=document.elementFromPoint(item.x,item.y);
 if(!el)return "";
 for(const type of ["mouseover","mousemove"])el.dispatchEvent(new MouseEvent(type,{bubbles:true,clientX:item.x,clientY:item.y,view:window}));
 `
 }
 return "ok";
 })()`;
}

export function native(s: Session, op: string, ref = "", text = "") {
  if (process.platform !== "darwin" || !s.attached)
    throw Error("Native attach requires macOS Google Chrome");
  const url = s.origin + s.attached + (s.route ?? "");
  const code = nativeCode(url, !!s.deep, op, ref, text);
  const result = execute(s, url, code);
  if (op !== "scan" && result !== "ok") throw Error("Native action failed");
  const view = op === "scan" ? (JSON.parse(result) as View) : undefined;
  return {
    view,
    observation: collect([], []),
    styles: view?.layout.map((x) => x.kind + " " + x.detail) ?? [],
  };
}
function execute(
  s: Session,
  url: string,
  code: string,
  active = false,
): string {
  // Pass the script through stdin. Never interpret page output as JXA.
  const jxa = `
 const app=Application("Google Chrome");
 if(!app.running())throw Error("Chrome 未运行");
 let win;const tabs=[];
 for(const w of app.windows())for(const t of w.tabs())if(t.url()===${JSON.stringify(url)}){tabs.push(t);win=w;}
 if(tabs.length!==1)throw Error("请保留一个 URL 完全匹配的 Chrome 标签页");
 const id=String(tabs[0].id());
 if(${JSON.stringify(s.tab)} && id!==${JSON.stringify(s.tab)})throw Error("原标签页已关闭或替换");
 if(${active} && (String(win.activeTab.id())!==id || win.minimized()))throw Error("目标标签页不在窗口前台");
 const result=tabs[0].execute({javascript:${JSON.stringify(code)}});
 JSON.stringify({id,result,windowId:String(win.id()),bounds:win.bounds()})`;
  const p = spawnSync("/usr/bin/osascript", ["-l", "JavaScript", "-"], {
    input: jxa,
    encoding: "utf8",
    timeout: 20000,
    maxBuffer: 12 * 1024 * 1024,
  });
  if (p.status !== 0)
    throw Error(
      [
        "Chrome 未运行",
        "目标标签页不在窗口前台",
        "请保留一个 URL 完全匹配的 Chrome 标签页",
        "原标签页已关闭或替换",
      ].find((x) => p.stderr?.includes(x)) ??
        "原生接入失败。检查 macOS 自动化权限、Chrome 允许 Apple 事件中的 JavaScript 及控件引用。",
    );
  const { id, result } = JSON.parse(p.stdout);
  if (!id || !result) throw Error("Chrome 页面已变化，请检查目标地址");
  s.tab = id;
  return active ? p.stdout.trim() : result;
}

export function nativeShot(s: Session, file: string, view: View) {
  const url = s.origin + s.attached + (s.route ?? "");
  const probe = () =>
    execute(
      s,
      url,
      `location.href===${JSON.stringify(url)} && document.visibilityState==="visible" ? JSON.stringify([innerWidth,innerHeight,devicePixelRatio,performance.timeOrigin,scrollX,scrollY,visualViewport.scale]) : ""`,
      true,
    );
  const before = probe();
  const { bounds: b, result } = JSON.parse(before);
  const [width, height, dpr, , , , zoom] = JSON.parse(result);
  if (
    zoom !== 1 ||
    !b ||
    b.width !== width ||
    view.viewport[0] !== width ||
    view.viewport[1] !== height ||
    height >= b.height
  )
    throw Error("视口与窗口不匹配，请关闭侧栏及停靠的开发者工具并恢复默认缩放");
  const image = spawnSync(
    "/usr/bin/swift",
    [
      join(import.meta.dirname, "viewport.swift"),
      ...[b.x, b.y, b.width, b.height, width, height, dpr].map(String),
    ],
    { timeout: 30000, maxBuffer: 32 * 1024 * 1024 },
  );
  if (
    image.status !== 0 ||
    !image.stdout?.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex"))
  )
    throw Error(
      image.status === 2
        ? "请检查 macOS 14+ 录屏权限"
        : image.status === 4
          ? "未唯一定位 Chrome 窗口"
          : "请检查 Swift 工具链及窗口状态",
    );
  if (probe() !== before) throw Error("截图期间目标标签页或窗口发生变化");
  writeFileSync(file, image.stdout, { mode: 0o600, flag: "wx" });
}
