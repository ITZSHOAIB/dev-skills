import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import http from "node:http";
import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { reviewServer } from "./serve.mjs";

const exe = "C:\\Program Files\\Tailscale\\tailscale.exe";
const serve = join(dirname(fileURLToPath(import.meta.url)), "serve.mjs");

// Orca sessions on Windows often start without Tailscale on PATH; review links must still be tailnet URLs.
test("binds the tailnet address when tailscale is not on PATH", { skip: process.platform !== "win32" || !existsSync(exe) }, async () => {
  const env = { ...process.env, PATH: dirname(process.execPath), Path: dirname(process.execPath) };
  const child = spawn(process.execPath, [serve, "0"], { env });
  const line = await new Promise((resolve) => child.stdout.once("data", (d) => resolve(String(d))));
  child.kill();
  assert.doesNotMatch(line, /127\.0\.0\.1/);
  assert.match(line, /^http:\/\/100\./);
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

async function listen(gh) {
  const reviews = mkdtempSync(join(tmpdir(), "guided-review-"));
  writeFileSync(join(reviews, `${review.slug}.json`), JSON.stringify(review));
  writeFileSync(join(reviews, `${review.slug}.html`), "<!doctype html>");
  const server = reviewServer({ reviews, gh });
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
