import { test } from "node:test";
import assert from "node:assert/strict";
import {
  loginRoute,
  selectLoginTab,
} from "../.agents/skills/ui-explorer/scripts/login.ts";
import {
  simulationTargets,
  checkSimulation,
} from "../.agents/skills/ui-explorer/scripts/scenarios.ts";

const url = new URL("https://example.test/app#/reports/42");
const session = {
  origin: url.origin,
  tab: "original",
  loginPath: url.pathname,
  loginRoute: loginRoute(url),
  priorTabs: ["old"],
};
const tab = (id: string, href = url.href) => ({ id, type: "page", url: href });

test("manual login follows one new exact SPA destination, never a stale tab, worker or login page", () => {
  const other = [
    tab("original", url.origin + "/app#/login"),
    tab("old"),
    tab("different", url.origin + "/app#/reports/420"),
    tab("path", url.origin + "/app-2#/reports/42"),
    tab("external", "https://other.test/app#/reports/42"),
    { ...tab("worker"), type: "service_worker" },
  ];
  assert.equal(selectLoginTab(session, other).reason, "waiting");
  assert.equal(selectLoginTab(session, other.slice(1)).reason, "closed");
  const candidate = tab(
    "new",
    url.origin + "/app?done#/reports/42?filter=example",
  );
  assert.deepEqual(selectLoginTab(session, [...other, candidate]), {
    id: "new",
    reason: "replacement",
  });
  assert.equal(
    selectLoginTab(session, [...other, candidate, tab("second")]).reason,
    "ambiguous",
  );
  assert.equal(
    selectLoginTab(session, [tab("original"), candidate]).id,
    "original",
  );
  assert.equal(
    selectLoginTab({ ...session, priorTabs: undefined }, [candidate]).id,
    undefined,
  );
});

test("simulation on an attached page is opt-in and bound to method, path and deep mode", () => {
  const post = { method: "POST", path: "/getData" } as const;
  const targets = simulationTargets(JSON.stringify([post]));
  const s = {
    attached: "/",
    deep: true,
    persistent: false,
    simulationTargets: targets,
  };
  checkSimulation(s, post);
  for (const changed of [
    { deep: false },
    { native: true },
    { persistent: true },
    { simulationTargets: undefined },
  ]) {
    assert.throws(() => checkSimulation({ ...s, ...changed }, post));
  }
  assert.throws(() => checkSimulation(s, { ...post, method: "GET" }));
  assert.throws(() => checkSimulation(s, { ...post, path: "/getData2" }));
  for (const invalid of [
    null,
    [],
    [post, post],
    [{ ...post, method: "PUT" }],
    [{ ...post, status: 500 }],
    ...["/x?y", "/*", "//x", "/../x", "/x#u"].map((path) => [
      { ...post, path },
    ]),
  ]) {
    assert.throws(() => simulationTargets(JSON.stringify(invalid)));
  }
});
