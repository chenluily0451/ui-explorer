import { checkForUpdate } from "../.agents/skills/ui-explorer/scripts/update.ts";
import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

const repo = dirname(import.meta.dirname);
const installer = readFileSync(join(repo, "install.mjs"), "utf8");

function fixture(t: TestContext) {
  const home = mkdtempSync(join(tmpdir(), "ui explorer "));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const checkout = join(home, "local checkout");
  const skill = ".agents/skills/ui-explorer";
  const source = join(checkout, skill);
  const shared = join(home, skill);
  const gemini = join(home, ".gemini/config/skills/ui-explorer");
  cpSync(join(repo, skill), source, { recursive: true });
  writeFileSync(join(checkout, "install.mjs"), installer, { mode: 0o755 });
  writeFileSync(join(checkout, "package.json"), '{"type":"module"}');
  const bin = join(home, "bin");
  // No real editors, package managers or network access required.
  for (const file of [
    join(bin, "cursor"),
    join(bin, "codex"),
    join(bin, "agy"),
  ]) {
    mkdirSync(dirname(file), { recursive: true });
    symlinkSync(process.execPath, file);
  }
  for (const pkg of ["playwright-core", "@modelcontextprotocol/sdk", "zod"]) {
    const path = join(checkout, "node_modules", pkg);
    mkdirSync(path, { recursive: true });
    writeFileSync(join(path, "package.json"), "{}");
  }
  const env = { HOME: home, PATH: bin, CHROME_PATH: process.execPath };
  function run(...args: string[]) {
    const stdin = args[0] === "-";
    return spawnSync(
      process.execPath,
      stdin
        ? ["--input-type=module", ...args]
        : [join(checkout, "install.mjs"), ...args],
      {
        cwd: home,
        env,
        encoding: "utf8",
        input: stdin ? installer : undefined,
      },
    );
  }
  return { home, source, shared, gemini, env, run, checkout, bin };
}

function assertAntigravityGuide(output: string) {
  assert.match(output, /Antigravity 全局授权.*可选.*不会修改权限/);
  assert.match(output, /Settings → Permissions.*MCP tools → Add → Allow/);
  assert.match(output, /ui-explorer\/ui_doctor/);
  assert.match(output, /ui-explorer\/\*.*提交.*新增/);
  assert.match(output, /跨项目/);
}

function assertCursorGuide(output: string) {
  assert.match(output, /Cursor 全局授权.*可选.*不会修改权限/);
  assert.match(output, /Cursor Settings.*MCP Allowlist/);
  assert.match(output, /ui-explorer:ui_doctor/);
  assert.match(output, /ui-explorer:\*.*提交.*新增/);
}

test("MCP config is opt-in, keeps other servers and refuses conflicts", (t) => {
  const { run, home, source } = fixture(t);
  const file = join(home, ".gemini/config/mcp_config.json");
  const expected = JSON.parse(run("mcp-config").stdout).mcpServers[
    "ui-explorer"
  ];
  assert.deepEqual(expected, {
    command: process.execPath,
    args: [realpathSync(join(source, "scripts/mcp.ts"))],
  });
  assert.ok(!existsSync(file));
  mkdirSync(dirname(file), { recursive: true });
  const other = { command: "existing" };
  const install = () => run("mcp-config", "--antigravity");
  writeFileSync(file, JSON.stringify({ mcpServers: { other }, extra: 1 }));
  const permissions = join(dirname(file), "config.json");
  const original =
    '{"userSettings":{"globalPermissionGrants":{"ask":["mcp(ui-explorer/ui_click)"]}}}';
  writeFileSync(permissions, original);
  for (const action of ["已添加", "已配置"]) {
    const result = install();
    assert.equal(result.status, 0, result.stderr);
    assert.ok(result.stdout.includes(action));
    assertAntigravityGuide(result.stdout);
    assert.doesNotMatch(result.stdout, /Cursor 全局授权/);
    assert.equal(readFileSync(permissions, "utf8"), original);
  }
  assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), {
    mcpServers: { other, "ui-explorer": expected },
    extra: 1,
  });
  for (const invalid of [
    '{"mcpServers":{"ui-explorer":{"command":"different"}}}',
    "{",
    "[]",
  ]) {
    writeFileSync(file, invalid);
    const rejected = install();
    assert.notEqual(rejected.status, 0);
    assert.doesNotMatch(rejected.stdout, /全局授权/);
    assert.equal(readFileSync(file, "utf8"), invalid);
  }
});

