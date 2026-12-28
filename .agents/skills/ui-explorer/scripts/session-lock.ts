import { randomUUID } from "node:crypto";
import {
  appendFileSync,
  linkSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";

const queues = new Map<string, Promise<void>>();

function code(e: unknown) {
  return (e as NodeJS.ErrnoException | null)?.code;
}

// Log only operation names and error codes. Arguments can contain form values.
export function logSession(
  folder: string,
  op: string,
  event: string,
  error?: unknown,
) {
  const detail =
    event === "recovered"
      ? error
      : (code(error) ?? (error instanceof Error ? error.name : undefined));
  try {
    appendFileSync(
      join(folder, "session-events.jsonl"),
      JSON.stringify({
        at: new Date().toISOString(),
        pid: process.pid,
        op: /^[a-z-]{1,32}$/.test(op) ? op : "unknown",
        event,
        detail,
      }) + "\n",
      { mode: 0o600 },
    );
  } catch {
    // Logging must never prevent recovery or release.
  }
}

function read(path: string) {
  try {
    return readFileSync(path, "utf8");
  } catch (e) {
    if (code(e) !== "ENOENT") throw e;
  }
}

// Accept the original PID-only format as well as the new, unique ownership token.
function deadOwner(raw: string) {
  const match = /^(\d{1,10})(?: ([0-9a-f-]{36}) ([a-z-]{1,32}))?$/.exec(
    raw.trim(),
  );
  if (!match) return;
  const pid = Number(match[1]);
  if (pid <= 0 || pid > 0x7fffffff) return;
  try {
    process.kill(pid, 0);
  } catch (e) {
    // EPERM, an unknown owner and a long-running action are not proof of death.
    if (code(e) === "ESRCH") return { pid, op: match[3] ?? "unknown" };
  }
}

// Only competing crash recoveries need a secondary mutex. A local SQLite
// transaction is released by the OS even if the recovering process is killed.
// Recheck ownership under it, then replace the dead lock with no unlocked gap.
async function reclaim(path: string, staged: string, previous: string) {
  const { DatabaseSync } = await import("node:sqlite");
  const db = new DatabaseSync(path + ".recovery");
  try {
    db.exec("BEGIN EXCLUSIVE");
    if (read(path) !== previous || !deadOwner(previous)) return false;
    renameSync(staged, path);
    return true;
  } catch (e) {
    if ((e as { errcode?: number }).errcode !== 5) throw e; // SQLITE_BUSY
    return false;
  } finally {
    db.close();
  }
}

async function acquire(path: string, token: string, signal?: AbortSignal) {
  const staged = path + "." + randomUUID();
  const end = performance.now() + 5000;
  try {
    // Publish the complete owner record at once, including for legacy readers.
    writeFileSync(staged, token, { flag: "wx", mode: 0o600 });
    for (;;) {
      signal?.throwIfAborted();
      try {
        linkSync(staged, path);
        return;
      } catch (e) {
        if (code(e) !== "EEXIST") throw e;
      }
      const previous = read(path);
      const owner = previous && deadOwner(previous);
      if (owner && (await reclaim(path, staged, previous))) return owner;
      if (performance.now() >= end)
        throw Object.assign(
          Error(
            "会话正在使用或无法确认锁的归属。请稍后用 ui_status 核对，不要重复操作或删除锁。",
          ),
          { code: "SESSION_BUSY" },
        );
      await wait(50, undefined, { signal });
    }
  } finally {
    try {
      unlinkSync(staged);
    } catch (e) {
      if (code(e) !== "ENOENT")
        logSession(dirname(path), "lock", "staging-cleanup-failed", e);
    }
  }
}

// FIFO per run within the server. CLI and other MCP processes share the file lock.
export async function withSessionLock<T>(
  folder: string,
  op: string,
  task: (recovered: boolean) => Promise<T>,
  signal?: AbortSignal,
): Promise<T> {
  const previous = queues.get(folder);
  let done!: () => void;
  const tail = new Promise<void>((resolve) => {
    done = resolve;
  });
  queues.set(folder, tail);
  const path = join(folder, "session.json.lock");
  const token =
    process.pid +
    " " +
    randomUUID() +
    " " +
    (/^[a-z-]{1,32}$/.test(op) ? op : "unknown");
  try {
    await previous;
    const owner = await acquire(path, token, signal);
    try {
      if (owner)
        logSession(folder, op, "recovered", owner.pid + " " + owner.op);
      if (!owner) signal?.throwIfAborted();
      return await task(!!owner);
    } finally {
      if (read(path) === token) unlinkSync(path);
      else logSession(folder, op, "ownership-changed");
    }
  } catch (e) {
    logSession(folder, op, "failed", e);
    throw e;
  } finally {
    done();
    if (queues.get(folder) === tail) queues.delete(folder);
  }
}
