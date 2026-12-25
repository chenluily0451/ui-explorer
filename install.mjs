#!/usr/bin/env node
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import {
  accessSync,
  constants,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { basename, delimiter, dirname, join, resolve } from "node:path";

const home = homedir();
const fromStdin = !process.argv[1] || process.argv[1] === "-";
const repo = "https://github.com/chenluily0451/ui-explorer.git";
const skill = ".agents/skills/ui-explorer";
const shared = join(home, skill);
const gemini = join(home, ".gemini/config/skills/ui-explorer");
const command = join(home, ".local/bin/ui-explorer");
const globalCLI = !fromStdin && basename(process.argv[1]) === "ui-explorer";
const args = process.argv.slice(2);
const updating = globalCLI ? args[0] === "update" : args.includes("--update");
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
  const root = checkout();
  if (globalCLI && (args.length === 0 || args[0] === "--help")) {
    console.log(
      "用法：ui-explorer update [--dry-run] 或 ui-explorer --version",
    );
    return;
  }
  if (globalCLI && args[0] === "--version") {
    console.log(
      "UI Explorer",
      git(root, "rev-parse", "--short=8", "HEAD"),
      root,
    );
    return;
  }
  if (globalCLI && (!updating || args.slice(1).some((a) => a !== "--dry-run")))
    throw Error("用法：ui-explorer update [--dry-run]");
  const dry = args.includes("--dry-run");
  const names = (globalCLI ? [] : args)
    .filter((arg) => !["--dry-run", "--update"].includes(arg))
    .map((arg) => arg.toLowerCase());
  // Upgrading must not opt a newly detected editor into a global install.
  const installed = [shared, gemini].filter((path) =>
    lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink(),
  );
  const selected = names.length
    ? editors.filter((e) => names.includes(e.name.toLowerCase()))
    : updating && installed.length
      ? editors.filter((e) => installed.includes(e.target))
      : editors.filter(detected);
  if (
    !selected.length ||
    (names.length > 0 && selected.length !== new Set(names).size)
  )
    throw Error("未识别到编辑器。可手动指定 cursor、codex 或 antigravity。");
  console.log("目标编辑器", selected.map((e) => e.name).join(", "));
  const source = join(root, skill);
  console.log("仓库", root);
  const targets = [...new Set(selected.map((e) => e.target))];
  const links = targets.map((target) => [target, source]);
  links.push([command, join(root, "install.mjs")]);
  const pending = [];
  for (const [target, destination] of links) {
    const entry = lstatSync(target, { throwIfNoEntry: false });
    if (!entry) {
      console.log("待创建", target);
      pending.push([target, destination]);
    } else if (
      entry.isSymbolicLink() &&
      existsSync(target) &&
      existsSync(destination) &&
      realpathSync(target) === realpathSync(destination)
    ) {
      console.log("已安装", target);
    } else {
      throw Error("目标已被占用或链接失效，请先检查，未覆盖 " + target);
    }
  }
  if (updating) update(root, dry);
  if (dry) {
    console.log("仅预览，未修改任何文件。");
    return;
  }
  install(root, source, pending);
}

function git(root, ...params) {
  return execFileSync("git", params, {
    cwd: root,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "inherit"],
  }).trim();
}

function verifyOrigin(root) {
  if (!existsSync(join(root, ".git")))
    throw Error("未找到已安装的 Git 仓库，请先安装 UI Explorer。");
  const origin = git(root, "config", "--local", "--get", "remote.origin.url");
  if (
    ![
      repo,
      repo.slice(0, -4),
      "git@github.com:chenluily0451/ui-explorer.git",
    ].includes(origin)
  )
    throw Error("不是预期的 UI Explorer 仓库，未修改 " + root);
}

// Remember the last working manifests so a failed setup is retried even
// when the checkout already advanced to the latest commit.
function manifests(root) {
  function fingerprint(...files) {
    const hash = createHash("sha256");
    for (const file of files) {
      const path = join(root, file);
      if (existsSync(path)) hash.update(readFileSync(path));
    }
    return hash.digest("hex");
  }
  return {
    npm: fingerprint("package.json", "package-lock.json"),
    uv: fingerprint("requirements.txt"),
  };
}

const stateFile = (root) => join(root, ".ui-explorer", "installed-deps.json");
function remember(root, state) {
  mkdirSync(dirname(stateFile(root)), { recursive: true, mode: 0o700 });
  writeFileSync(stateFile(root), JSON.stringify(state), { mode: 0o600 });
}

