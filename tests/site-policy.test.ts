import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import {
  sitePolicyFor,
  mergePostGrants,
  blockedByPolicy,
} from "../.agents/skills/ui-explorer/scripts/site-policy.ts";

function fixture(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), "site-policy-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "network.json");
  const set = (sites: unknown) =>
    writeFileSync(file, JSON.stringify({ sites }));
  const read = (url = "https://app.test") => sitePolicyFor(new URL(url), file);
  return { file, set, read };
}

test("persistent grants match only a canonical origin and remain fixed for the current run", (t) => {
  const { set, read } = fixture(t);
  set({
    "App.Test": { allow: ["POST /report"] },
    "http://localhost:3333": { deny: ["GET /secret"] },
  });
  const policy = read("https://app.test:443/dashboard?id=1")!;
  assert.equal(policy.origin, "https://app.test");
  assert.deepEqual(policy.allowedMethods, ["GET", "HEAD", "OPTIONS"]);
  assert.deepEqual(read("http://localhost:3333")?.deny, ["GET /secret"]);
  for (const url of [
    "http://app.test",
    "https://app.test:444",
    "https://a.app.test",
    "https://app.test.other",
    "http://localhost:3334",
  ])
    assert.equal(read(url), undefined);
  set({});
  assert.equal(read(), undefined);
  assert.deepEqual(policy.allow, ["POST /report"]);
});

test("invalid policy never silently disables restrictions or expands write access", (t) => {
  const { set, read, file } = fixture(t);
  for (const key of [
    "*.test",
    "http://x/path",
    "https://user@app.test",
    "https://app.test?key",
    "app.test.",
    "127.1",
    "ftp://app.test",
    "app.test:99999",
  ]) {
    set({ [key]: {} });
    assert.throws(() => read(), /域名|策略/);
  }
  set({ "app.test": {}, "https://APP.test:443": {} });
  assert.throws(() => read(), /重复/);
  for (const rule of [
    { allowOnly: "yes" },
    { denylist: [] },
    { allowedMethods: ["GET", "GET"] },
    { allowedMethods: ["POST"] },
    { allowedMethods: ["DELETE"] },
    { allow: ["POST /read", "POST /read"] },
    { allow: ["PUT /edit"] },
    { allow: ["POST /../save"] },
    { allow: ["POST /query?x"] },
    { deny: ["POST /*"] },
    { deny: ["get /secret"] },
    { deny: ["GET /admin%2Fsave"] },
    { allow: ["GET https://other.test/query"] },
    { allow: ["GET /read#tag"] },
  ]) {
    set({ "app.test": rule });
    assert.throws(() => read(), /接口策略/);
  }
  writeFileSync(file, '{"sites":');
  assert.throws(() => read(), /JSON/);
});

test("method restrictions and strict allowlists preserve diagnostics and take precedence over session grants", (t) => {
  const { set, read } = fixture(t);
  const site = {
    allowedMethods: ["GET"],
    allow: ["GET /items", "POST /read", "HEAD /meta", "POST /save"],
    deny: ["GET /private", "POST /save"],
  };
  set({ "app.test": site });
  const policy = read()!;
  const diagnostics = {
    slowMs: 700,
    rules: [
      { path: "/read", successCodes: [0] },
      { path: "/save", readOnlyPost: true },
      { path: "/temp", readOnlyPost: true },
    ],
  };
  const merged = mergePostGrants(policy, diagnostics);
  assert.deepEqual(merged, {
    slowMs: 700,
    rules: [
      { path: "/read", successCodes: [0], readOnlyPost: true },
      { path: "/save", readOnlyPost: false },
      { path: "/temp", readOnlyPost: true },
    ],
  });
  const block = (method: string, path: string, grant = false) =>
    blockedByPolicy(policy, method, new URL(path, policy.origin), grant);
  assert.equal(block("GET", "/items?q=1"), undefined);
  assert.equal(block("HEAD", "/meta"), undefined);
  assert.match(block("HEAD", "/items")!, /方法/);
  assert.match(block("OPTIONS", "/items")!, /方法/);
  assert.match(block("POST", "https://other.test/read", true)!, /未授权/);
  assert.match(block("GET", "/private?x=1")!, /黑名单/);
  assert.equal(block("GET", "/private/other"), undefined);
  assert.match(block("POST", "/save", true)!, /黑名单/);
  set({ "app.test": { ...site, allowOnly: true } });
  const strict = read()!;
  assert.equal(
    mergePostGrants(strict, diagnostics).rules?.[2].readOnlyPost,
    false,
  );
  assert.equal(
    blockedByPolicy(strict, "GET", new URL("https://app.test/items?a"), false),
    undefined,
  );
  assert.match(
    blockedByPolicy(strict, "GET", new URL("https://other.test/items"), false)!,
    /严格/,
  );
  assert.throws(
    () =>
      mergePostGrants(policy, {
        rules: Array.from({ length: 32 }, (_, n) => ({
          path: "/x" + n,
          readOnlyPost: true,
        })),
      }),
    /32/,
  );
});
