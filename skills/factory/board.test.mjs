import { test } from "node:test";
import assert from "node:assert/strict";
import { board, render } from "./board.mjs";

const pr = (over = {}) => ({
  number: 7, state: "draft", title: "feat: thing", url: "https://github.com/me/app/pull/7",
  checksSummary: { state: "success", total: 3, passed: 3, failed: 0, pending: 0 }, ...over,
});
const wt = (over = {}) => ({
  repo: "app", displayName: "app-12", branch: "refs/heads/feat/12-thing", isArchived: false,
  linkedIssue: null, linkedPR: null, agents: [], ...over,
});
const agent = (over = {}) => ({ state: "working", prompt: "/ship #12", taskTitle: null, lastAssistantMessage: "Building.", ...over });

test("an agent waiting on input goes to Reply", () => {
  const b = board({ worktrees: [wt({ agents: [agent({ state: "waiting" }), agent({ state: "blocked" })] })] });
  assert.equal(b.reply.length, 2);
  assert.equal(b.reply[0].repo, "app");
  assert.equal(b.reply[0].worktree, "app-12");
});

test("a waiting agent's question is the headline, and its task comes second", () => {
  const b = board({ worktrees: [wt({ agents: [agent({ state: "waiting", taskTitle: "app#12", lastAssistantMessage: "Run the migration on staging?" })] })] });
  assert.equal(b.reply[0].title, "Run the migration on staging?");
  assert.equal(b.reply[0].task, "app#12");
});

test("a waiting agent with nothing said yet is headed by its task", () => {
  const b = board({ worktrees: [wt({ agents: [agent({ state: "blocked", taskTitle: "app#12", lastAssistantMessage: "" })] })] });
  assert.equal(b.reply[0].title, "app#12");
});

test("a working agent goes to Working with its task, last message and PR checks", () => {
  const b = board({ worktrees: [wt({ linkedPR: pr({ state: "open", checksSummary: { state: "pending", total: 3, passed: 1, failed: 0, pending: 2 } }), agents: [agent({ taskTitle: "app#12" })] })] });
  assert.equal(b.working.length, 1);
  assert.equal(b.working[0].title, "app#12");
  assert.equal(b.working[0].message, "Building.");
  assert.equal(b.working[0].pr.checks, "1 of 3 passed, 2 pending");
  assert.equal(b.reply.length + b.review.length, 0);
});

test("the task falls back to the prompt when there is no title", () => {
  const b = board({ worktrees: [wt({ agents: [agent()] })] });
  assert.equal(b.working[0].title, "/ship #12");
});

test("a draft PR with every check passed goes to Review, not Reply", () => {
  const b = board({ worktrees: [wt({ linkedPR: pr(), lastActivityAt: 5000 })] });
  assert.deepEqual(b.review.map((c) => c.kind), ["draft-ready"]);
  assert.equal(b.review[0].since, 5000);
  assert.equal(b.reply.length, 0);
});

test("a draft PR with checks still pending or failing is not ready for review", () => {
  const pending = pr({ checksSummary: { state: "pending", total: 3, passed: 2, failed: 0, pending: 1 } });
  const failed = pr({ checksSummary: { state: "failure", total: 3, passed: 2, failed: 1, pending: 0 } });
  const none = pr({ checksSummary: null });
  for (const p of [pending, failed, none]) assert.equal(board({ worktrees: [wt({ linkedPR: p })] }).review.length, 0);
});

test("a merged or closed PR goes to Tidy, once per worktree, newest first", () => {
  const b = board({ worktrees: [
    wt({ linkedPR: pr({ state: "merged" }), agents: [agent({ state: "done" })], lastActivityAt: 1000 }),
    wt({ displayName: "b", linkedPR: pr({ state: "closed" }), lastActivityAt: 2000 }),
  ] });
  assert.deepEqual(b.tidy.map((c) => c.worktree), ["b", "app-12"]);
});

