import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { portHolder } from "./tailscale.mjs";

const factory = path.join(path.dirname(fileURLToPath(import.meta.url)), "factory.mjs");
const portInUse = () => new Promise((resolve) => {
  const s = net.connect(18477, "127.0.0.1").once("connect", () => (s.destroy(), resolve(true))).once("error", () => resolve(false));
});
const isAlive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };

// A stale pid in server.json may now belong to another process; stop must leave it alone.
test("stop kills nothing when Factory isn't the one listening", { skip: (await portInUse()) && "a server is on 18477" }, (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "factory-"));
  const other = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore" });
  t.after(() => { other.kill(); fs.rmSync(home, { recursive: true, force: true }); });
  fs.writeFileSync(path.join(home, "server.json"), JSON.stringify({ pid: other.pid }));
  execFileSync(process.execPath, [factory, "stop"], { env: { ...process.env, FACTORY_HOME: home } });
  assert.ok(isAlive(other.pid), "the unrelated process was killed");
  assert.ok(!fs.existsSync(path.join(home, "server.json")), "the stale state file was kept");
});

const status = {
  TCP: { 8471: { HTTPS: true }, 8477: { HTTPS: true } },
  Web: {
    "box.ts.net:8471": { Handlers: { "/": { Proxy: "http://127.0.0.1:8888" } } },
    "box.ts.net:8477": { Handlers: { "/": { Proxy: "http://127.0.0.1:18477" } } },
  },
};

test("names what already serves an HTTPS port", () => {
  assert.equal(portHolder(status, 8471), "http://127.0.0.1:8888");
  assert.equal(portHolder(status, 8477), "http://127.0.0.1:18477");
});

test("a free port has no holder", () => {
  assert.equal(portHolder(status, 8480), null);
  assert.equal(portHolder({}, 8477), null);
});
