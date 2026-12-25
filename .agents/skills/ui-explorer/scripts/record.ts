import { Worker, workerData, parentPort } from "node:worker_threads";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
  chmodSync,
} from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { once } from "node:events";
import { spawn, spawnSync } from "node:child_process";
import { dir, type Session } from "./browser.ts";
import type { Run, Issue } from "./report.ts";

function encoder() {
  const cache =
    process.env.PLAYWRIGHT_BROWSERS_PATH ||
    join(
      homedir(),
      process.platform === "darwin"
        ? "Library/Caches/ms-playwright"
        : ".cache/ms-playwright",
    );
  const paths = process.env.UI_EXPLORER_FFMPEG
    ? [process.env.UI_EXPLORER_FFMPEG]
    : [
        "ffmpeg",
        ...(existsSync(cache)
          ? readdirSync(cache)
              .filter((v) => /^ffmpeg-\d+$/.test(v))
              .sort()
              .reverse()
              .map((v) =>
                join(
                  cache,
                  v,
                  process.platform === "darwin" ? "ffmpeg-mac" : "ffmpeg-linux",
                ),
              )
          : []),
      ];
  for (const file of paths) {
    const r = spawnSync(file, ["-hide_banner", "-encoders"], {
      encoding: "utf8",
      timeout: 3000,
    });
    if (r.status === 0 && /\blibvpx\b/.test(r.stdout)) return file;
  }
  throw Error(
    "录像需要支持 libvpx 的 FFmpeg。请安装或设置 UI_EXPLORER_FFMPEG，或移除 --record。",
  );
}
export function checkRecording() {
  encoder();
}
const folder = (s: Session) => join(dir(s), ".frames");

// Keep receiving CDP frames while the main thread waits for synchronous CLI calls.
function capture({
  endpoint,
  tab,
  origin,
  path,
}: {
  endpoint: string;
  tab: string;
  origin: string;
  path: string;
}) {
  const port = parentPort!;
  const socket = new WebSocket(
    endpoint.replace("http:", "ws:") + "/devtools/page/" + tab,
  );
  let latest: Buffer | undefined;
  let seq = 0,
    last = 0,
    count = 0,
    bytes = 0,
    stopped = false;
  const send = (method: string, params = {}) =>
    socket.send(JSON.stringify({ id: ++seq, method, params }));
  const fail = () => {
    stopped = true;
    port.postMessage("error");
    socket.close();
  };
  socket.onerror = fail;
  socket.onopen = () => {
    send("Page.enable");
    send("Page.getFrameTree");
  };
  socket.onmessage = ({ data }) => {
    if (stopped) return;
    const { method, params, id, result, error } = JSON.parse(String(data));
    if (error) return fail();
    if (
      method === "Page.frameNavigated" &&
      !params.frame.parentId &&
      URL.parse(params.frame.url)?.origin !== origin
    )
      return fail();
    if (id === 2) {
      if (URL.parse(result.frameTree.frame.url)?.origin !== origin)
        return fail();
      send("Page.startScreencast", {
        format: "jpeg",
        quality: 82,
        maxWidth: 1440,
        maxHeight: 1080,
      });
    }
    if (method === "Page.screencastFrame") {
      send("Page.screencastFrameAck", { sessionId: params.sessionId });
      const now = Date.now();
      if (now - last < 90 || count >= 48 || bytes >= 3 * 1024 * 1024) {
        latest = Buffer.from(params.data, "base64");
        return;
      }
      latest = undefined;
      const frame = Buffer.from(params.data, "base64");
      writeFileSync(join(path, now + ".jpg"), frame, { mode: 0o600 });
      last = now;
      bytes += frame.length;
      if (!count++) port.postMessage("ready");
    }
  };
  port.on("message", () => {
    if (!stopped) {
      stopped = true;
      if (latest)
        writeFileSync(join(path, last + 125 + ".jpg"), latest, { mode: 0o600 });
      port.postMessage("done");
      socket.close();
    }
  });
}

if (parentPort && workerData?.uieCapture) capture(workerData);