test("archived worktrees are left out", () => {
  const b = board({ worktrees: [wt({ isArchived: true, agents: [agent()] })] });
  assert.equal(b.working.length, 0);
});

test("an unanswered worker question goes to Reply, placed in the worktree whose agent runs that task", () => {
  const worktrees = [wt({ agents: [agent({ taskTitle: "app#12", prompt: "You are working inside Orca. Your task ID is: task_abc === TASK ===" })] })];
  const inbox = [
    { id: "m1", type: "question", handled: false, body: "Local or cloud?", payload: { taskId: "task_abc" } },
    { id: "m2", type: "question", handled: true, body: "Old one", payload: { taskId: "task_abc" } },
    { id: "m3", type: "worker_done", handled: false, body: "Done", payload: { taskId: "task_abc" } },
  ];
  const q = board({ worktrees, inbox }).reply.filter((c) => c.kind === "question");
  assert.equal(q.length, 1);
  assert.equal(q[0].title, "Local or cloud?");
  assert.equal(q[0].task, "app#12");
  assert.equal(q[0].worktree, "app-12");
  assert.equal(q[0].taskId, "task_abc");
});

test("a worker question carries when it was asked", () => {
  const inbox = [
    { type: "question", handled: false, body: "Iso?", createdAt: "1970-01-01T00:00:05Z" },
    { type: "question", handled: false, body: "Ms?", createdAt: 7000 },
  ];
  assert.deepEqual(board({ inbox }).reply.map((c) => [c.title, c.since]), [["Iso?", 5000], ["Ms?", 7000]]);
});

test("a waiting hands-free question goes to Reply with when it was asked", () => {
  const b = board({ worktrees: [], handsFree: { question: "Ship it?", from: "ship #42", since: 3000 } });
  assert.equal(b.reply[0].kind, "hands-free");
  assert.equal(b.reply[0].title, "Ship it?");
  assert.equal(b.reply[0].since, 3000);
  assert.equal(b.reply[0].repo, "Hands-free");
  assert.equal(b.reply[0].worktree, "ship #42");
});

test("a hands-free question lands in the repo whose worktree it names", () => {
  const worktrees = [wt(), wt({ repo: "site", displayName: "site-4", branch: "feat/4-blog", linkedPR: pr({ state: "open", url: "https://github.com/me/site/pull/5" }) })];
  const byName = board({ worktrees, handsFree: { question: "Ok?", from: "site-4" } }).reply[0];
  assert.deepEqual([byName.repo, byName.worktree, byName.pr.number], ["site", "site-4", 7]);
  const byIssue = board({ worktrees, handsFree: { question: "Ok?", from: "ship site#4" } }).reply[0];
  assert.deepEqual([byIssue.repo, byIssue.worktree], ["site", "site-4"]);
  const bare = board({ worktrees, handsFree: { question: "Ok?", from: "ship #12" } }).reply[0];
  assert.deepEqual([bare.repo, bare.worktree], ["app", "app-12"]);
  assert.equal(bare.task, "ship #12");
});

test("a hands-free question that could be several worktrees stays unplaced", () => {
  const worktrees = [wt(), wt({ repo: "site", displayName: "site-12", branch: "feat/12-x" })];
  assert.equal(board({ worktrees, handsFree: { question: "Ok?", from: "ship #12" } }).reply[0].repo, "Hands-free");
});

test("Reply puts whatever has waited longest first, and undated items last", () => {
  const worktrees = [wt({ agents: [
    agent({ state: "waiting", lastAssistantMessage: "newer", stateStartedAt: 2000 }),
    agent({ state: "blocked", lastAssistantMessage: "older", stateStartedAt: 1000 }),
  ] })];
  const b = board({ worktrees, handsFree: { question: "undated", from: "" }, inbox: [{ type: "question", handled: false, body: "oldest", createdAt: 500 }] });
  assert.deepEqual(b.reply.map((c) => c.title), ["oldest", "older", "newer", "undated"]);
});

