import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const server = path.join(path.dirname(fileURLToPath(import.meta.url)), "server.mjs");
const freePort = () => new Promise((resolve) => {
  const s = net.createServer().listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => resolve(port)); });
});

// A session in a throwaway home, with no voice models, so nothing touches ~/.hands-free.
async function start() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "hands-free-"));
  const port = await freePort();
  const state = { port, token: "page", agentKey: "agent", url: `https://example.ts.net:8470/?t=page` };
  fs.writeFileSync(path.join(home, "state.json"), JSON.stringify(state));
  fs.writeFileSync(path.join(home, "keep.json"), "{}");
  const child = spawn(process.execPath, [server], { env: { ...process.env, HANDS_FREE_HOME: home, KOKORO_DIR: home }, stdio: "ignore" });
  const call = (method, route, body, key = "agent") => fetch(`http://127.0.0.1:${port}${route}`, {
    method, headers: { "x-agent-key": key, "content-type": "application/json" }, body: body && JSON.stringify(body),
  });
  for (let i = 0; i < 50; i++) {
    try { await call("GET", "/voice"); break; } catch { await new Promise((r) => setTimeout(r, 100)); }
  }
  const page = () => fetch(`http://127.0.0.1:${port}/?t=page`).then((r) => r.text());
  return { call, page, stop: () => { child.kill(); fs.rmSync(home, { recursive: true, force: true }); } };
}

test("GET /pending reports the waiting question, when it was asked, and how many queue behind it", async (t) => {
  const s = await start();
  t.after(s.stop);
  assert.deepEqual(await (await s.call("GET", "/pending")).json(), { current: null, queued: 0 });
  await s.call("POST", "/ask", { question: "Ship it?", rec: "yes", from: "ship #42" });
  await s.call("POST", "/ask", { question: "And docs?", from: "ship #43" });
  const before = Date.now();
  const { current, queued } = await (await s.call("GET", "/pending")).json();
  assert.deepEqual({ question: current.question, from: current.from, queued }, { question: "Ship it?", from: "ship #42", queued: 1 });
  assert.ok(current.since <= before && before - current.since < 60000, "since is when it was asked");
});

test("GET /pending needs the agent key", async (t) => {
  const s = await start();
  t.after(s.stop);
  assert.equal((await s.call("GET", "/pending", undefined, "wrong")).status, 404);
});

// Which pages run depends on this machine, so check the shape: links to the others, or no nav at all
// (a hidden one would still take its padding, since .pages sets display).
test("the page links the other pages that are running, and leaves the nav out when none is", async (t) => {
  const s = await start();
  t.after(s.stop);
  const html = await s.page();
  assert.ok(!html.includes("<!-- pages -->"), "the placeholder is left in the page");
  const navs = html.match(/<nav class="pages"[^>]*>.*?<\/nav>/g) ?? [];
  for (const nav of navs) assert.match(nav, /^<nav class="pages">Also running: (<a href="[^"]+">(Guided review|Factory)<\/a>)+<\/nav>$/);
});