export async function startClip(r: Run) {
  const path = join(folder(r), String(r.steps.length + 1));
  mkdirSync(path, { recursive: true, mode: 0o700 });
  const worker = new Worker(new URL("./record.ts", import.meta.url), {
    workerData: {
      uieCapture: true,
      endpoint: r.endpoint,
      tab: r.tab,
      origin: r.origin,
      path,
    },
  });
  let failure = false;
  worker.on("error", () => {
    failure = true;
  });
  function until(msg: string) {
    return new Promise<boolean>((resolve) => {
      const timer = setTimeout(() => resolve(false), 3000);
      worker.once("message", (m) => {
        clearTimeout(timer);
        if (m === "error") failure = true;
        resolve(m === msg);
      });
    });
  }
  const started = await until("ready");
  if (!started) await worker.terminate();
  return async (ok: boolean) => {
    let done = false;
    if (started && !failure && ok) {
      const response = until("done");
      worker.postMessage("stop");
      done = await response;
    }
    await worker.terminate();
    if (!done || failure) {
      rmSync(path, { recursive: true, force: true });
      return false;
    }
    return true;
  };
}

export async function renderClips(
  r: Run,
  keyframe: (issue: Issue, n: number) => Promise<Buffer | undefined>,
) {
  const base = folder(r);
  try {
    const bin = encoder();
    for (const [i, issue] of (r.issues || []).entries()) {
      if (
        !issue.steps.some(
          (n) => r.steps[n - 1].motion && existsSync(join(base, String(n))),
        )
      )
        continue;
      const file = `issue-${i + 1}.webm`;
      const out = join(dir(r), file);
      try {
        const timeline: NonNullable<Issue["keyframes"]> = [];
        async function* frames() {
          let tick = 0;
          // 8 fps, skip long waits between operations and hold the last frame for reading.
          for (const n of issue.steps) {
            const part = join(base, String(n));
            const still = await keyframe(issue, n);
            if (r.steps[n - 1].motion && existsSync(part)) {
              const files = readdirSync(part)
                .filter((f) => /^\d+\.jpg$/.test(f))
                .sort();
              for (const [k, f] of files.entries()) {
                const data = readFileSync(join(part, f));
                const ticks =
                  k === files.length - 1
                    ? still
                      ? 1
                      : 8
                    : Math.max(
                        1,
                        Math.min(
                          6,
                          Math.round(
                            (parseInt(files[k + 1]) - parseInt(f)) / 125,
                          ),
                        ),
                      );
                for (let j = 0; j < ticks; j++) {
                  yield data;
                  tick++;
                }
              }
            }
            if (still) {
              timeline.push({ step: n, start: tick / 8, end: (tick + 12) / 8 });
              for (let j = 0; j < 12; j++) {
                yield still;
                tick++;
              }
            }
          }
        }
        const narrow = issue.steps.every(
          (n) => parseInt(r.steps[n - 1].screen) < 640,
        );
        const box = narrow ? "480:960" : "1280:800";
        const proc = spawn(
          bin,
          [
            "-hide_banner",
            "-loglevel",
            "error",
            "-f",
            "image2pipe",
            "-r",
            "8",
            "-vcodec",
            "mjpeg",
            "-i",
            "pipe:0",
            "-vf",
            `scale=${box}:force_original_aspect_ratio=decrease,pad=${box}:(ow-iw)/2:(oh-ih)/2:color=0xf1f5fa`,
            "-an",
            "-c:v",
            "libvpx",
            "-pix_fmt",
            "yuv420p",
            "-deadline",
            "realtime",
            "-cpu-used",
            "6",
            "-b:v",
            "2200k",
            "-y",
            out,
          ],
          { stdio: ["pipe", "ignore", "pipe"], timeout: 45000 },
        );
        let log = "";
        proc.stderr.on("data", (data) => {
          log = (log + data).slice(-250);
        });
        const [[code]] = await Promise.all([
          once(proc, "close"),
          pipeline(Readable.from(frames()), proc.stdin),
        ]);
        if (code !== 0) throw Error(log || "ffmpeg failed");
        chmodSync(out, 0o600);
        issue.video = file;
        issue.keyframes = timeline;
      } catch (e) {
        rmSync(out, { force: true });
        r.notes.push(`问题 ${i + 1} 的录像编码失败，请查看截图。`);
        console.error(String(e));
      }
    }
  } catch (e) {
    r.notes.push("录像编码器不可用，请查看截图。");
    console.error(String(e));
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
}
