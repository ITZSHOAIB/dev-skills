import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { cached, factoryServer, readEpics, reviewBase, withTimes } from "./server.mjs";

const skill = path.dirname(fileURLToPath(import.meta.url));
// The first line the server prints, or "" when it exits or stays silent.
const firstLine = (child) => new Promise((resolve) => {
  child.stdout.once("data", (d) => resolve(String(d).split(/\r?\n/)[0]));
  child.once("exit", () => resolve(""));
  setTimeout(() => resolve(""), 5000).unref();
});
const freePort = () => new Promise((resolve) => {
  const s = net.createServer().listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => resolve(port)); });
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const answer = (url) => fetch(url, { signal: AbortSignal.timeout(1000) }).then((r) => r.text(), () => null);
const linked = () => {
  const link = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "factory-")), "link");
  fs.symlinkSync(skill, link, "junction");
  return link;
};

// Skills are installed as links to their folder. Node resolves the link for import.meta.url but not for argv[1].
test("server.mjs starts when run through a link to its folder", async (t) => {
  const child = spawn(process.execPath, [path.join(linked(), "server.mjs"), "0"]);
  t.after(() => child.kill());
  assert.match(await firstLine(child), /^http:\/\/127\.0\.0\.1:\d+\/$/);
});

test("factory.mjs run through a link prints its usage", async () => {
  const stderr = await new Promise((resolve) => execFile(process.execPath, [path.join(linked(), "factory.mjs")], (err, out, e) => resolve(e)));
  assert.match(stderr, /Usage: node factory\.mjs start \| stop/);
});

// A server started before a git pull must not keep serving the old code.
test("restarts on the same port when one of its .mjs files changes, and stops with the process that started it", async () => {
  const copy = fs.mkdtempSync(path.join(os.tmpdir(), "factory-"));
  fs.cpSync(skill, copy, { recursive: true });
  const child = spawn(process.execPath, [path.join(copy, "server.mjs"), String(await freePort())]);
  try {
    const missing = (await firstLine(child)) + "missing";
    assert.equal(await answer(missing), "not found\n");
    const file = path.join(copy, "server.mjs");
    fs.writeFileSync(file, fs.readFileSync(file, "utf8").replace('end("not found\\n")', 'end("new code")'));
    let text;
    for (const end = Date.now() + 5000; Date.now() < end && text !== "new code"; await sleep(100)) text = await answer(missing);
    assert.equal(text, "new code");
    child.kill();
    for (const end = Date.now() + 3000; Date.now() < end && text !== null; await sleep(100)) text = await answer(missing);
    assert.equal(text, null, "the server outlived the process that started it");
  } finally {
    child.kill();
  }
});

