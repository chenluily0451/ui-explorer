import { createHash } from "node:crypto";
import { readFileSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import type { Run, Step, Issue } from "./report.ts";
import type { View } from "./page.ts";
import { chrome, dir, shot } from "./browser.ts";
import { request } from "./attach.ts";
import { nativeShot } from "./native.ts";
import { limitsFor } from "./limits.ts";
import { renderClips } from "./record.ts";
export { startClip, checkRecording } from "./record.ts";

export function shotCount(steps: Step[]) {
  return new Set(steps.flatMap((s) => (s.shot ? [s.shot] : []))).size;
}
export function shouldCapture(
  r: Run,
  force: boolean,
  changed: boolean,
  op?: string,
) {
  const count = shotCount(r.steps);
  const limit = limitsFor(r).maxScreenshots;
  // Reserve final screenshots for authorized creation and sidebar verification.
  if (r.createPolicy && !force && !changed && count >= limit - 3) return false;
  return (
    (force || changed || !r.steps.length || !!op) &&
    count < (r.deep && !force ? Math.min(20, limit) : limit)
  );
}

export async function captureEvidence(
  r: Run,
  view: View,
  force: boolean,
  changed: boolean,
  op?: string,
) {
  const n = r.steps.length + 1;
  if (!shouldCapture(r, force, changed, op)) {
    if (force || changed || op)
      return {
        screenshotWarning:
          shotCount(r.steps) >= limitsFor(r).maxScreenshots
            ? "已达截图额度"
            : "已预留截图额度，需要当前画面时可主动截图",
      };
    return {};
  }
  const file = "step-" + String(n).padStart(3, "0") + ".png";
  try {
    if (r.native) nativeShot(r, join(dir(r), file), view);
    else if (r.attached) await request(r, "shot", file);
    else shot(r, file);
    const bytes = readFileSync(join(dir(r), file));
    if (bytes.toString("hex", 0, 8) !== "89504e470d0a1a0a")
      throw Error("Invalid PNG");
    const size = [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];
    // Frames report child viewport coordinates, but the screenshot covers the top document.
    const canvas = (r.scopes?.length ? size : view.viewport).join("×");
    const digest = createHash("sha256").update(bytes).digest("hex");
    const prior = r.steps.findIndex(
      (s) => s.digest === digest && s.shot && s.canvas === canvas,
    );
    if (prior >= 0) {
      unlinkSync(join(dir(r), file));
      return { file: r.steps[prior].shot, canvas, digest, reused: prior + 1 };
    }
    return { file, canvas, digest, reused: undefined };
  } catch (err) {
    const screenshotWarning =
      "截图失败" + (r.native ? " · " + (err as Error).message : "");
    r.notes.push("第" + n + "步 " + screenshotWarning);
    return { screenshotWarning };
  }
}

export function regionsAt(issue: Issue, steps: Step[], n: number) {
  const step = steps[n - 1];
  const [w, h] = (step.canvas ?? step.screen).split("×").map(Number);
  return (issue.regions ?? [])
    .filter((b) => b.step === n)
    .map((b) => {
      if (!step.shot || !w || !h || b.x + b.width > w || b.y + b.height > h)
        throw Error("第" + n + "步缺少截图或标注超出截图范围");
      return { ...b, w, h, color: b.reference ? "#047857" : "#cf3047" };
    });
}

export function validateEvidence(issue: Issue, steps: Step[]) {
  for (const n of issue.steps) regionsAt(issue, steps, n);
  return issue;
}

// Video and HTML use the same original PNG and CSS coordinate system.
// Rasterize in an offline, empty page, never in the target application.
export async function finishEvidence(r: Run) {
  if (!r.recording) return;
  let browser: import("playwright-core").Browser | undefined;
  let page: import("playwright-core").Page | undefined;
  try {
    await renderClips(r, async (issue, n) => {
      const step = r.steps[n - 1];
      if (!step.shot || !/^step-\d+\.png$/.test(step.shot)) return;
      if (!page) {
        const { chromium } = await import("playwright-core");
        browser ??= await chromium.launch({
          executablePath: chrome,
          headless: true,
        });
        page = await browser.newPage({ offline: true });
      }
      const src = readFileSync(join(dir(r), step.shot)).toString("base64");
      const jpeg = await page.evaluate(
        async ({ src, boxes }) => {
          const img = new Image();
          img.src = "data:image/png;base64," + src;
          await img.decode();
          const c = document.createElement("canvas");
          c.width = img.naturalWidth;
          c.height = img.naturalHeight;
          const ctx = c.getContext("2d")!;
          ctx.drawImage(img, 0, 0);
          for (const b of boxes) {
            ctx.setTransform(c.width / b.w, 0, 0, c.height / b.h, 0, 0);
            ctx.lineWidth = 3;
            ctx.strokeStyle = b.color;
            ctx.beginPath();
            ctx.roundRect(b.x, b.y, b.width, b.height, 5);
            ctx.stroke();
          }
          return c.toDataURL("image/jpeg", 0.97).split(",")[1];
        },
        { src, boxes: regionsAt(issue, r.steps, n) },
      );
      return Buffer.from(jpeg, "base64");
    });
  } finally {
    await browser?.close();
  }
}
