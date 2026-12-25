import { execFile } from "node:child_process";
import { promisify } from "node:util";

const exec = promisify(execFile);
const repository = "https://github.com/chenluily0451/ui-explorer.git";

// Only compare the installed checkout. Never fetch objects, prompt for
// credentials or send the target page, local commit or run data to GitHub.
export async function checkForUpdate(root: string, env = process.env) {
  if (env.UI_EXPLORER_NO_UPDATE_CHECK === "1" || env.UI_E2E) return;
  const git = async (...args: string[]) => {
    const { stdout } = await exec("git", args, {
      cwd: root,
      env: { ...env, GIT_TERMINAL_PROMPT: "0", GIT_OPTIONAL_LOCKS: "0" },
      encoding: "utf8",
      timeout: 3000,
      maxBuffer: 8192,
    });
    return stdout.trim();
  };
  try {
    if ((await git("branch", "--show-current")) !== "main") return;
    const origin = await git("config", "--local", "--get", "remote.origin.url");
    if (
      ![
        repository,
        repository.slice(0, -4),
        "git@github.com:chenluily0451/ui-explorer.git",
      ].includes(origin)
    )
      return;
    const current = await git("rev-parse", "HEAD");
    // Local-only commits and diverged development copies are not upgrades.
    await git(
      "merge-base",
      "--is-ancestor",
      current,
      "refs/remotes/origin/main",
    );
    const ref = await git(
      "-c",
      "credential.helper=",
      "ls-remote",
      "--exit-code",
      repository,
      "refs/heads/main",
    );
    const latest = /^([a-f0-9]{40})\s+refs\/heads\/main$/.exec(ref)?.[1];
    if (!latest || latest === current) return;
    // If the remote tip is already known locally, rule out a rewind.
    if (await git("rev-parse", "--disambiguate=" + latest))
      await git("merge-base", "--is-ancestor", current, latest);
    return `UI Explorer 有新版本（${current.slice(0, 8)} → ${latest.slice(0, 8)}），本次验收结束后可运行 ui-explorer update。`;
  } catch {
    // Checking for an update must never fail an inspection.
    return;
  }
}
