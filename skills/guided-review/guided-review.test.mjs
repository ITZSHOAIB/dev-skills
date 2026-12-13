import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { exposeOn, portHolder, sentFix, unexpose, waitMinutes } from "./guided-review.mjs";

const cli = path.join(path.dirname(fileURLToPath(import.meta.url)), "guided-review.mjs");
const portInUse = () => new Promise((resolve) => {
  const s = net.connect(18475, "127.0.0.1").once("connect", () => (s.destroy(), resolve(true))).once("error", () => resolve(false));
});
const isAlive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };

const local = "http://127.0.0.1:18475";
const status = (proxy) => JSON.stringify(proxy ? { Web: { "box.tail1.ts.net:8475": { Handlers: { "/": { Proxy: proxy } } } } } : {});

// A stub tailscale CLI: answers status and serve status, and records every command.
function stub({ running = true, holder = null, serveFails = false } = {}) {
  const calls = [];
  const ts = (args) => {
    calls.push(args.join(" "));
    if (!running) throw Object.assign(new Error("spawn tailscale ENOENT"), { code: "ENOENT" });
    if (args.join(" ") === "status --json") return JSON.stringify({ Self: { DNSName: "box.tail1.ts.net." } });
    if (args.join(" ") === "serve status --json") return status(holder);
    if (serveFails && args[1] === "--bg") throw new Error("HTTPS certificates are off");
    return "";
  };
  return { ts, calls };
}

test("start puts the local port on the tailnet at 8475 over HTTPS", () => {
  const { ts, calls } = stub();
  assert.deepEqual(exposeOn(ts), { url: "https://box.tail1.ts.net:8475/" });
  assert.ok(calls.includes(`serve --bg --https=8475 ${local}`), calls.join("\n"));
});

test("start reuses its own tailnet entry", () => {
  const { ts } = stub({ holder: local });
  assert.deepEqual(exposeOn(ts), { url: "https://box.tail1.ts.net:8475/" });
});

test("without Tailscale the page is local only, and start says so", () => {
  const { ts, calls } = stub({ running: false });
  const { url, note } = exposeOn(ts);
  assert.equal(url, undefined);
  assert.match(note, /Tailscale isn't running, so guided-review is only on this machine/);
  assert.ok(!calls.some((c) => c.startsWith("serve --bg")));
});

test("a tailnet port held by another service is left alone, and start says so", () => {
  const { ts, calls } = stub({ holder: "http://127.0.0.1:9999" });
  const { url, note } = exposeOn(ts);
  assert.equal(url, undefined);
  assert.match(note, /8475 already serves http:\/\/127\.0\.0\.1:9999/);
  assert.ok(!calls.some((c) => c.startsWith("serve --bg")));
});

test("a failed tailscale serve leaves the page local, and start says why", () => {
  const { ts } = stub({ serveFails: true });
  assert.match(exposeOn(ts).note, /Couldn't run `tailscale serve`/);
});

test("stop takes off only the tailnet entry that points at its own local port", () => {
  const own = stub({ holder: local });
  unexpose(own.ts);
  assert.ok(own.calls.includes("serve --https=8475 off"));
  const other = stub({ holder: "http://127.0.0.1:9999" });
  unexpose(other.ts);
  assert.ok(!other.calls.some((c) => c.endsWith("off")));
  const none = stub({ running: false });
  assert.doesNotThrow(() => unexpose(none.ts));
});

test("names what already serves an HTTPS port", () => {
  assert.equal(portHolder(JSON.parse(status(local)), 8475), local);
  assert.equal(portHolder(JSON.parse(status(local)), 8477), null);
  assert.equal(portHolder({}, 8475), null);
});

// A stale pid in server.json may now belong to another process; stop must leave it alone.
test("stop kills nothing when guided-review isn't the one listening", { skip: (await portInUse()) && "a server is on 18475" }, (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "guided-review-"));
  const other = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore" });
  t.after(() => { other.kill(); fs.rmSync(home, { recursive: true, force: true }); });
  fs.writeFileSync(path.join(home, "server.json"), JSON.stringify({ pid: other.pid }));
  execFileSync(process.execPath, [cli, "stop"], { env: { ...process.env, GUIDED_REVIEW_HOME: home } });
  assert.ok(isAlive(other.pid), "the unrelated process was killed");
  assert.ok(!fs.existsSync(path.join(home, "server.json")), "the stale state file was kept");
});

test("wait finds the fix file only for the review's current round and head commit", () => {
  const reviews = fs.mkdtempSync(path.join(os.tmpdir(), "guided-review-"));
  const write = (name, value) => fs.writeFileSync(path.join(reviews, name), JSON.stringify(value));
  write("a-app-pr-7.json", { round: 2, pr: { sha: "new" } });
  assert.equal(sentFix("a-app-pr-7", reviews), null, "nothing sent yet");
  write("a-app-pr-7.fix-1.json", { sha: "old" });
  assert.equal(sentFix("a-app-pr-7", reviews), null, "last round's file");
  write("a-app-pr-7.fix-2.json", { sha: "old" });
  assert.equal(sentFix("a-app-pr-7", reviews), null, "sent from a page built for another commit");
  write("a-app-pr-7.fix-2.json", { sha: "new" });
  assert.equal(sentFix("a-app-pr-7", reviews), path.join(reviews, "a-app-pr-7.fix-2.json"));
});

test("wait takes 4 minutes, or the --for limit, and refuses anything else", () => {
  assert.equal(waitMinutes([]), 4);
  assert.equal(waitMinutes(["--for", "120"]), 120);
  assert.ok(Number.isNaN(waitMinutes(["--for"])));
  assert.ok(Number.isNaN(waitMinutes(["120"])));
  assert.ok(!(waitMinutes(["--for", "-1"]) > 0));
});
