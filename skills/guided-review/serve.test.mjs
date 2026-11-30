import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import http from "node:http";
import { cpSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { reviewServer } from "./serve.mjs";

const exe = "C:\\Program Files\\Tailscale\\tailscale.exe";
const skill = dirname(fileURLToPath(import.meta.url));
const serve = join(skill, "serve.mjs");

// The first line the server prints, or "" when it exits or stays silent.
const firstLine = (child) =>
  new Promise((resolve) => {
    child.stdout.once("data", (d) => resolve(String(d).split(/\r?\n/)[0]));
    child.once("exit", () => resolve(""));
    setTimeout(() => resolve(""), 5000).unref();
  });
const freePort = () =>
  new Promise((resolve) => {
    const s = createServer().listen(0, "127.0.0.1", () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const answer = (url) => fetch(url, { signal: AbortSignal.timeout(1000) }).then((r) => r.text(), () => null);

// Skills are installed as links to their folder. Node resolves the link for import.meta.url but not for argv[1].
test("starts when run through a link to its folder", async (t) => {
  const link = join(mkdtempSync(join(tmpdir(), "guided-review-")), "link");
  symlinkSync(skill, link, "junction");
  const child = spawn(process.execPath, [join(link, "serve.mjs"), "0"]);
  t.after(() => child.kill());
  assert.match(await firstLine(child), /^http:\/\/[\d.]+:\d+\/$/);
});

// A server started before a git pull must not keep serving the old code.
test("restarts on the same port when one of its .mjs files changes, and stops with the process that started it", async () => {
  const copy = mkdtempSync(join(tmpdir(), "guided-review-"));
  cpSync(skill, copy, { recursive: true, filter: (src) => !src.startsWith(join(skill, "reviews")) });
  const child = spawn(process.execPath, [join(copy, "serve.mjs"), String(await freePort())]);
  try {
    const missing = (await firstLine(child)) + "missing";
    assert.equal(await answer(missing), "not found");
    const file = join(copy, "serve.mjs");
    writeFileSync(file, readFileSync(file, "utf8").replace('end("not found")', 'end("new code")'));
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

// tailscale serve puts the page on the tailnet; the server itself is never on a public or tailnet address.
test("binds 127.0.0.1 only, and marks its answers as guided-review's", async (t) => {
  const port = await freePort();
  const child = spawn(process.execPath, [serve, String(port)]);
  t.after(() => child.kill());
  assert.equal(await firstLine(child), `http://127.0.0.1:${port}/`);
  const res = await fetch(`http://127.0.0.1:${port}/`);
  assert.equal(res.headers.get("x-guided-review"), "1");
});

test("a taken port stops the server with one plain line naming it", async (t) => {
  const taken = createServer().listen(0, "127.0.0.1");
  await new Promise((r) => taken.once("listening", r));
  t.after(() => taken.close());
  const { port } = taken.address();
  const child = spawn(process.execPath, [serve, String(port)]);
  let err = "";
  child.stderr.on("data", (d) => (err += d));
  const code = await new Promise((r) => child.once("exit", r));
  assert.equal(code, 1);
  assert.equal(err.trim(), `Port ${port} is taken, so guided-review can't start.`);
});

const review = {
  mode: "pr",
  slug: "acme-app-pr-7",
  round: 2,
  pr: { title: "Add export", url: "https://github.com/acme/app/pull/7", head: "feat/7-export", base: "main", sha: "abc123" },
  repo: "/src/app",
  commands: "npm test",
  findings: [
    { id: "F1", sev: "blocking", where: "src/export.js:12", defect: "Crashes on an empty list.", scenario: "export([]) throws.", fix: "Return early.", test: "export([]) returns []." },
    { id: "F2", sev: "nit", where: "src/util.js:40", defect: "Stale comment.", scenario: "A reader trusts it.", fix: "Delete it.", test: "" },
    { id: "F3", sev: "should-fix", where: "src/export.js:3", defect: "Dismissed one.", scenario: "x", fix: "y", test: "" },
  ],
  questions: [{ id: "Q1", text: "Keep the CSV header?" }],
};

// The diff covers src/export.js lines 8-14 on the new side; src/util.js:40 is not in it.
const compare = { files: [{ filename: "src/export.js", patch: "@@ -8,3 +8,7 @@ function a() {\n line8\n-old9\n+new9\n+new10\n line10\n+new12\n+new13\n line14" }] };

async function listen(gh, pages = async () => []) {
  const reviews = mkdtempSync(join(tmpdir(), "guided-review-"));
  writeFileSync(join(reviews, `${review.slug}.json`), JSON.stringify(review));
  writeFileSync(join(reviews, `${review.slug}.html`), "<!doctype html>");
  const server = reviewServer({ reviews, gh, pages });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${server.address().port}`;
  return { base, close: () => new Promise((r) => server.close(r)) };
}

function stubGh() {
  const calls = [];
  const gh = async (args, input) => {
    calls.push({ args, input: input && JSON.parse(input) });
    if (args[1].includes("/compare/")) return JSON.stringify(compare);
    return JSON.stringify({ id: 99, html_url: "https://github.com/acme/app/pull/7#pullrequestreview-99" });
  };
  return { gh, calls };
}

const choices = {
  sha: "abc123",
  findings: [
    { id: "F1", note: "Also cover null." },
    { id: "F2", note: "" },
  ],
  answers: [{ id: "Q1", answer: "Yes, keep it." }],
  overall: "Thanks.",
};

// The page's own fetch sends its Origin; a request without one is not from the page.
const post = (base, body, headers = {}) =>
  fetch(`${base}/${review.slug}/review`, { method: "POST", headers: { "content-type": "application/json", origin: base, ...headers }, body: JSON.stringify(body) });

test("Post review sends one /fix review: inline comments in the diff, the rest in the body", async (t) => {
  const { gh, calls } = stubGh();
  const s = await listen(gh);
  t.after(s.close);
  const res = await post(s.base, choices);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { url: "https://github.com/acme/app/pull/7#pullrequestreview-99" });

  assert.deepEqual(calls[0].args, ["api", "repos/acme/app/compare/main...abc123"]);
  const posts = calls.filter((c) => c.args.includes("POST"));
  assert.equal(posts.length, 1);
  assert.deepEqual(posts[0].args, ["api", "repos/acme/app/pulls/7/reviews", "--method", "POST", "--input", "-"]);

  const payload = posts[0].input;
  assert.equal(payload.event, "COMMENT");
  assert.equal(payload.commit_id, "abc123");
  assert.match(payload.body, /^\/fix — review round 2\n/);

  assert.equal(payload.comments.length, 1);
  const [inline] = payload.comments;
  assert.equal(inline.path, "src/export.js");
  assert.equal(inline.line, 12);
  assert.equal(inline.side, "RIGHT");
  assert.match(inline.body, /F1 · blocking/);
  assert.match(inline.body, /Crashes on an empty list\./);
  assert.match(inline.body, /Reviewer note \(takes priority\): Also cover null\./);

  // F2's line is outside the diff, so it rides in the body and the post cannot fail with 422.
  assert.match(payload.body, /F2 · nit · src\/util\.js:40/);
  assert.match(payload.body, /Stale comment\./);
  assert.match(payload.body, /Q1 · Keep the CSV header\?\n\s*Answer: Yes, keep it\./);
  assert.match(payload.body, /Thanks\./);
  assert.doesNotMatch(JSON.stringify(payload), /Dismissed one/);
});

test("Post review refuses a page built for another head commit, before calling gh", async (t) => {
  const { gh, calls } = stubGh();
  const s = await listen(gh);
  t.after(s.close);
  const res = await post(s.base, { ...choices, sha: "old999" });
  assert.equal(res.status, 409);
  assert.equal(calls.length, 0);
});

test("Post review refuses nothing approved, unknown findings, and cross-site requests", async (t) => {
  const { gh, calls } = stubGh();
  const s = await listen(gh);
  t.after(s.close);
  assert.equal((await post(s.base, { ...choices, findings: [] })).status, 400);
  assert.equal((await post(s.base, { ...choices, findings: [{ id: "F9", note: "" }] })).status, 400);
  assert.equal((await post(s.base, choices, { origin: "https://evil.example" })).status, 403);
  const form = await fetch(`${s.base}/${review.slug}/review`, { method: "POST", headers: { "content-type": "text/plain", origin: s.base }, body: JSON.stringify(choices) });
  assert.equal(form.status, 415);
  assert.equal(calls.length, 0);
});

// A tailnet device with curl sends no Origin, and a DNS-rebinding page sends its own name as Host and Origin.
test("Post review refuses a request without an Origin, or for a host other than the bound address", async (t) => {
  const { gh, calls } = stubGh();
  const s = await listen(gh);
  t.after(s.close);
  const noOrigin = await fetch(`${s.base}/${review.slug}/review`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(choices) });
  assert.equal(noOrigin.status, 403);
  const port = new URL(s.base).port;
  const rebound = await new Promise((done, fail) => {
    const req = http.request(`${s.base}/${review.slug}/review`, { method: "POST", headers: { host: `evil.example:${port}`, origin: `http://evil.example:${port}`, "content-type": "application/json" } }, (res) => done(res.statusCode));
    req.on("error", fail);
    req.end(JSON.stringify(choices));
  });
  assert.equal(rebound, 403);
  assert.equal(calls.length, 0);
});

// tailscale serve passes the tailnet name through as Host, and the page's Origin is its HTTPS address.
const raw = (base, { method = "GET", path = "/", headers = {}, body } = {}) =>
  new Promise((done, fail) => {
    const req = http.request(`${base}${path}`, { method, headers }, (res) => (res.resume(), done(res.statusCode)));
    req.on("error", fail);
    req.end(body);
  });

test("Post review works from the page's tailnet address, and only with that address as its Origin", async (t) => {
  const { gh, calls } = stubGh();
  const s = await listen(gh);
  t.after(s.close);
  const host = "box.tail1.ts.net:8475";
  const send = (origin) => raw(s.base, { method: "POST", path: `/${review.slug}/review`, headers: { host, origin, "content-type": "application/json" }, body: JSON.stringify(choices) });
  assert.equal(await send(`http://${host}`), 403);
  assert.equal(await send("https://other.tail1.ts.net:8475"), 403);
  assert.equal(calls.length, 0);
  assert.equal(await send(`https://${host}`), 200);
});

test("pages answer only this machine's and the tailnet's names, against DNS rebinding", async (t) => {
  const s = await listen(stubGh().gh);
  t.after(s.close);
  const port = new URL(s.base).port;
  for (const host of ["evil.example", `evil.example:${port}`, "127.0.0.1.evil.example", "ts.net.evil.example"])
    assert.equal(await raw(s.base, { path: `/${review.slug}.html`, headers: { host } }), 403, host);
  for (const host of [`127.0.0.1:${port}`, `localhost:${port}`, "box.tail1.ts.net:8475"])
    assert.equal(await raw(s.base, { path: `/${review.slug}.html`, headers: { host } }), 200, host);
});

test("the inbox carries the shared header, with a tab for each other page that runs, and every review", async (t) => {
  const asked = [];
  const pages = async (host) => (asked.push(host), [{ name: "Factory", href: "http://127.0.0.1:18477/" }]);
  const s = await listen(stubGh().gh, pages);
  t.after(s.close);
  const html = await (await fetch(`${s.base}/`)).text();
  assert.match(html, /<header class="fy-top">/);
  assert.match(html, /<a class="fy-tab" href="\/" aria-current="page" data-tab="reviews">/);
  assert.match(html, /<a class="fy-tab" href="http:\/\/127\.0\.0\.1:18477\/" data-tab="board">/);
  assert.match(html, /<symbol id="i-inbox"/);
  assert.match(html, /"slug":"acme-app-pr-7"/);
  assert.deepEqual(asked, [new URL(s.base).host]);
  const alone = await listen(stubGh().gh);
  t.after(alone.close);
  assert.doesNotMatch(await (await fetch(`${alone.base}/`)).text(), /data-tab="board"/);
});

test("the inbox groups by what it keeps in this browser, and links each review at /#<slug>", async () => {
  const html = readFileSync(join(skill, "inbox.html"), "utf8");
  for (const group of ["Needs you", "Re-review ready", "Ready to post", "Fixing", "Done"]) assert.ok(html.includes(`"${group}"`), group);
  assert.match(html, /localStorage\.getItem\(r\.store\)/, "choices come from the key the review page saves to");
  assert.match(html, /href="#\$\{esc\(r\.slug\)\}"/);
  assert.match(html, /addEventListener\("storage"/, "a choice in the open review regroups the list");
  assert.match(html, /fetch\("\/reviews\.json"/, "the list updates itself");
  assert.match(html, /\.gr-inbox\[data-pane="list"\] \.gr-detail, \.gr-inbox\[data-pane="detail"\] \.gr-list \{ display: none; \}/, "a phone shows one pane at a time");
});

test("/reviews.json lists each review with the keys its choices are saved under", async (t) => {
  const s = await listen(stubGh().gh);
  t.after(s.close);
  const res = await fetch(`${s.base}/reviews.json`);
  assert.match(res.headers.get("content-type"), /application\/json/);
  const [r] = await res.json();
  assert.equal(r.slug, "acme-app-pr-7");
  assert.equal(r.ref, "app#7");
  assert.equal(r.repo, "app");
  assert.equal(r.sha, "abc123");
  assert.equal(r.store, "guided-review:https://github.com/acme/app/pull/7");
  assert.deepEqual(r.findings[0], { key: "src/export.js:12\nCrashes on an empty list.", sev: "blocking" });
});

test("a review renders from its JSON under the header, and alone inside the inbox", async (t) => {
  const s = await listen(stubGh().gh, async () => [{ name: "Factory", href: "http://127.0.0.1:18477/" }]);
  t.after(s.close);
  const page = await (await fetch(`${s.base}/${review.slug}.html`)).text();
  assert.match(page, /<header class="fy-top">[\s\S]*data-tab="board"/);
  assert.match(page, /"title":"Add export"/);
  assert.match(page, /<symbol id="i-check"/);
  const embed = await (await fetch(`${s.base}/${review.slug}.html?embed=1`)).text();
  assert.doesNotMatch(embed, /<header class="fy-top">/);
  assert.match(embed, /"title":"Add export"/);
  assert.equal((await fetch(`${s.base}/nobody-pr-1.html`)).status, 404);
});

test("the review page has a two-way toggle per finding, counts in a sticky top bar, and the actions at the end", () => {
  const html = readFileSync(join(skill, "template.html"), "utf8");
  assert.match(html, /\.gr-decide button\[aria-pressed="true"\]\.a/);
  assert.match(html, /<div class="gr-stat">[\s\S]*?id="count"[\s\S]*?<div class="gr-progress" id="progress" aria-hidden="true">/);
  assert.match(html, /\.gr-stat \{ position: sticky; top: 0;/);
  assert.doesNotMatch(html, /position: sticky; bottom/, "nothing sticks to the bottom");
  assert.match(html, /<div class="gr-finish">[\s\S]*?id="copy"[\s\S]*?id="post"/);
  const phone = /@media \(max-width: 819\.98px\) \{([^@]*)\n\}/.exec(html)?.[1] ?? "";
  assert.match(phone, /\.gr-acts \.fy-btn \{ flex: 1;/, "action buttons share the width");
  assert.match(phone, /\.gr-embed \.gr-stat \{ display: none; \}/, "in the inbox the counts move to its back bar");
  const inbox = readFileSync(join(skill, "inbox.html"), "utf8");
  assert.match(inbox, /<div class="gr-dbar"><a class="gr-back"[\s\S]*?<span class="gr-dsum" id="dcount"/);
  assert.match(phone, /\.gr-decide button \{ flex: 1;/);
  assert.match(html, /\.gr pre\.shape \{ white-space: pre;/, "code scrolls inside its card");
});

test("JSON in a page can't close its script block", async () => {
  const { reviewPage } = await import("./render.mjs");
  const html = reviewPage({ ...review, pr: { ...review.pr, title: "</script><script>alert(1)</script>" } });
  assert.doesNotMatch(html, /<\/script><script>alert/);
  assert.match(html, /\u003c\/script>/);
});

test("Post review is the only non-GET route", async (t) => {
  const { gh, calls } = stubGh();
  const s = await listen(gh);
  t.after(s.close);
  assert.equal((await fetch(`${s.base}/${review.slug}.html`)).status, 200);
  assert.equal((await fetch(`${s.base}/${review.slug}.html`, { method: "POST" })).status, 404);
  assert.equal((await fetch(`${s.base}/${review.slug}/review`, { method: "PUT" })).status, 404);
  assert.equal((await fetch(`${s.base}/${review.slug}/review`)).status, 404);
  assert.equal(calls.length, 0);
});

// The pages' scripts are never run by these tests, so at least make sure they parse.
test("the review page's and the inbox's scripts parse", async () => {
  const { Script } = await import("node:vm");
  for (const file of ["template.html", "inbox.html"]) {
    const html = readFileSync(join(dirname(fileURLToPath(import.meta.url)), file), "utf8");
    for (const [, js] of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) assert.doesNotThrow(() => new Script(js), file);
  }
});
