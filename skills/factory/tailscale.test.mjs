import { test } from "node:test";
import assert from "node:assert/strict";
import { tailscale } from "./tailscale.mjs";

const missing = () => Object.assign(new Error("spawn tailscale ENOENT"), { code: "ENOENT" });

test("runs tailscale from PATH when it is there", () => {
  const calls = [];
  const out = tailscale(["ip", "-4"], { run: (bin, args) => (calls.push(bin), "100.1.2.3\n") });
  assert.equal(out, "100.1.2.3\n");
  assert.deepEqual(calls, ["tailscale"]);
});

test("falls back to the Windows install when tailscale is not on PATH", () => {
  const calls = [];
  const exe = "C:\\Program Files\\Tailscale\\tailscale.exe";
  const run = (bin) => { calls.push(bin); if (bin === "tailscale") throw missing(); return "ok"; };
  assert.equal(tailscale(["status"], { run, exists: (f) => f === exe, platform: "win32" }), "ok");
  assert.deepEqual(calls, ["tailscale", exe]);
});

test("throws when tailscale is in neither place", () => {
  const run = () => { throw missing(); };
  assert.throws(() => tailscale(["status"], { run, exists: () => false, platform: "win32" }), /ENOENT/);
});

test("a tailscale that runs and fails is not retried", () => {
  const calls = [];
  const run = (bin) => { calls.push(bin); throw Object.assign(new Error("not logged in"), { status: 1 }); };
  assert.throws(() => tailscale(["status"], { run, exists: () => true, platform: "win32" }), /not logged in/);
  assert.equal(calls.length, 1);
});
