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
    join(checkout, "node_modules/.bin/chrome-devtools"),
    join(checkout, ".venv/bin/browser-use"),
  ]) {
    mkdirSync(dirname(file), { recursive: true });
    symlinkSync(process.execPath, file);
  }
  mkdirSync(join(checkout, "node_modules/playwright-core"), {
    recursive: true,
  });
  writeFileSync(
    join(checkout, "node_modules/playwright-core/package.json"),
    "{}",
  );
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

test("detect editors, share the Cursor/Codex link and install only once", (t) => {
  const { run, shared, gemini, source, home, checkout } = fixture(t);
  const first = run();
  assert.equal(first.status, 0, first.stderr);
  assert.match(first.stdout, /Cursor, Codex, Antigravity/);
  for (const path of [shared, gemini])
    assert.equal(realpathSync(path), realpathSync(source));
  assert.equal(
    realpathSync(join(home, ".local/bin/ui-explorer")),
    realpathSync(join(checkout, "install.mjs")),
  );
  const again = run();
  assert.equal(again.status, 0, again.stderr);
  assert.doesNotMatch(again.stdout, /已创建/);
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
  assert.match(missing.stderr, /npm.*uv/);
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

test("doctor failure blocks linking, explicit selection only links requested directory", (t) => {
  const { run, shared, gemini, env } = fixture(t);
  env.CHROME_PATH = join(shared, "missing");
  const failed = run("antigravity");
  assert.notEqual(failed.status, 0);
  assert.match(failed.stderr, /CHROME_PATH/);
  assert.ok(!existsSync(gemini));
  env.CHROME_PATH = process.execPath;
  const success = run("antigravity");
  assert.equal(success.status, 0, success.stderr);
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
  symlinkSync(process.execPath, join(bin, "uv"));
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
  publish("requirements.txt", "new");
  assert.equal(cli("update").status, 0);
  assert.equal(readFileSync(log, "utf8"), "run setup\n");
  publish("package-lock.json", "{}");
  writeFileSync(join(home, "fail"), "");
  assert.notEqual(cli("update").status, 0);
  rmSync(join(home, "fail"));
  assert.equal(cli("update").status, 0);
  assert.equal(cli("update").status, 0);
  assert.deepEqual(readFileSync(log, "utf8").trim().split("\n"), [
    "run setup",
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
