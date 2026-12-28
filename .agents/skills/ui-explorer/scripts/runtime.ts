// Keep diagnostics useful without saving arbitrary console arguments, URL
// parameters, function names or the original exception stack.
export type RuntimeEvent = {
  kind: "Console" | "JavaScript" | "资源加载失败";
  summary: string;
  location?: string;
  step: number;
  requestId?: number;
};
type Location = { url: string; lineNumber: number; columnNumber: number };
export function scriptLocation(where?: Location, stack?: string) {
  const frame = stack
    ?.split("\n")
    .slice(1)
    .find(
      (line) =>
        /^\s*at /.test(line) &&
        /\.[cm]?[jt]sx?(?:[?#].*)?:\d+:\d+\)?$/.test(line),
    );
  const match = frame?.match(
    /(?:\(|\s)((?:https?|file):\/\/\S+):(\d+):(\d+)\)?$/,
  );
  const url = URL.parse(where?.url || match?.[1] || "");
  const name = url?.pathname.split("/").at(-1);
  if (!name || !/^[\w.-]{1,96}\.(?:[cm]?[jt]sx?|html?)$/i.test(name)) return;
  const line = where ? where.lineNumber + 1 : Number(match?.[2]);
  const column = where ? where.columnNumber + 1 : Number(match?.[3]);
  return line > 0 && column > 0 ? name + ":" + line + ":" + column : name;
}

export function errorSummary(raw: string, type: string) {
  const status = raw.match(
    /Failed to load resource.*?status of ([45]\d\d)\b/i,
  )?.[1];
  if (status) return "资源加载失败 · HTTP " + status;
  const error = raw.match(
    /\b(?:TypeError|RangeError|ReferenceError|SyntaxError|URIError|EvalError|AggregateError|DOMException|AbortError|NetworkError)\b/,
  )?.[0];
  const reasons: [RegExp, string][] = [
    [/Cannot read (properties|property) of (null|undefined)/i, "读取空值属性"],
    [/is not a function/i, "调用了非函数值"],
    [/is not defined/i, "引用未定义的变量"],
    [/Failed to fetch|Network Error/i, "网络请求失败"],
    [/unexpected token/i, "解析时遇到意外字符"],
    [/maximum call stack/i, "调用栈溢出"],
    [/timed? ?out|timeout/i, "请求超时"],
    [/content security policy/i, "内容安全策略拦截"],
    [/CORS policy/i, "跨域请求受限"],
    [/unhandled promise|uncaught \(in promise\)/i, "未处理的异步异常"],
  ];
  const reason = reasons.find(([pattern]) => pattern.test(raw))?.[1];
  return (
    [error, reason].filter(Boolean).join(" · ") ||
    (type === "exception" ? "未捕获异常" : "控制台报错")
  );
}
