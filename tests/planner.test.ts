import { test } from "node:test";
import assert from "node:assert/strict";
import {
  guard,
  mark,
  type Exploration,
} from "../.agents/skills/ui-explorer/scripts/explore.ts";
import {
  advance,
  fingerprint,
} from "../.agents/skills/ui-explorer/scripts/graph.ts";
import {
  completion,
  planNext,
} from "../.agents/skills/ui-explorer/scripts/planner.ts";
import {
  compare,
  type Item,
} from "../.agents/skills/ui-explorer/scripts/transition.ts";
import type { View } from "../.agents/skills/ui-explorer/scripts/page.ts";

const button = (key: string, role = "button", extra: Partial<Item> = {}) =>
  ({
    key,
    label: key,
    role,
    id: key + "-ref",
    group: "图表",
    state: "",
    ...extra,
  }) as Item;
const view = (...items: Item[]) =>
  ({
    items,
    path: "/",
    viewport: [800, 600],
    scroll: [0, 0],
    dialogs: 0,
    contentHash: "a",
  }) as View;
function fixture() {
  const plan: Exploration = { branches: [] };
  let last: View | undefined,
    step = 0;
  function see(v: View, op = "scan", target?: Item, blocked = false) {
    const result =
      last && op !== "scan" ? compare(last, v, op, target, blocked) : undefined;
    advance(plan, last, v, ++step, op, target, result);
    last = v;
    return planNext(plan, v);
  }
  return { plan, see };
}
const menu = button("更多"),
  cfg = button("设置"),
  child = button("图例"),
  other = button("其他");
const root = view(menu, other),
  popup = view(menu, cfg, other),
  panel = view(menu, cfg, child, other);
test("recover a hidden grandchild after escape with current references, even via checked parents", () => {
  const { plan, see } = fixture();
  see(root);
  see(popup, "click", menu);
  see(panel, "click", cfg);
  mark(plan, "更多", "checked", "已展开", 3);
  const fresh = view({ ...menu, id: "fresh" }, other);
  const p = see(fresh, "escape");
  assert.match(p.next[0], /^click fresh /);
  assert.deepEqual(p.recovery?.path, ["更多", "设置", "图例"]);
  assert.match(see(popup, "click", menu).next[0], /^click 设置-ref /);
  assert.match(see(panel, "click", cfg).next[0], /^click 图例-ref /);
  assert.equal(plan.graph?.nodes.length, 3);
  assert.equal(plan.graph?.edges.length, 5);
});
test("no recovery via blocked, skipped, native-ineligible or intercepted openers", () => {
  for (const mode of ["blocked", "skipped", "native", "intercepted"]) {
    const { plan, see } = fixture();
    see(root);
    see(popup, "click", menu, mode === "intercepted");
    if (mode === "skipped") mark(plan, "更多", "skip", "越界", 2);
    const home = view({ ...menu, blocked: mode === "blocked" }, other);
    see(home, "escape");
    assert.ok(
      !planNext(plan, home, mode === "native").next.some((s) =>
        s.includes("更多-ref"),
      ),
    );
  }
});
test("hover doesn't authorize card clicks or verify a button without tooltip evidence", () => {
  const region = button("图表", "region");
  const { plan, see } = fixture();
  const v = view(region, menu);
  see(v);
  assert.ok(!see(v, "hover", region).next.some((x) => x.includes("图表-ref")));
  assert.throws(() => guard(region, "click", ""));
  see(v, "hover", menu);
  assert.throws(() => mark(plan, "更多", "checked", "没有打开", 3));
  see({ ...v, tips: ["工具提示"] }, "hover", menu);
  mark(plan, "更多", "checked", "工具提示", 4);
});
test("deduplicate structural states despite changing text, coordinates and refs", () => {
  assert.equal(
    fingerprint(root),
    fingerprint({
      ...view({ ...menu, id: "new", x: 12 }, other),
      contentHash: "b",
    }),
  );
  assert.notEqual(
    fingerprint(root),
    fingerprint({ ...root, scroll: [0, 100] }),
  );
  assert.notEqual(
    fingerprint(root),
    fingerprint(root, [{ index: 0, origin: "https://test.invalid" }]),
  );
});

