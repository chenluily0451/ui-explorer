import { createHash } from "node:crypto";
import type { ElementHandle, Frame } from "playwright-core";

export type FormResult =
  | { matches: boolean }
  | { nameMatches: boolean; external: boolean; submitted: boolean };
export const formOps = [
  "fill",
  "clear",
  "choose",
  "expect",
  "open-form",
  "preflight",
  "submit-create",
  "verify-created",
] as const;
export const isFormOp = (op: string) => formOps.some((x) => x === op);
export type CreatePolicy = { url: string; nameDigest: string };
const digest = (value: string) =>
  createHash("sha256").update(value).digest("hex");
export function createPolicy(raw: string): CreatePolicy {
  const invalid = Error(
    "Expected an exact dashboard URL and a nonblank test name of at most 64 characters",
  );
  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    throw invalid;
  }
  if (
    !data ||
    Object.keys(data).sort().join(",") !== "name,url" ||
    typeof data.url !== "string" ||
    typeof data.name !== "string"
  )
    throw invalid;
  const u = URL.parse(data.url);
  if (
    !u ||
    !/^https?:$/.test(u.protocol) ||
    u.username ||
    u.password ||
    u.search ||
    u.href !== data.url ||
    (u.hash && !/^#\/[\w./-]*$/.test(u.hash)) ||
    !data.name ||
    data.name.trim() !== data.name ||
    data.name.length > 64 ||
    /[\p{Cc}\p{Cf}\u2028\u2029]/u.test(data.name)
  )
    throw invalid;
  return { url: u.href, nameDigest: digest(data.name) };
}

type Target = ElementHandle<HTMLElement>;
// Serialized into the frame. Only compare fields, never return their contents.
function compareField(
  el: HTMLElement,
  { op, value }: { op: string; value: string },
) {
  const input = el instanceof HTMLLabelElement ? el.control : el;
  if (!input || input.matches(":disabled,[aria-disabled=true]"))
    return "unsupported";
  if (input instanceof HTMLSelectElement && !input.multiple) {
    const options = [...input.options].filter(
      (o) => o.label === value && !o.matches(":disabled"),
    );
    if (options.length !== 1 || !value) return "unsupported";
    return options[0].selected ? "same" : "different";
  }
  const role = input.getAttribute("role");
  const native =
    input instanceof HTMLInputElement &&
    ["radio", "checkbox"].includes(input.type);
  if (
    native ||
    ["radio", "checkbox", "switch", "option"].includes(role || "")
  ) {
    const checked = native
      ? String(input.checked)
      : input.getAttribute(
          role === "option" ? "aria-selected" : "aria-checked",
        );
    if (
      !["on", "off"].includes(value) ||
      !["true", "false"].includes(checked ?? "") ||
      (op === "choose" &&
        value === "off" &&
        (role === "radio" ||
          role === "option" ||
          input.matches("input[type=radio]")))
    )
      return "unsupported";
    return checked === (value === "on" ? "true" : "false")
      ? "same"
      : "different";
  }
  if (
    ((input instanceof HTMLInputElement &&
      ["text", "search"].includes(input.type)) ||
      input instanceof HTMLTextAreaElement) &&
    op !== "choose" &&
    (op === "expect" || !input.readOnly)
  ) {
    return input.value === value ? "same" : "different";
  }
  return "unsupported";
}
export async function fieldAction(
  target: Target,
  op: string,
  value: string,
  click: () => Promise<void>,
) {
  const state = await target.evaluate(compareField, { op, value });
  if (state === "unsupported") throw Error("Unsupported form control or value");
  if (op === "expect") return { matches: state === "same" };
  if (op === "choose") {
    if (state !== "same") {
      if (await target.evaluate((e) => e instanceof HTMLSelectElement)) {
        await target.selectOption({ label: value }, { timeout: 2000 });
      } else await click();
    }
  } else {
    const editable = await target.evaluate(
      (e) =>
        e instanceof HTMLTextAreaElement ||
        (e instanceof HTMLInputElement && ["text", "search"].includes(e.type)),
    );
    if (!editable) throw Error("Unsupported form control or value");
    await target.fill(value, { timeout: 2000 });
  }
  // Controlled fields may truncate or reject the input.
  const after = await target.evaluate(compareField, { op: "expect", value });
  return { matches: after === "same" };
}

