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
  return { port, call, page, stop: () => { child.kill(); fs.rmSync(home, { recursive: true, force: true }); } };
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

// The page comes in the shared look: header with the Hands-free tab current, the shared sprite and styles filled in.
test("the page carries the shared header, styles and icons, with Hands-free as the current tab", async (t) => {
  const s = await start();
  t.after(s.stop);
  const html = await s.page();
  for (const hole of ["<!-- header -->", "<!-- sprite -->", "/* shared-styles */"]) assert.ok(!html.includes(hole), `${hole} is left in the page`);
  assert.match(html, /<header class="fy-top"[\s\S]*?<a [^>]*href="\/" aria-current="page"[^>]*>[\s\S]*?Hands-free/);
  for (const [, id] of html.matchAll(/href="#(i-[a-z-]+)"/g)) assert.ok(html.includes(`<symbol id="${id}"`), `${id} is in the sprite`);
  assert.equal(html.match(/<div class="orb-live[^"]*"[^>]*><canvas>/g)?.length, 2, "the start and waiting views have the large drawn orb");
  assert.match(html, /<h1><span class="orb-live orb-live-xs"[^>]*><canvas><\/canvas><\/span>Hands-free<\/h1>/, "the title carries a tiny live orb, no icon");
});

test("without the token, / is a landing page in the same look, not the app", async (t) => {
  const s = await start();
  t.after(s.stop);
  const res = await s.call("GET", "/");
  const html = await res.text();
  assert.equal(res.status, 200);
  assert.match(html, /Hands-free is running/);
  assert.match(html, /<header class="fy-top"/);
  assert.ok(!html.includes('id="talk"'), "the app needs the token");
});

// The page's script is never run by these tests, so at least make sure it parses.
test("the page's script parses", async () => {
  const { Script } = await import("node:vm");
  const html = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "page.html"), "utf8");
  for (const [, js] of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) assert.doesNotThrow(() => new Script(js));
});

// Grilling asks with a title and choices; the recommendation can name a choice by its number.
test("an ask can carry a title and choices, and the page gets them with what to say", async (t) => {
  const s = await start();
  t.after(s.stop);
  await s.call("POST", "/ask", { title: "Where do decisions live?", question: "Pick one.", options: ["Browser", " Server ", ""], rec: "2", from: "ship #22" });
  const res = await fetch(`http://127.0.0.1:${s.port}/events?t=page`);
  const reader = res.body.getReader();
  let current = null;
  for (let text = ""; !current;) {
    text += new TextDecoder().decode((await reader.read()).value);
    current = [...text.matchAll(/^data: (.*)$/gm)].map((m) => JSON.parse(m[1]).current).find(Boolean) ?? null;
  }
  reader.cancel();
  assert.deepEqual({ title: current.title, options: current.options, rec: current.rec, recIndex: current.recIndex },
    { title: "Where do decisions live?", options: ["Browser", "Server"], rec: "Server", recIndex: 1 });
  assert.equal(current.spoken, "Where do decisions live? Pick one. Option 1: Browser. Option 2: Server. I recommend option 2.");
  assert.equal((await (await s.call("GET", "/pending")).json()).current.question, "Where do decisions live?");
});

test("on the page, a number, an ordinal or a choice's own words pick that choice", async () => {
  const { runInNewContext } = await import("node:vm");
  const html = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "page.html"), "utf8");
  const src = /const NUM = [\s\S]*?\nfunction pickChoice[\s\S]*?\n\}/.exec(html)[0];
  const ctx = { current: { options: ["Keep them in the browser", "Save on the server", "Both"] } };
  runInNewContext(`${src}; this.pick = pickChoice;`, ctx);
  for (const [said, want] of [["two", 1], ["Option 3.", 2], ["the first one", 0], ["number 2", 1], ["save on the server", 1], ["yes", -1], ["four", -1], ["I'd say two of them", -1]]) {
    assert.equal(ctx.pick(said), want, said);
  }
});