test("Working puts failed checks first", () => {
  const failing = pr({ state: "open", checksSummary: { total: 2, passed: 1, failed: 1, pending: 0 } });
  const b = board({ worktrees: [
    wt({ displayName: "ok", agents: [agent({ stateStartedAt: 1000 })] }),
    wt({ displayName: "bad", linkedPR: failing, agents: [agent({ stateStartedAt: 2000 })] }),
  ] });
  assert.deepEqual(b.working.map((c) => c.worktree), ["bad", "ok"]);
});

test("the issue link comes from the linked issue, else from the branch number", () => {
  const linked = board({ worktrees: [wt({ linkedPR: pr(), linkedIssue: { number: 3, url: "https://github.com/me/app/issues/3" } })] });
  assert.equal(linked.review[0].issue.url, "https://github.com/me/app/issues/3");
  const branch = board({ worktrees: [wt({ linkedPR: pr() })] });
  assert.deepEqual(branch.review[0].issue, { number: 12, url: "https://github.com/me/app/issues/12" });
});

test("a card links its guided-review page when one exists", () => {
  const reviewPage = (url) => (url === "https://github.com/me/app/pull/7" ? "https://box.tail1.ts.net:8475/me-app-pr-7.html" : null);
  const b = board({ worktrees: [wt({ linkedPR: pr() })], reviewPage });
  assert.equal(b.review[0].review, "https://box.tail1.ts.net:8475/me-app-pr-7.html");
});

test("cards carry their state, when it began, the PR's check counts and a stable key", () => {
  const b = board({ worktrees: [wt({ linkedPR: pr({ state: "open" }), agents: [agent({ stateStartedAt: 1000, paneKey: "p1" })] })] });
  const c = b.working[0];
  assert.equal(c.status, "Working");
  assert.equal(c.since, 1000);
  assert.deepEqual(c.pr.sum, { total: 3, passed: 3, failed: 0, pending: 0 });
  assert.equal(c.key, board({ worktrees: [wt({ linkedPR: pr({ state: "open" }), agents: [agent({ stateStartedAt: 9, paneKey: "p1" })] })] }).working[0].key);
});

const epic = (over = {}) => ({
  number: 5, title: "Epic: payoff", url: "https://github.com/me/app/issues/5", repository: { name: "app", nameWithOwner: "me/app" },
  labels: [{ name: "epic" }], updatedAt: "1970-01-01T00:00:02Z", body: "## Slices\n- [x] **One**\n- [x] **Two**\n- [ ] **Three**\n- [ ] **Four**\n", ...over,
});
const dueOf = (epics, prs = []) => board({ epics: { issues: epics, prs } }).reply.filter((c) => c.kind === "epic");

test("an epic with an unticked slice and nothing in flight gets a card naming its next slice", () => {
  const [c] = dueOf([epic()]);
  assert.equal(c.lane, "reply");
  assert.equal(c.title, "Slice 3 of #5 is next: shape it, or label it if shaped");
  assert.equal(c.repo, "app");
  assert.deepEqual(c.issue, { number: 5, url: "https://github.com/me/app/issues/5" });
  assert.equal(c.since, null);
});

test("an epic card neither jumps the wait order nor sets the lead's longest wait", () => {
  const now = 3 * 86400000;
  const b = board({ now, epics: { issues: [epic()], prs: [] }, worktrees: [wt({ agents: [agent({ state: "blocked", stateStartedAt: now - 10 * 60000 })] })] });
  assert.deepEqual(b.reply.map((c) => c.kind), ["agent", "epic"]);
  assert.match(render(b, { now }), /class="fy-lead"[\s\S]*longest 10 min/);
});

test("an epic labelled ready-for-agent or agent-building gets no card", () => {
  for (const name of ["agent-building", "ready-for-agent"]) assert.equal(dueOf([epic({ labels: [{ name: "epic" }, { name }] })]).length, 0, name);
});