// This narrow exception never applies to rename, free reports or AI creation.
function readDashboard(button: HTMLElement) {
  const visible = (e: Element) =>
    e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) &&
    e.getBoundingClientRect().width > 0;
  const dialogs = [
    ...document.querySelectorAll(
      "[role=dialog],dialog[open],[role=alertdialog]",
    ),
  ].filter(visible);
  const dialog = dialogs[0];
  if (
    dialogs.length !== 1 ||
    !dialog.contains(button) ||
    !visible(button) ||
    button.matches(
      ":disabled,[aria-disabled=true],.ant-btn-loading,[aria-busy=true]",
    ) ||
    dialog.querySelectorAll(
      '[data-testid="workbench-dashboard-v2-create-confirm"]',
    ).length !== 1 ||
    !button.matches(
      'button[data-testid="workbench-dashboard-v2-create-confirm"]',
    ) ||
    button.innerText.replace(/\s/g, "") !== "确定"
  )
    return;
  const title = dialog.querySelector<HTMLElement>(
    ".ant-modal-title,[data-dialog-title],h2",
  );
  if (!title || !visible(title) || title.innerText.trim() !== "新建仪表盘")
    return;
  const fields = dialog.querySelectorAll<HTMLInputElement>(
    'input[data-testid="workbench-dashboard-v2-create-name-input"]',
  );
  const name = fields[0];
  if (
    fields.length !== 1 ||
    name.type !== "text" ||
    !visible(name) ||
    name.matches(":disabled,[aria-disabled=true]") ||
    name.readOnly ||
    name.getAttribute("aria-invalid") === "true" ||
    !name.validity.valid ||
    dialog.querySelector(
      "input[type=password],input[type=file],textarea,input[name=iframeSrc],#iframeSrc",
    ) ||
    [
      ...dialog.querySelectorAll(
        ".ant-form-item-explain-error,[aria-invalid=true]",
      ),
    ].some(visible)
  )
    return;
  const radios = [
    ...dialog.querySelectorAll<HTMLInputElement>("input[type=radio]"),
  ];
  if (radios.length !== 2 || !dialog.textContent?.includes("是否外链网页"))
    return;
  const valid = (text: string, checked: boolean) =>
    radios.some((r) => {
      const label = r.labels?.[0];
      return (
        !!label &&
        visible(label) &&
        label.innerText.trim() === text &&
        !r.matches(":disabled") &&
        r.checked === checked
      );
    });
  if (!valid("否", true) || !valid("是", false)) return;
  return { name: name.value };
}
export class DashboardGate {
  policy?: CreatePolicy;
  private ready?: Target;
  private used = false;
  constructor(policy?: CreatePolicy) {
    this.policy = policy;
  }
  async reset() {
    const previous = this.ready;
    this.ready = undefined;
    await previous?.dispose().catch(() => {});
  }
  async verify(frame: Frame) {
    if (!this.policy || !this.used || frame.url() !== this.policy.url)
      throw Error("Dashboard scope changed");
    // The selected sidebar row can be outside a scrollable list's viewport.
    // Check the expected synthetic name without returning unrelated row text.
    const rows = await frame
      .locator(
        ".ant-tree-node-selected,.ant-menu-item-selected,[role=treeitem][aria-selected=true],[aria-current=page]",
      )
      .elementHandles();
    try {
      for (const row of rows) {
        if (!(await row.isVisible())) continue;
        const parts = await row.evaluate((node) =>
          [node as Element, ...(node as Element).querySelectorAll("span,div")]
            .filter(
              (e) =>
                e.checkVisibility({
                  checkOpacity: true,
                  checkVisibilityCSS: true,
                }) && e.getBoundingClientRect().width > 0,
            )
            .map((e) => (e as HTMLElement).innerText?.trim())
            .filter(Boolean),
        );
        if (parts.some((t) => digest(t) === this.policy!.nameDigest)) {
          await row.scrollIntoViewIfNeeded({ timeout: 1800 });
          return { matches: true };
        }
      }
      return { matches: false };
    } finally {
      await Promise.all(rows.map((r) => r.dispose().catch(() => {})));
    }
  }
  async check(frame: Frame, target: Target, commit: boolean) {
    if (!this.policy || this.used)
      throw Error("Dashboard submission unavailable or already used");
    if (frame.url() !== this.policy.url) throw Error("Dashboard scope changed");
    const fields = await target.evaluate(readDashboard);
    if (!fields || digest(fields.name) !== this.policy.nameDigest)
      throw Error("Dashboard preflight mismatch");
    if (commit) {
      if (
        !this.ready ||
        !(await target.evaluate((e, previous) => e === previous, this.ready))
      )
        throw Error("Dashboard preflight required");
      // Consume before dispatch, including a click whose outcome is unknown.
      this.used = true;
      void this.reset();
    } else {
      await this.reset();
      this.ready = target;
    }
    return { nameMatches: true, external: false, submitted: commit };
  }
}
