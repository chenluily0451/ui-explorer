import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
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
  writeFileSync(join(checkout, "install.mjs"), installer);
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
  return { home, source, shared, gemini, env, run };
}

test("detect editors, share the Cursor/Codex link and install only once", (t) => {
  const { run, shared, gemini, source } = fixture(t);
  const first = run();
  assert.equal(first.status, 0, first.stderr);
  assert.match(first.stdout, /Cursor, Codex, Antigravity/);
  for (const path of [shared, gemini])
    assert.equal(realpathSync(path), realpathSync(source));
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