test("an epic with an open Part of #<epic> PR in the same repo gets no card", () => {
  const pr = (repo, body) => ({ number: 9, body, repository: { name: repo.split("/")[1], nameWithOwner: repo } });
  assert.equal(dueOf([epic()], [pr("me/app", "Part of #5\n\n## Summary")]).length, 0);
  assert.equal(dueOf([epic()], [pr("me/site", "Part of #5")]).length, 1, "another repo's #5");
  assert.equal(dueOf([epic()], [pr("me/app", "Part of #52")]).length, 1, "a different epic");
});

test("an epic with every slice ticked, or no slices, gets no card", () => {
  assert.equal(dueOf([epic({ body: "- [x] One\n- [X] Two" }), epic({ number: 6, body: "## Outcome\nNo list." })]).length, 0);
});

test("a working agent idle for 60 minutes or more is stale, and stale agents come first", () => {
  const now = 100 * 60000;
  const b = board({ now, worktrees: [
    wt({ displayName: "fresh", agents: [agent({ stateStartedAt: 0, updatedAt: now - 59 * 60000 })] }),
    wt({ displayName: "stuck", agents: [agent({ stateStartedAt: 1, updatedAt: now - 61 * 60000 })] }),
  ] });
  assert.deepEqual(b.working.map((c) => [c.worktree, c.stale]), [["stuck", true], ["fresh", false]]);
  assert.equal(b.working[0].status, "Stale");
});

// Rendering

const busy = () => board({
  worktrees: [
    wt({ linkedPR: pr(), lastActivityAt: 0 }),
    wt({ repo: "site", displayName: "site-3", branch: "feat/3-x", agents: [agent({ state: "waiting", lastAssistantMessage: "Go ahead?", stateStartedAt: 0 })] }),
    wt({ displayName: "w2", agents: [agent({ stateStartedAt: 0 })] }),
  ],
  handsFree: { question: "Ship it?", from: "ship #42", since: 0 },
});

test("render leads with how many wait on you and the longest wait", () => {
  const html = render(busy(), { now: 75 * 60000 });
  assert.match(html, /class="fy-lead"[\s\S]*2 waiting on you[\s\S]*longest 1 h/);
});

test("render leads with reviews when no one is waiting, and says when nothing needs you", () => {
  assert.match(render(board({ worktrees: [wt({ linkedPR: pr() })] })), /class="fy-lead"[\s\S]*1 ready for review/);
  assert.match(render(board({ worktrees: [wt({ agents: [agent()] })] })), /class="fy-lead"[\s\S]*Nothing needs you/);
});

test("render has the four lifecycle columns, each with a heading and its count", () => {
  const html = render(busy(), { now: 0 });
  for (const [h, n] of [["Waiting on you", 2], ["Ready for review", 1], ["Working", 1], ["Done, tidy up", 0]]) {
    assert.match(html, new RegExp(`<h2[^>]*>[\\s\\S]{0,120}${h}[\\s\\S]{0,60}class="fy-n">${n}<`), h);
  }
});

test("render gives a phone a tab per column with its count", () => {
  const html = render(busy(), { now: 0 });
  assert.equal((html.match(/class="fy-tab[ "]/g) ?? []).length, 4);
  assert.match(html, /data-lane="reply"[^>]*>[\s\S]*?<b>[\s\S]*?2<\/b>Reply/);
});

test("an empty column says so", () => {
  const html = render(board({}));
  for (const t of ["No one is waiting on you", "Nothing to review", "No agent is working", "Nothing to tidy"]) assert.match(html, new RegExp(t));
  assert.match(html, /All clear/);
});

