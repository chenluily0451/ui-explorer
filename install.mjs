import { execFileSync } from "node:child_process";
import {
  accessSync,
  constants,
  existsSync,
  lstatSync,
  mkdirSync,
  realpathSync,
  symlinkSync,
} from "node:fs";
import { homedir } from "node:os";
import { delimiter, dirname, join, resolve } from "node:path";

const home = homedir();
const fromStdin = !process.argv[1] || process.argv[1] === "-";
const repo = "https://github.com/chenluily0451/ui-explorer.git";
const skill = ".agents/skills/ui-explorer";
const shared = join(home, skill);
const gemini = join(home, ".gemini/config/skills/ui-explorer");
const editors = [
  {
    name: "Cursor",
    apps: ["Cursor"],
    bins: ["cursor", "cursor-agent"],
    target: shared,
  },
  { name: "Codex", apps: ["Codex"], bins: ["codex"], target: shared },
  {
    name: "Antigravity",
    apps: ["Antigravity IDE", "Antigravity"],
    bins: ["antigravity", "antigravity-ide", "agy"],
    target: gemini,
  },
];

function executable(file) {
  try {
    accessSync(file, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function onPath(bin) {
  return process.env.PATH.split(delimiter).some((dir) =>
    executable(join(dir, bin)),
  );
}

function detected({ apps, bins }) {
  if (bins.some(onPath)) return true;
  if (process.platform === "darwin") {
    return ["/Applications", join(home, "Applications")].some((dir) =>
      apps.some((name) => existsSync(join(dir, name + ".app"))),
    );
  }
  return [
    "/usr/share/applications",
    join(home, ".local/share/applications"),
  ].some((dir) => bins.some((bin) => existsSync(join(dir, bin + ".desktop"))));
}

function checkout() {
  // Local invocation uses this checkout. With stdin, never run code from cwd.
  if (!fromStdin) return import.meta.dirname;
  for (const link of [shared, gemini]) {
    if (
      !lstatSync(link, { throwIfNoEntry: false })?.isSymbolicLink() ||
      !existsSync(link)
    )
      continue;
    const source = realpathSync(link);
    const root = resolve(source, "../../..");
    if (join(root, skill) === source && existsSync(join(root, ".git")))
      return root;
  }
  return join(home, ".local/share/ui-explorer");
}

function main() {
  const [major, minor] = process.versions.node.split(".").map(Number);
  if (major < 22 || (major === 22 && minor < 18))
    throw Error("请安装 Node.js 22.18 或更高版本。");
  if (!["darwin", "linux"].includes(process.platform))
    throw Error("当前仅支持 macOS 和 Linux。");
  const args = process.argv.slice(2);
  const dry = args.includes("--dry-run");
  const names = args
    .filter((arg) => arg !== "--dry-run")
    .map((arg) => arg.toLowerCase());
  const selected = names.length
    ? editors.filter((e) => names.includes(e.name.toLowerCase()))
    : editors.filter(detected);
  if (
    !selected.length ||
    (names.length > 0 && selected.length !== new Set(names).size)
  )
    throw Error("未识别到编辑器。可手动指定 cursor、codex 或 antigravity。");
  console.log("目标编辑器", selected.map((e) => e.name).join(", "));
  const root = checkout();
  const source = join(root, skill);
  console.log("仓库", root);
  const targets = [...new Set(selected.map((e) => e.target))];
  const pending = [];
  for (const target of targets) {
    const entry = lstatSync(target, { throwIfNoEntry: false });
    if (!entry) {
      console.log("待创建", target);
      pending.push(target);
    } else if (
      entry.isSymbolicLink() &&
      existsSync(target) &&
      existsSync(source) &&
      realpathSync(target) === realpathSync(source)
    ) {
      console.log("已安装", target);
    } else {
      throw Error("目标已被占用或链接失效，请先检查，未覆盖 " + target);
    }
  }
  if (dry) {
    console.log("仅预览，未修改任何文件。");
    return;
  }
  install(root, source, pending);
}

function install(root, source, pending) {
  const run = (cmd, args) =>
    execFileSync(cmd, args, {
      cwd: root,
      stdio: ["ignore", "inherit", "inherit"],
    });
  const read = (cmd, args) =>
    execFileSync(cmd, args, {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "inherit"],
    }).trim();
  const fresh = !lstatSync(root, { throwIfNoEntry: false });
  const needNpm =
    !executable(join(root, "node_modules/.bin/chrome-devtools")) ||
    !existsSync(join(root, "node_modules/playwright-core/package.json"));
  const needUv = !executable(join(root, ".venv/bin/browser-use"));
  const missing = [
    ...(fromStdin ? ["git"] : []),
    ...(needNpm || needUv ? ["npm"] : []),
    ...(needUv ? ["uv"] : []),
  ].filter((bin) => !onPath(bin));
  if (missing.length)
    throw Error("请先安装 " + missing.join(", ") + "，再重试。");
  if (fresh) {
    mkdirSync(dirname(root), { recursive: true });
    execFileSync(
      "git",
      ["clone", "--depth", "1", "--branch", "main", repo, root],
      { stdio: ["ignore", "inherit", "inherit"] },
    );
  } else if (fromStdin) {
    const origin =
      existsSync(join(root, ".git")) &&
      read("git", ["config", "--local", "--get", "remote.origin.url"]);
    if (
      !origin ||
      ![
        repo,
        repo.slice(0, -4),
        "git@github.com:chenluily0451/ui-explorer.git",
      ].includes(origin)
    )
      throw Error("不是预期的 UI Explorer 仓库，未修改 " + root);
  }
  if (!existsSync(join(source, "SKILL.md")))
    throw Error("仓库不完整，缺少 SKILL.md");
  if (needNpm) run("npm", ["ci", "--no-audit", "--no-fund"]);
  if (needUv) run("npm", ["run", "setup"]);
  const checks = JSON.parse(
    read(process.execPath, [join(source, "scripts/ui.ts"), "doctor"]),
  );
  for (const name of ["chrome", "bu", "dt"]) {
    if (
      !checks.some(
        (check) =>
          check.name === name && check.installed && executable(check.path),
      )
    )
      throw Error(
        name === "chrome"
          ? "请安装 Chrome 或设置 CHROME_PATH，再重试。"
          : "依赖检查失败 " + name,
      );
  }
  for (const target of pending) {
    mkdirSync(dirname(target), { recursive: true });
    symlinkSync(source, target, "dir");
    console.log("已创建", target);
  }
  console.log(
    "安装完成。新建 Agent 对话，输入「用 UI Explorer 检查我的测试页面」并附上地址。",
  );
}

try {
  main();
} catch (error) {
  console.error("UI Explorer 安装失败", error.message);
  process.exitCode = 1;
}