function update(root, dry) {
  verifyOrigin(root);
  if (git(root, "branch", "--show-current") !== "main")
    throw Error("仅支持更新 main 分支，请先检查当前分支。");
  const before = git(root, "rev-parse", "HEAD");
  const dirty = git(
    root,
    "--no-optional-locks",
    "status",
    "--porcelain",
    "--untracked-files=all",
  );
  if (dry) {
    const remote = git(
      root,
      "ls-remote",
      "--exit-code",
      "origin",
      "refs/heads/main",
    ).split(/\s/)[0];
    console.log(
      "本地",
      before.slice(0, 8),
      "远端 main",
      remote.slice(0, 8),
      before === remote ? "已是最新版本" : "提交不同",
    );
    if (dirty) console.log("工作区有未提交的改动，实际更新会停止。");
    return;
  }
  if (dirty) throw Error("存在未提交的改动，请先在上面的仓库中处理后再更新。");
  git(root, "fetch", "--no-tags", "origin", "refs/heads/main");
  const target = git(root, "rev-parse", "FETCH_HEAD");
  if (before === target) {
    console.log("已是最新版本", before.slice(0, 8));
    return;
  }
  if (git(root, "rev-list", "--count", target + ".." + before) !== "0")
    throw Error("本地有未推送的提交或分支已分叉，未修改工作区。");
  if (!existsSync(stateFile(root))) remember(root, manifests(root));
  git(root, "merge", "--ff-only", target);
  console.log("版本", before.slice(0, 8), "→", target.slice(0, 8));
  console.log(git(root, "log", "-10", "--oneline", before + ".." + target));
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
  const current = manifests(root);
  const previous = existsSync(stateFile(root))
    ? JSON.parse(readFileSync(stateFile(root), "utf8"))
    : current;
  const needNpm =
    current.npm !== previous.npm ||
    !executable(join(root, "node_modules/.bin/chrome-devtools")) ||
    !existsSync(join(root, "node_modules/playwright-core/package.json"));
  const needUv =
    current.uv !== previous.uv ||
    !executable(join(root, ".venv/bin/browser-use"));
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
  } else if (fromStdin && !updating) {
    verifyOrigin(root);
  }
  if (!existsSync(join(source, "SKILL.md")))
    throw Error("仓库不完整，缺少 SKILL.md");
  if (needNpm) run("npm", ["ci", "--no-audit", "--no-fund"]);
  if (needUv) run("npm", ["run", "setup"]);
  const checks = JSON.parse(
    read(process.execPath, [join(source, "scripts/ui.ts"), "doctor"]),
  );
  for (const name of ["chrome", "bu", "dt", "frames"]) {
    if (
      !checks.some(
        (check) =>
          check.name === name &&
          check.installed &&
          (name === "frames" || executable(check.path)),
      )
    )
      throw Error(
        name === "chrome"
          ? "请安装 Chrome 或设置 CHROME_PATH，再重试。"
          : "依赖检查失败 " + name,
      );
  }
  remember(root, manifests(root));
  for (const [target, destination] of pending) {
    if (target === command && !executable(destination)) {
      console.log(
        "当前安装脚本不可执行。旧版请使用远程安装命令加 --update 升级。",
      );
      continue;
    }
    mkdirSync(dirname(target), { recursive: true });
    symlinkSync(destination, target, target === command ? "file" : "dir");
    console.log("已创建", target);
  }
  if (executable(command)) {
    const first = process.env.PATH.split(delimiter)
      .map((dir) => join(dir, "ui-explorer"))
      .find(executable);
    const available = first && realpathSync(first) === realpathSync(command);
    if (!available)
      console.log(
        '要直接使用 ui-explorer，请将以下设置加入 shell 配置：export PATH="$HOME/.local/bin:$PATH"',
      );
    console.log(
      "下次更新",
      available ? "ui-explorer update" : "~/.local/bin/ui-explorer update",
    );
  }
  console.log(
    updating
      ? "更新完成。请新建 Agent 对话。"
      : "安装完成。新建 Agent 对话，输入「用 UI Explorer 检查我的测试页面」并附上地址。",
  );
}

try {
  main();
} catch (error) {
  console.error(
    updating ? "UI Explorer 更新失败" : "UI Explorer 安装失败",
    error.message,
  );
  process.exitCode = 1;
}