test("each card opens a detail with one action that only links or copies", () => {
  const inbox = [{ type: "question", handled: false, body: "Which?", payload: { taskId: "task_q" } }];
  const b = board({ worktrees: [
    wt({ linkedPR: pr() }),
    wt({ displayName: "wt-wait", agents: [agent({ state: "waiting" })] }),
    wt({ displayName: "wt-tidy", linkedPR: pr({ state: "merged", number: 9, url: "https://github.com/me/app/pull/9" }) }),
  ], inbox, reviewPage: () => "https://h.t.ts.net:8475/r.html" });
  const html = render(b, { now: 0 });
  assert.match(html, /<button[^>]*class="fy-card"[^>]*data-key="/);
  assert.match(html, /<template[^>]*data-detail=/);
  assert.match(html, /class="fy-btn primary" href="https:\/\/h\.t\.ts\.net:8475\/r\.html">Open guided review/);
  assert.match(html, /data-copy="task_q"[^>]*>Copy task ID/);
  assert.match(html, /data-copy="wt-wait"[^>]*>Copy worktree name/);
  assert.match(html, /href="https:\/\/github.com\/me\/app\/pull\/9">Open PR #9/);
  assert.doesNotMatch(html, /<form|method="post"/i);
});

test("render escapes what agents wrote and links PR, issue and review", () => {
  const b = board({ worktrees: [wt({ linkedPR: pr({ state: "open" }), agents: [agent({ lastAssistantMessage: "<script>x</script>" })] })], reviewPage: () => "https://h.t.ts.net:8475/r.html" });
  const html = render(b);
  assert.doesNotMatch(html, /<script>x/);
  assert.match(html, /&#60;script&#62;x/);
  assert.match(html, /href="https:\/\/github.com\/me\/app\/pull\/7"/);
  assert.match(html, /href="https:\/\/github.com\/me\/app\/issues\/12"/);
  assert.match(html, /href="https:\/\/h\.t\.ts\.net:8475\/r\.html"/);
});

test("render draws the checks to scale and says them in words", () => {
  const b = board({ worktrees: [wt({ linkedPR: pr({ state: "open", checksSummary: { state: "pending", total: 4, passed: 2, failed: 1, pending: 1 } }), agents: [agent()] })] });
  const html = render(b, { now: 0 });
  assert.match(html, /2 of 4 passed, 1 failed, 1 pending/);
  assert.match(html, /class="fy-seg pass" style="flex-grow:2"/);
});

test("render says how long an item has waited", () => {
  const b = board({ worktrees: [wt({ agents: [agent({ state: "waiting", stateStartedAt: 0 })] })] });
  assert.match(render(b, { now: 14 * 60000 }), /14m/);
});

test("render filters to one repo, keeping a chip per repo with a dot where someone waits", () => {
  const html = render(busy(), { now: 0, repo: "site" });
  assert.match(html, /<a class="fy-chip" href="\?"[^>]*>All repos <b>4<\/b>/);
  assert.match(html, /<a class="fy-chip" href="\?repo=site" aria-current="true">[\s\S]*?fy-dot reply[\s\S]*?site <b>1<\/b>/);
  assert.match(html, /Go ahead\?/);
  assert.doesNotMatch(html, /Ship it\?/);
});

test("render shows a due epic's card with a link to the epic", () => {
  const html = render(board({ epics: { issues: [epic()], prs: [] } }), { now: 0 });
  assert.match(html, /Slice 3 of #5 is next/);
  assert.match(html, /class="fy-btn primary" href="https:\/\/github.com\/me\/app\/issues\/5">Open epic #5/);
});

test("render tags a stale agent in words, not colour alone", () => {
  const now = 100 * 60000;
  const html = render(board({ now, worktrees: [wt({ agents: [agent({ updatedAt: 0 })] })] }), { now });
  assert.match(html, /class="fy-card"[\s\S]*?<span class="fy-stale">Stale<\/span>/);
  assert.match(html, /Working · Stale/);
  assert.match(html, /no activity for 1 h/);
});
