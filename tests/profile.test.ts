import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtempSync, rmSync, statSync, existsSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { tmpdir, homedir } from "node:os";
import { prepareProfile } from "../.agents/skills/ui-explorer/scripts/profile.ts";

test("private directory and concurrent startup guard", (t) => {
  const home = mkdtempSync(join(tmpdir(), "ui-profile-lock-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const release = prepareProfile(home);
  assert.equal(statSync(home).mode & 0o777, 0o700);
  assert.throws(() => prepareProfile(home), /正在使用/);
  release();
  prepareProfile(home)();
});
test(
  "persistent restart, temporary isolation and concurrent session protection",
  { skip: !process.env.UI_E2E },
  async (t) => {
    const name = "test-" + randomUUID();
    const home = join(homedir(), ".ui-explorer", name);
    let waitingAgent = "";
    const server = createServer((req, res) => {
      const signed = req.headers.cookie?.includes("demo=on");
      if (req.url === "/init")
        res.setHeader("Set-Cookie", "demo=on; Max-Age=3600; Path=/; HttpOnly");
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      if (req.url === "/app") {
        res.writeHead(302, { Location: "/waiting" });
        return res.end();
      }
      if (req.url === "/waiting") {
        waitingAgent = req.headers["user-agent"] ?? "";
        return res.end(
          '<script>setTimeout(() => location.replace("/app?done"), 2500)</script>',
        );
      }
      res.end(
        "<body><script>" +
          (req.url === "/init" ? 'localStorage.setItem("test","ok");' : "") +
          "document.body.innerText=" +
          Boolean(signed) +
          '&&localStorage.getItem("test")==="ok"?"returning":"fresh"</script></body>',
      );
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    t.after(() => {
      server.close();
      rmSync(home, { recursive: true, force: true });
    });
    const address = server.address();
    if (!address || typeof address === "string") throw Error("No fixture");
    const base = "http://127.0.0.1:" + address.port;
    async function cli(...args: string[]) {
      const { stdout } = await promisify(execFile)(
        process.execPath,
        [".agents/skills/ui-explorer/scripts/ui.ts", "--cli", ...args],
        {
          env: {
            ...process.env,
            UI_EXPLORER_PROFILE: name,
            UI_EXPLORER_TEST_HEADLESS: "1",
          },
          timeout: 60000,
        },
      );
      return stdout && JSON.parse(stdout);
    }
    const init = await cli("open", base + "/init", "--standard");
    try {
      assert.equal(init.persistent, true);
      assert.equal(init.deep, false);
      await assert.rejects(cli("network", init.id, "offline"), /--temporary/);
      await assert.rejects(
        cli(
          "network",
          init.id,
          "mock",
          JSON.stringify({ path: "/q", method: "GET", body: [] }),
        ),
        /--temporary/,
      );
      assert.equal(init.text, "fresh");
      await assert.rejects(cli("open", base), /正在使用/);
      const temp = await cli("open", base, "--temporary");
      try {
        assert.equal(temp.deep, true);
        await assert.rejects(
          cli("network", temp.id, "offline"),
          /deep request protection/,
        );
        assert.equal(temp.text, "fresh");
        assert.equal(temp.persistent, false);
      } finally {
        await cli("finish", temp.id);
      }
      assert.equal((await cli("scan", init.id)).seen, true);
    } finally {
      await cli("finish", init.id);
    }
    assert.ok(existsSync(join(home, "Default")));
    const next = await cli(
      "open",
      base + "/app",
      "--visible",
      "--manual-login",
    );
    try {
      assert.equal(next.deep, true);
      assert.match(waitingAgent, /HeadlessChrome\//);
      assert.equal(next.waitingForLogin, false);
      assert.equal((await cli("status", next.id)).waitingForLogin, false);
      assert.equal((await cli("scan", next.id)).text, "returning");
    } finally {
      await cli("finish", next.id);
    }
  },
);