test("detect editors, share the Cursor/Codex link and install only once", (t) => {
  const { run, shared, gemini, source, home, checkout } = fixture(t);
  const first = run();
  assert.equal(first.status, 0, first.stderr);
  assert.match(first.stdout, /Cursor, Codex, Antigravity/);
  assertAntigravityGuide(first.stdout);
  assertCursorGuide(first.stdout);
  assert.match(
    first.stdout,
    /~\/.local\/bin\/ui-explorer mcp-config --antigravity/,
  );
  for (const path of [shared, gemini])
    assert.equal(realpathSync(path), realpathSync(source));
  assert.equal(
    realpathSync(join(home, ".local/bin/ui-explorer")),
    realpathSync(join(checkout, "install.mjs")),
  );
  const again = run();
  assert.equal(again.status, 0, again.stderr);
  assert.doesNotMatch(again.stdout, /已创建/);
  assertAntigravityGuide(again.stdout);
  assertCursorGuide(again.stdout);
  for (const name of ["config.json", "mcp_config.json"])
    assert.ok(!existsSync(join(home, ".gemini/config", name)));
});

test("no permission guide for previews or Codex alone", (t) => {
  const { run, gemini } = fixture(t);
  for (const args of [
    ["--dry-run", "antigravity"],
    ["--dry-run", "cursor"],
    ["codex"],
  ]) {
    const result = run(...args);
    assert.equal(result.status, 0, result.stderr);
    assert.doesNotMatch(
      result.stdout,
      /全局授权|ui-explorer[/:]\*|mcp-config --antigravity/,
    );
    assert.ok(!existsSync(gemini));
  }
});

test("Cursor guide is scoped to Cursor and preserves the user's MCP settings", (t) => {
  const { run, home } = fixture(t);
  const dir = join(home, ".cursor");
  mkdirSync(dir);
  const settings = {
    "permissions.json": '{"mcpAllowlist":["other:read"]}',
    "mcp.json": '{"mcpServers":{"other":{"command":"existing"}}}',
  };
  for (const [file, text] of Object.entries(settings))
    writeFileSync(join(dir, file), text);
  for (const args of [["cursor"], ["cursor", "codex"]]) {
    const result = run(...args);
    assert.equal(result.status, 0, result.stderr);
    assertCursorGuide(result.stdout);
    assert.doesNotMatch(result.stdout, /Antigravity 全局授权|ui-explorer\/\*/);
    for (const [file, text] of Object.entries(settings))
      assert.equal(readFileSync(join(dir, file), "utf8"), text);
  }
});

test("stdin preview and missing prerequisites leave the home untouched", (t) => {
  const { run, shared, gemini, home } = fixture(t);
  const preview = run("-", "--dry-run", "cursor");
  assert.equal(preview.status, 0, preview.stderr);
  assert.match(preview.stdout, /Cursor/);
  assert.doesNotMatch(preview.stdout, /Antigravity|Codex/);
  assert.match(preview.stdout, /\.local\/share\/ui-explorer/);
  const missing = run("-");
  assert.notEqual(missing.status, 0);
  assert.match(missing.stderr, /npm/);
  for (const path of [shared, gemini, join(home, ".local")])
    assert.ok(!existsSync(path));
});

test("conflict in the second target prevents partial installation", (t) => {
  const { run, shared, gemini } = fixture(t);
  mkdirSync(gemini, { recursive: true });
  writeFileSync(join(gemini, "SKILL.md"), "mine");
  const result = run("codex", "antigravity");
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /未覆盖/);
  assert.equal(readFileSync(join(gemini, "SKILL.md"), "utf8"), "mine");
  assert.ok(!existsSync(shared));
});

test("a pre-migration installer can still check its CDP executable after updating", (t) => {
  const { source, env } = fixture(t);
  const checks = JSON.parse(
    execFileSync(process.execPath, [join(source, "scripts/ui.ts"), "doctor"], {
      env,
      encoding: "utf8",
    }),
  );
  assert.deepEqual(
    checks.find((entry: { name: string }) => entry.name === "dt"),
    { name: "dt", backend: "cdp", path: env.CHROME_PATH, installed: true },
  );
});