test("observed scroll and expanded entry can restore a hidden sibling", () => {
  const box = button("抽屉", "scrollbox", { position: [0, 300] });
  const { see } = fixture();
  see(view(box, child));
  assert.equal(
    see(view({ ...box, position: [280, 300] }), "pan", box).recovery?.action,
    "pan 抽屉-ref -280",
  );
  const tab = button("展开", "button", { state: "false///" });
  const f = fixture();
  f.see(view(tab, other));
  const p = f.see(view({ ...tab, state: "true///" }), "click", tab);
  assert.equal(p.recovery?.action, "click 展开-ref");
});
test("loops suspend cycling routes without suppressing normal returns after progress", () => {
  const { see, plan } = fixture();
  see(root);
  see(popup, "click", menu);
  assert.ok(!see(root, "escape").loop);
  see(popup, "click", menu);
  see(root, "escape");
  see(popup, "click", menu);
  const p = see(root, "escape");
  assert.ok(p.loop);
  assert.ok(!p.next.some((x) => x.includes("更多-ref")));
  assert.equal(see(panel, "click", menu).loop, undefined);
  assert.ok(plan.graph);
});
test("pan stall, tab mismatch and intercepted actions remain separate signals", () => {
  const { see, plan } = fixture();
  const box = button("滚动区", "scrollbox", { position: [0, 300] });
  const v = view(box);
  see(v);
  see(v, "pan", box);
  const p = see(v, "pan", box);
  assert.ok(p.loop);
  assert.deepEqual(p.next, []);
  const tab = button("高级", "tab", { state: "/false//" });
  assert.equal(
    compare(view(tab), view(tab, child), "click", tab).status,
    "UNEXPECTED",
  );
  assert.equal(compare(root, root, "click", menu).status, "NO_CHANGE");
  assert.equal(
    compare(root, root, "click", menu, false, true).status,
    "TIMEOUT",
  );
  assert.equal(compare(root, root, "click", menu, true).status, "BLOCKED");
  see(v, "pan", box, true);
  assert.throws(() => mark(plan, box.key!, "checked", "通过", 4));
});

import { settle } from "../.agents/skills/ui-explorer/scripts/stability.ts";
import { collect } from "../.agents/skills/ui-explorer/scripts/signals.ts";
test("bounded polling waits through loading, animation and pending requests, ignoring text churn", async () => {
  let ms = 0;
  const clock = {
    now: () => ms,
    sleep: async (n: number) => {
      ms += n;
    },
  };
  const read = async () => ({
    view: {
      ...root,
      loading: ms < 900,
      animating: ms < 1200,
      contentHash: String(ms),
    },
    observation: { ...collect([], []), pending: ms < 1600 },
  });
  const { stability } = await settle(read, root, "click", clock);
  assert.ok(stability.elapsed >= 1800 && stability.elapsed < 2500);
  assert.equal(stability.timeout, false);
  ms = 0;
  const timed = await settle(
    async () => ({
      view: { ...root, loading: true },
      observation: collect([], []),
    }),
    root,
    "click",
    clock,
  );
  assert.ok(timed.stability.timeout);
  assert.ok(ms >= 8000 && ms < 8300);
});

test("a recovery mismatch pauses that route, even if it reveals a new panel", () => {
  const { plan, see } = fixture();
  see(root);
  see(popup, "click", menu);
  const expected = see(root, "escape").recovery?.expected;
  assert.ok(expected);
  const wrong = view(menu, button("其他菜单"));
  const result = compare(root, wrong, "click", menu);
  advance(plan, root, wrong, 4, "click", menu, result, [], expected);
  assert.equal(result.status, "UNEXPECTED");
  assert.equal(result.recovery?.matched, false);
  assert.match(planNext(plan, wrong).loop!, /偏离/);
});
test("switch back to the previous tab using the fresh id; don't re-enter a different iframe origin", () => {
  const tabA = button("基本", "tab", { state: "/true//" }),
    tabB = button("高级", "tab", { state: "/false//" });
  const { see } = fixture();
  see(view(tabA, tabB, child));
  const p = see(
    view(
      { ...tabA, id: "current", state: "/false//" },
      { ...tabB, state: "/true//" },
    ),
    "click",
    tabB,
  );
  assert.equal(p.recovery?.action, "click current");
  const scope = { index: 0, origin: "https://example.org" };
  const home = { ...root, frames: [{ ...scope, visible: true }] };
  const plan: Exploration = { branches: [] };
  advance(plan, undefined, home, 1, "scan");
  advance(
    plan,
    home,
    panel,
    2,
    "frame",
    undefined,
    compare(home, panel, "frame"),
    [scope],
  );
  advance(
    plan,
    panel,
    home,
    3,
    "frame",
    undefined,
    compare(panel, home, "frame"),
  );
  assert.equal(
    planNext(plan, home).recovery?.action,
    "frame 0 https://example.org",
  );
  assert.ok(
    !planNext(plan, {
      ...home,
      frames: [{ ...scope, visible: true, origin: "https://other.invalid" }],
    }).recovery?.action,
  );
});