async function listen(sources) {
  const server = factoryServer(sources);
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${server.address().port}`;
  return { base, close: () => new Promise((r) => server.close(r)) };
}

const working = { repo: "app", displayName: "app-12", branch: "feat/12-x", agents: [{ state: "working", prompt: "/ship #12", lastAssistantMessage: "Building." }] };

test("GET / serves the kanban with its four columns and the project link", async (t) => {
  const s = await listen({ worktrees: async () => [working] });
  t.after(s.close);
  const res = await fetch(`${s.base}/`);
  assert.equal(res.status, 200);
  assert.match(res.headers.get("content-type"), /text\/html/);
  const html = await res.text();
  for (const h of ["Waiting on you", "Ready for review", "Working", "Done, tidy up"]) assert.match(html, new RegExp(`<h2[^>]*>[\\s\\S]{0,80}${h}`));
  assert.match(html, /<dialog[^>]*class="fy-sheet"/);
  assert.match(html, /href="https:\/\/github.com\/users\/ITZSHOAIB\/projects\/1"/);
  assert.match(html, /\/ship #12/);
});

test("data is read fresh on every request", async (t) => {
  let calls = 0;
  const s = await listen({ worktrees: async () => (calls++, []) });
  t.after(s.close);
  await fetch(`${s.base}/`);
  await fetch(`${s.base}/board`);
  assert.equal(calls, 2);
});

test("GET /board serves just the board, for the page to refresh", async (t) => {
  const s = await listen({ worktrees: async () => [working] });
  t.after(s.close);
  const html = await (await fetch(`${s.base}/board`)).text();
  assert.doesNotMatch(html, /<html/);
  assert.match(html, /class="fy-lanes"/);
  assert.match(html, /\/ship #12/);
});

// The swipe itself needs a browser; this checks the page wires the tabs to the track on load and on every refresh.
test("on a phone a lane tab scrolls its lane into view, and a swipe moves the pressed tab", async (t) => {
  const s = await listen({ worktrees: async () => [working] });
  t.after(s.close);
  const html = await (await fetch(`${s.base}/`)).text();
  assert.match(html, /const phone = matchMedia\("\(max-width: 719\.98px\)"\)/);
  assert.match(html, /e\.target\.closest\("\.fy-ltab"\)/);
  assert.match(html, /addEventListener\("scroll"/);
  assert.equal(html.match(/\bwire\(\);/g)?.length, 2, "on load and after each refresh");
});

test("?repo= filters the board to one repo, on the page and on refresh", async (t) => {
  const other = { ...working, repo: "site", displayName: "site-3", agents: [{ state: "working", prompt: "/ship site#3" }] };
  const s = await listen({ worktrees: async () => [working, other] });
  t.after(s.close);
  for (const p of ["/?repo=site", "/board?repo=site"]) {
    const html = await (await fetch(`${s.base}${p}`)).text();
    assert.match(html, /\/ship site#3/, p);
    assert.doesNotMatch(html, /\/ship #12/, p);
  }
  assert.match(await (await fetch(`${s.base}/`)).text(), /fetch\("\/board" \+ location\.search/);
});

test("worker questions take their time from the full inbox listing", () => {
  const concise = [{ id: "a", type: "question", handled: false, body: "Q?" }, { id: "b", type: "status", handled: true }];
  const full = [{ id: "a", created_at: "2026-11-30T08:21:49Z" }];
  assert.deepEqual(withTimes(concise, full), [{ ...concise[0], createdAt: "2026-11-30T08:21:49Z" }, concise[1]]);
  assert.deepEqual(withTimes(concise, null), concise);
});

test("the page refreshes itself about every 10 seconds", async (t) => {
  const s = await listen({ worktrees: async () => [] });
  t.after(s.close);
  assert.match(await (await fetch(`${s.base}/`)).text(), /setInterval\([\s\S]*10000\)/);
});

test("it is read-only: anything but GET is 405", async (t) => {
  const s = await listen({ worktrees: async () => [] });
  t.after(s.close);
  for (const method of ["POST", "PUT", "DELETE", "PATCH"]) {
    const res = await fetch(`${s.base}/`, { method });
    assert.equal(res.status, 405, method);
    assert.equal(res.headers.get("allow"), "GET, HEAD");
  }
});

test("a source that fails shows as a note, and the rest still renders", async (t) => {
  const s = await listen({ worktrees: async () => [working], inbox: async () => { throw new Error("orca down"); } });
  t.after(s.close);
  const html = await (await fetch(`${s.base}/board`)).text();
  assert.match(html, /\/ship #12/);
  assert.match(html, /Couldn't read the orchestration inbox/);
  assert.match(html, /class="fy-warn"/);
});

// fetch can't set Host, so ask with node:http.
const status = (base, host) => new Promise((resolve, reject) => {
  const { hostname, port } = new URL(base);
  http.get({ hostname, port, path: "/board", headers: { host } }, (res) => (res.resume(), resolve(res.statusCode))).on("error", reject);
});

test("only this machine's and the tailnet's names are answered, against DNS rebinding", async (t) => {
  const s = await listen({ worktrees: async () => [] });
  t.after(s.close);
  const port = new URL(s.base).port;
  for (const host of ["evil.example", `evil.example:${port}`, "127.0.0.1.evil.example", "ts.net.evil.example"]) assert.equal(await status(s.base, host), 403, host);
  for (const host of [`127.0.0.1:${port}`, `localhost:${port}`, "localhost", "mama-ka-pc.tail3c0941.ts.net", "Mama-Ka-PC.tail3c0941.ts.net:8477"]) assert.equal(await status(s.base, host), 200, host);
});

test("unknown paths are 404", async (t) => {
  const s = await listen({ worktrees: async () => [] });
  t.after(s.close);
  assert.equal((await fetch(`${s.base}/nope`)).status, 404);
});

test("the epics source searches the signed-in user's repos, once for epics and once for PRs, and reads as empty without gh", async () => {
  const calls = [];
  const gh = async (...args) => {
    calls.push(args.slice(0, 2).join(" ") + (args.includes("--owner") ? ` ${args[args.indexOf("--owner") + 1]}` : ""));
    return args[0] === "api" ? { login: "someone" } : args[1] === "issues" ? [{ number: 5 }] : [{ number: 9 }];
  };
  assert.deepEqual(await readEpics(gh), { issues: [{ number: 5 }], prs: [{ number: 9 }] });
  assert.deepEqual(calls.sort(), ["api user", "search issues someone", "search prs someone"]);
  const missing = async () => { throw Object.assign(new Error("spawn gh ENOENT"), { code: "ENOENT" }); };
  assert.equal(await readEpics(missing), null);
  await assert.rejects(readEpics(async () => { throw new Error("rate limited"); }));
});

test("a cached source reads again only after 5 minutes, and after a failure only after a minute", async () => {
  let t = 0, reads = 0, fail = false;
  const get = cached(5 * 60000, async () => { reads++; if (fail) throw new Error("down"); return reads; }, () => t);
  assert.equal(await get(), 1);
  t = 5 * 60000 - 1;
  assert.equal(await get(), 1);
  t = 5 * 60000;
  fail = true;
  await assert.rejects(get());
  t += 60000 - 1;
  await assert.rejects(get());
  assert.equal(reads, 2, "a failure within the minute is not read again");
  fail = false;
  t += 1;
  assert.equal(await get(), 3);
});

test("a due epic shows on the page under Waiting on you", async (t) => {
  const epic = { number: 5, title: "E", url: "https://github.com/me/app/issues/5", repository: { name: "app", nameWithOwner: "me/app" }, labels: [], body: "- [ ] One" };
  const s = await listen({ epics: async () => ({ issues: [epic], prs: [] }) });
  t.after(s.close);
  assert.match(await (await fetch(`${s.base}/board`)).text(), /Slice 1 of #5 is next/);
});

// guided-review serves on local 18475; its links are its tailnet address while tailscale serve points 8475 at it.
test("guided-review's links use its tailnet HTTPS address, or its local one, and none while it is down", async () => {
  const up = async (url) => ({ headers: new Headers(url === "http://127.0.0.1:18475/" ? { "x-guided-review": "1" } : {}) });
  const ts = (holder) => (args) =>
    args[0] === "status" ? JSON.stringify({ Self: { DNSName: "box.tail1.ts.net." } })
      : JSON.stringify({ Web: holder ? { "box.tail1.ts.net:8475": { Handlers: { "/": { Proxy: holder } } } } : {} });
  assert.equal(await reviewBase({ ts: ts("http://127.0.0.1:18475"), probe: up }), "https://box.tail1.ts.net:8475");
  assert.equal(await reviewBase({ ts: ts("http://127.0.0.1:9999"), probe: up }), "http://127.0.0.1:18475");
  assert.equal(await reviewBase({ ts: () => { throw new Error("no tailscale"); }, probe: up }), "http://127.0.0.1:18475");
  assert.equal(await reviewBase({ ts: ts("http://127.0.0.1:18475"), probe: async () => ({ headers: new Headers() }) }), null);
  assert.equal(await reviewBase({ ts: ts("http://127.0.0.1:18475"), probe: async () => { throw new Error("refused"); } }), null);
});

test("the page header links the other pages that are running, and none when none is", async (t) => {
  const asked = [];
  const s = await listen({ worktrees: async () => [], pages: async (host) => (asked.push(host), [{ name: "Guided review", href: "http://127.0.0.1:18475/" }]) });
  t.after(s.close);
  const html = await (await fetch(`${s.base}/`)).text();
  assert.match(html, /<a class="fy-tab" href="http:\/\/127\.0\.0\.1:18475\/" data-tab="reviews">/);
  assert.doesNotMatch(html, /data-tab="handsfree"/);
  assert.deepEqual(asked, [new URL(s.base).host]);
  const alone = await listen({ worktrees: async () => [] });
  t.after(alone.close);
  const html2 = await (await fetch(`${alone.base}/`)).text();
  assert.doesNotMatch(html2, /18475/);
  assert.match(html2, /data-tab="board"/, "the board's own tab is always there");
});

test("the page carries the shared tokens, Instrument Sans with a system fallback, and its icons inline", async (t) => {
  const s = await listen({ worktrees: async () => [] });
  t.after(s.close);
  const html = await (await fetch(`${s.base}/`)).text();
  assert.match(html, /\/\* ui-tokens:start \*\/[\s\S]*--accent: #4b45d6[\s\S]*\/\* ui-tokens:end \*\//);
  assert.match(html, /href="https:\/\/fonts\.googleapis\.com\/css2\?family=Instrument\+Sans:wght@400\.\.700&display=swap"/);
  assert.match(html, /--font: "Instrument Sans", ui-sans-serif, system-ui/);
  assert.doesNotMatch(html, /Geist/);
  assert.match(html, /<svg[^>]*aria-hidden="true"[^>]*>\s*<!-- Lucide[\s\S]*?<symbol id="i-factory"/);
  assert.doesNotMatch(html, /<script[^>]+src=|lucide@|unpkg|jsdelivr/, "fetches no icon or script");
});