test("doctor failure blocks linking, explicit selection only links requested directory", (t) => {
  const { run, shared, gemini, env } = fixture(t);
  env.CHROME_PATH = join(shared, "missing");
  const failed = run("antigravity");
  assert.notEqual(failed.status, 0);
  assert.match(failed.stderr, /CHROME_PATH/);
  assert.doesNotMatch(failed.stdout, /全局授权/);
  assert.ok(!existsSync(gemini));
  env.CHROME_PATH = process.execPath;
  const success = run("antigravity");
  assert.equal(success.status, 0, success.stderr);
  assertAntigravityGuide(success.stdout);
  assert.doesNotMatch(success.stdout, /Cursor 全局授权/);
  assert.ok(existsSync(join(gemini, "SKILL.md")));
  assert.ok(!existsSync(shared));
});

// Use a local Git remote, including a depth-one clone and a path with spaces.
// The checkout looks like an older install with just an editor symlink.
function legacy(t: TestContext) {
  const f = fixture(t);
  const { home, bin, checkout, source, shared, env } = f;
  const remote = join(home, "mock upstream");
  const command = join(home, ".local/bin/ui-explorer");
  const log = join(home, "npm.log");
  const origin = "https://github.com/chenluily0451/ui-explorer.git";
  env.PATH = [
    bin,
    join(home, ".local/bin"),
    dirname(process.execPath),
    process.env.PATH,
  ].join(":");
  Object.assign(env, { GIT_CONFIG_NOSYSTEM: "1", GIT_ALLOW_PROTOCOL: "file" });
  const git = (cwd: string, ...args: string[]) =>
    execFileSync(
      "git",
      ["-c", "user.name=Example", "-c", "user.email=test@example.org", ...args],
      { cwd, env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
    ).trim();
  const publish = (name: string, body: string) => {
    writeFileSync(join(remote, name), body);
    git(remote, "add", name);
    git(remote, "commit", "-qm", "change " + name);
    return git(remote, "rev-parse", "HEAD");
  };
  mkdirSync(remote);
  git(remote, "init", "-q", "-b", "main");
  writeFileSync(
    join(remote, ".gitignore"),
    ".ui-explorer/\nnode_modules/\n.venv/\n",
  );
  writeFileSync(join(remote, "install.mjs"), "// old installer\n");
  cpSync(source, join(remote, ".agents/skills/ui-explorer"), {
    recursive: true,
  });
  git(remote, "add", ".");
  const before = publish("package.json", '{"type":"module"}');
  // Reuse the existing fake executables without checking them into Git.
  git(checkout, "init", "-q", "-b", "main");
  git(checkout, "remote", "add", "origin", origin);
  git(checkout, "config", "url.file://" + remote + ".insteadOf", origin);
  git(checkout, "fetch", "--depth=1", "origin", "main");
  git(checkout, "checkout", "-qf", "-B", "main", "FETCH_HEAD");
  mkdirSync(dirname(shared), { recursive: true });
  symlinkSync(source, shared);
  writeFileSync(join(remote, "install.mjs"), installer);
  chmodSync(join(remote, "install.mjs"), 0o755);
  git(remote, "add", "--chmod=+x", "install.mjs");
  git(remote, "commit", "-qm", "new installer");
  const after = git(remote, "rev-parse", "HEAD");
  writeFileSync(
    join(bin, "npm"),
    '#!/bin/sh\necho "$*" >> "$HOME/npm.log"\n[ ! -f "$HOME/fail" ]\n',
    { mode: 0o755 },
  );
  const cli = (...args: string[]) =>
    spawnSync("ui-explorer", args, { cwd: home, env, encoding: "utf8" });
  return {
    ...f,
    command,
    log,
    cli,
    publish,
    after,
    before,
    git: (...args: string[]) => git(checkout, ...args),
  };
}

test("bootstrap via stdin, then update from anywhere, reusing one checkout", (t) => {
  const {
    run,
    git,
    cli,
    command,
    log,
    gemini,
    after,
    before,
    publish,
    checkout,
  } = legacy(t);
  const preview = run("-", "--update", "--dry-run");
  assert.equal(preview.status, 0, preview.stderr);
  assert.equal(git("rev-parse", "HEAD"), before);
  assert.ok(!existsSync(command));
  const upgrade = run("-", "--update");
  assert.equal(upgrade.status, 0, upgrade.stderr);
  assert.match(upgrade.stdout, /new installer/);
  assert.equal(git("rev-parse", "HEAD"), after);
  assert.equal(
    realpathSync(command),
    realpathSync(join(checkout, "install.mjs")),
  );
  assert.ok(!existsSync(gemini));
  assert.ok(cli("--version").stdout.includes(after.slice(0, 7)));
  assert.match(cli("update").stdout, /已是最新版本/);
  const next = publish("README.md", "docs only");
  assert.match(cli("update", "--dry-run").stdout, /提交不同/);
  assert.equal(git("rev-parse", "HEAD"), after);
  const result = cli("update");
  assert.equal(result.status, 0, result.stderr);
  assert.equal(git("rev-parse", "HEAD"), next);
  assert.ok(!existsSync(log));
});

test("update refuses local changes, other branches, unexpected origin and divergence", (t) => {
  const { run, git, cli, checkout } = legacy(t);
  const upgrade = run("-", "--update");
  assert.equal(upgrade.status, 0, upgrade.stderr);
  const local = join(checkout, "mine");
  writeFileSync(local, "keep");
  assert.match(cli("update").stderr, /未提交/);
  assert.equal(readFileSync(local, "utf8"), "keep");
  git("add", "mine");
  assert.match(cli("update").stderr, /未提交/);
  git("commit", "-qm", "local only");
  assert.match(cli("update").stderr, /未推送/);
  git("switch", "-qc", "feature");
  assert.match(cli("update").stderr, /main/);
  git("remote", "set-url", "origin", "https://example.org/other");
  assert.match(cli("update").stderr, /不是预期/);
  assert.equal(readFileSync(local, "utf8"), "keep");
});

test("only changed dependencies are installed and failed setup is retryable", (t) => {
  const { run, cli, publish, home, log } = legacy(t);
  const upgrade = run("-", "--update");
  assert.equal(upgrade.status, 0, upgrade.stderr);
  publish("README.md", "docs only");
  assert.equal(cli("update").status, 0);
  assert.equal(existsSync(log), false);
  publish("package-lock.json", "{}");
  writeFileSync(join(home, "fail"), "");
  assert.notEqual(cli("update").status, 0);
  rmSync(join(home, "fail"));
  assert.equal(cli("update").status, 0);
  assert.equal(cli("update").status, 0);
  assert.deepEqual(readFileSync(log, "utf8").trim().split("\n"), [
    "ci --no-audit --no-fund",
    "ci --no-audit --no-fund",
  ]);
});

test("an existing executable is never overwritten or partially linked", (t) => {
  const { run, home, shared, gemini } = fixture(t);
  const command = join(home, ".local/bin/ui-explorer");
  mkdirSync(dirname(command), { recursive: true });
  writeFileSync(command, "other tool", { mode: 0o755 });
  const result = run();
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /未覆盖/);
  assert.equal(readFileSync(command, "utf8"), "other tool");
  assert.ok(!existsSync(shared) && !existsSync(gemini));
});