test("closing a protected panel preserves the earlier interception", () => {
  const { plan, see } = fixture();
  see(root);
  see(popup, "click", menu, true);
  see(root, "click", menu);
  assert.equal(
    plan.branches.find((b) => b.key === menu.key)?.intercepted,
    true,
  );
  assert.throws(() => mark(plan, menu.key!, "checked", "仅检查关闭", 3));
});

test("finish only after a stable rescan with no pending paths or outstanding verification", () => {
  const { plan, see } = fixture();
  const v = view(menu);
  assert.equal(completion(plan, v, see(v), false).action, "continue");
  assert.equal(
    completion(plan, v, see(v, "click", menu), false).action,
    "review",
  );
  mark(plan, menu.key!, "checked", "已核实", 2);
  assert.equal(completion(plan, v, planNext(plan, v), false).action, "rescan");
  const complete = see(v);
  assert.equal(completion(plan, v, complete, true).action, "review");
  assert.equal(completion(plan, v, complete, false).action, "finish");
  for (const changes of [
    { moreBelow: true },
    { loading: true },
    { animating: true },
    { truncated: true },
    { frames: [{ index: 0, visible: true, origin: "https://example.test" }] },
  ]) {
    assert.equal(
      completion(plan, { ...v, ...changes }, complete, false).action,
      "review",
    );
  }
  const expanded = view(menu, cfg);
  assert.equal(
    completion(plan, expanded, see(expanded), false).action,
    "continue",
  );
  const hidden = see(v);
  assert.equal(hidden.next.length, 0);
  assert.equal(completion(plan, v, hidden, false).action, "review");
  mark(plan, cfg.key!, "skip", "无法安全返回", 5);
  assert.equal(completion(plan, v, see(v), false).action, "finish");
  plan.truncated = true;
  assert.equal(completion(plan, v, see(v), false).action, "review");
});

test("static pages need a rescan; a changed page cannot finish just because it has no controls", () => {
  const { plan, see } = fixture();
  const v = view();
  assert.equal(completion(plan, v, see(v), false).action, "rescan");
  const changed = { ...v, path: "/loaded" };
  assert.equal(completion(plan, changed, see(changed), false).action, "review");
  assert.equal(completion(plan, changed, see(changed), false).action, "finish");
});

test("component sampling uses fresh refs, prioritizes hover paths and keeps restricted targets out", () => {
  const { see } = fixture();
  const first = button("入口", "button", { component: "按钮" });
  const last = button("末行", "button", { component: "表格" });
  const more = button("浮层", "menuitem", {
    component: "菜单",
    popup: true,
    overlay: true,
  });
  const denied = button("删除", "button", { component: "按钮", blocked: true });
  const locked = button("锁定", "button", {
    component: "按钮",
    readonly: true,
  });
  const v = view(first, last, denied, locked);
  const init = see(v);
  assert.equal(init.strategies?.length, 2);
  assert.ok(init.strategies?.every((s) => s.action === "hover"));
  const next = see(
    view({ ...first, id: "new" }, more, denied, locked),
    "hover",
    first,
  );
  assert.equal(next.strategies?.[0].component, "菜单");
  assert.deepEqual(
    next.strategies?.map((s) => [s.ref, s.action]),
    [
      [more.id, "hover"],
      ["new", "click"],
    ],
  );
  assert.doesNotMatch(JSON.stringify(next.strategies), /删除|锁定/);
});

test("layer closure distinguishes nested dialogs, stuck masks and uncertain observations", async () => {
  const { interactionReview } =
    await import("../.agents/skills/ui-explorer/scripts/interaction.ts");
  const count = (dialogs: number, masks: number) => ({
    ...view(),
    dialogs,
    layers: { dialogs, masks, menus: 0, tips: 0 },
  });
  const issues = (a: View, b: View, uncertain = false) =>
    interactionReview(
      a,
      b,
      "escape",
      undefined,
      undefined,
      undefined,
      uncertain,
    )?.warnings ?? [];
  assert.deepEqual(issues(count(2, 1), count(1, 1)), []);
  assert.deepEqual(issues(count(1, 1), count(0, 0)), []);
  assert.match(issues(count(1, 1), count(0, 1)).join(), /遮罩/);
  assert.match(issues(count(2, 1), count(0, 0)).join(), /多层/);
  assert.match(issues(count(1, 1), count(1, 1)).join(), /未减少/);
  assert.deepEqual(issues(count(1, 1), count(1, 1), true), []);
  assert.deepEqual(issues(count(1, 1), { ...count(0, 1), path: "/else" }), []);
});
