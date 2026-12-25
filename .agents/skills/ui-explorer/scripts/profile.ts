import { homedir } from "node:os";
import { join } from "node:path";
import {
  lstatSync,
  mkdirSync,
  readFileSync,
  readlinkSync,
  writeFileSync,
  unlinkSync,
  chmodSync,
} from "node:fs";
import { setTimeout as wait } from "node:timers/promises";
import type { ChildProcess } from "node:child_process";

// Shared by editors for the same OS user, independent of runs and Git checkouts.
const profileName = process.env.UI_EXPLORER_PROFILE || "chrome";
if (!/^[a-zA-Z0-9_-]{1,64}$/.test(profileName))
  throw Error("Expected a local UI Explorer profile name");
export const persistentProfile = join(homedir(), ".ui-explorer", profileName);
function inUse(profile: string) {
  const path = join(profile, "SingletonLock");
  if (!lstatSync(path, { throwIfNoEntry: false })) return false;
  try {
    const pid = Number(readlinkSync(path).match(/-(\d+)$/)?.[1]);
    if (!pid) return true;
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (
      (e as NodeJS.ErrnoException).code !== "ESRCH" &&
      (e as NodeJS.ErrnoException).code !== "ENOENT"
    );
  }
}
const busy =
  "UI Explorer 专用 Chrome 正在使用中。先 finish 上一次运行，或用 --temporary 单独测试。";
export function prepareProfile(profile: string) {
  mkdirSync(profile, { recursive: true, mode: 0o700 });
  const stat = lstatSync(profile);
  if (!stat.isDirectory() || (process.getuid && stat.uid !== process.getuid()))
    throw Error("Unsafe Chrome profile directory");
  chmodSync(profile, 0o700);
  // Protect the gap between spawn and Chrome acquiring its own singleton lock.
  const lock = join(profile, ".ui-explorer-launch");
  try {
    writeFileSync(lock, String(process.pid), { flag: "wx", mode: 0o600 });
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "EEXIST") throw Error(busy);
    throw e;
  }
  const release = () => unlinkSync(lock);
  if (inUse(profile)) {
    release();
    throw Error(busy);
  }
  return release;
}
function readPort(dir: string) {
  try {
    return readFileSync(join(dir, "DevToolsActivePort"), "utf8").trim();
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return "";
    throw e;
  }
}
export async function startChrome(
  profile: string,
  spawnBrowser: () => ChildProcess,
) {
  const release = prepareProfile(profile);
  try {
    const previous = readPort(profile);
    const ch = spawnBrowser();
    let failed = false;
    ch.on("error", () => {
      failed = true;
    });
    ch.unref();
    try {
      for (let n = 0; n < 150; n++) {
        await wait(100);
        if (failed || ch.exitCode !== null || ch.signalCode)
          throw Error("专用 Chrome 未能启动，请检查是否已有运行。");
        const current = readPort(profile);
        if (!current || current === previous) continue;
        const match = /^(\d+)\r?\n(\/devtools\/browser\/[0-9a-f-]+)$/i.exec(
          current,
        );
        if (match)
          return {
            endpoint: "http://127.0.0.1:" + match[1],
            ws: "ws://127.0.0.1:" + match[1] + match[2],
          };
      }
      throw Error("Chrome startup timeout");
    } catch (e) {
      if (ch.pid && ch.exitCode === null) ch.kill();
      throw e;
    }
  } finally {
    release();
  }
}
export async function waitForProfileRelease() {
  for (let i = 0; i < 80; i++) {
    if (!inUse(persistentProfile)) return;
    await wait(100);
  }
  throw Error("Chrome profile still in use");
}