test("read-only update notice for an older install, never for a local edit branch or offline run", async (t) => {
  const { checkout, env, git, before, after, run, home } = legacy(t);
  const refs = git("show-ref");
  const notice = await checkForUpdate(checkout, env);
  assert.ok(notice);
  assert.ok(notice.includes(before.slice(0, 8)));
  assert.ok(notice.includes(after.slice(0, 8)));
  assert.match(notice, /ui-explorer update/);
  assert.equal(git("show-ref"), refs);
  assert.equal(git("status", "--porcelain"), "");
  assert.equal(
    await checkForUpdate(checkout, {
      ...env,
      UI_EXPLORER_NO_UPDATE_CHECK: "1",
    }),
    undefined,
  );
  assert.equal(
    await checkForUpdate(checkout, {
      ...env,
      GIT_ALLOW_PROTOCOL: "https-disabled",
    }),
    undefined,
  );
  assert.equal(await checkForUpdate(home, env), undefined);
  git("switch", "-qc", "feature");
  assert.equal(await checkForUpdate(checkout, env), undefined);
  git("switch", "-q", "main");
  const result = run("-", "--update");
  assert.equal(result.status, 0, result.stderr);
  assert.equal(await checkForUpdate(checkout, env), undefined);
  git("commit", "--allow-empty", "-qm", "private commit");
  assert.equal(await checkForUpdate(checkout, env), undefined);
});
