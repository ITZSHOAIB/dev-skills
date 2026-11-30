import { test } from "node:test";
import assert from "node:assert/strict";
import { board, render, header, waiting, STYLES } from "./board.mjs";
import { SPRITE } from "./icons.mjs";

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
  assert.match(render(b, { now }), /class="fy-stat wait"[\s\S]*longest 10 min/);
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

test("the summary row counts each lane, and the waiting count says the longest wait in amber", () => {
  const html = render(busy(), { now: 75 * 60000 });
  // Each tile is the same shape: the label on top, then the number, with the longest wait beside it on the same line.
  const stats = [...html.matchAll(/<div class="fy-stat( wait)?"><span><svg[\s\S]*?<\/svg>([^<]+)<\/span><p><b>(\d+)<\/b>/g)].map((m) => [m[2], Number(m[3]), !!m[1]]);
  assert.deepEqual(stats, [["Wait on you", 2, true], ["Ready for review", 1, false], ["Working", 1, false], ["Done, tidy up", 0, false]]);
  assert.match(html, /class="fy-stat wait"><span>[\s\S]*?<\/span><p><b>2<\/b><small>longest 1 h<\/small><\/p><\/div>/);
  assert.match(render(board({}), { now: 0 }), /<div class="fy-stat"><span>[\s\S]*?Wait on you<\/span><p><b>0<\/b><\/p>/, "no amber at zero");
  assert.match(STYLES, /\.fy-stat p \{ display: flex; align-items: baseline;/, "number and wait share a baseline");
});

test("render has the four lifecycle lanes, each with an icon, a heading and its count", () => {
  const html = render(busy(), { now: 0 });
  for (const [icon, h, n] of [["hand", "Waiting on you", 2], ["eye", "Ready for review", 1], ["hammer", "Working", 1], ["circle-check", "Done, tidy up", 0]]) {
    assert.match(html, new RegExp(`<h2[^>]*><svg class="ic"[^>]*><use href="#i-${icon}"/></svg>${h} <span class="fy-n">${n}<`), h);
  }
});

test("lanes are 4 across from 1040px, 2 down to 720px, and below that one at a time under lane tabs", () => {
  const html = render(busy(), { now: 0 });
  assert.match(html, /<div class="fy-lanes">/);
  assert.match(STYLES, /\.fy-lanes \{[^}]*grid-template-columns: repeat\(4, minmax\(0, 1fr\)\)/);
  assert.match(STYLES, /@media \(max-width: 1039\.98px\) \{ \.fy-lanes \{ grid-template-columns: repeat\(2, minmax\(0, 1fr\)\)/);
  const phone = /@media \(max-width: 719\.98px\) \{([^@]*)\n\}/.exec(STYLES)?.[1] ?? "";
  assert.match(phone, /\.fy-lanes \{ display: flex;[^}]*overflow-x: auto;[^}]*scroll-snap-type: x mandatory/, "a swipe track");
  assert.match(phone, /\.fy-lane \{ flex: 0 0 100%; scroll-snap-align: start/, "one lane fills it");
  assert.match(phone, /\.fy-ltabs \{ display: grid/, "the lane tabs show");
  assert.match(phone, /\.fy-stats \{ display: none/, "the tabs carry the counts the summary row showed");
  assert.match(STYLES, /\.fy-ltabs \{ display: none/, "no lane tabs on wider screens");
});

test("the lane tabs say each lane's count and open on the first lane with cards", () => {
  const tabs = (html) => [...html.matchAll(/<button type="button" class="fy-ltab (\w+)( zero)?" data-lane="(\w+)" aria-pressed="(true|false)" aria-controls="fy-c-(\w+)"><b>(\d+)<\/b>(\w+)<\/button>/g)]
    .map((m) => [m[3], Number(m[6]), m[7], m[4] === "true"]);
  assert.match(render(busy(), { now: 0 }), /<nav class="fy-ltabs" aria-label="Lanes">/);
  assert.deepEqual(tabs(render(busy(), { now: 0 })), [["reply", 2, "Reply", true], ["review", 1, "Review", false], ["working", 1, "Working", false], ["tidy", 0, "Tidy", false]]);
  const quiet = board({ worktrees: [wt({ displayName: "w2", agents: [agent({ stateStartedAt: 0 })] })] });
  assert.deepEqual(tabs(render(quiet, { now: 0 })).map(([k, , , on]) => [k, on]), [["reply", false], ["review", false], ["working", true], ["tidy", false]]);
});

test("a card's meta stays on one line, the worktree name truncating", () => {
  assert.match(STYLES, /\.fy-meta \{[^}]*flex-wrap: nowrap/);
  assert.match(STYLES, /\.fy-meta > span \{[^}]*flex: none/);
  assert.match(STYLES, /\.fy-meta > span:first-child \{[^}]*flex: 0 1 auto/);
});

test("each card's status is a pill with an icon and a word, in the status palette", () => {
  const inbox = [{ type: "question", handled: false, body: "Which?", payload: {} }];
  const b = board({ worktrees: [
    wt({ displayName: "a", agents: [agent({ state: "waiting" }), agent({ state: "blocked" }), agent()] }),
    wt({ displayName: "r", linkedPR: pr() }),
    wt({ displayName: "m", linkedPR: pr({ state: "merged" }) }),
    wt({ displayName: "c", linkedPR: pr({ state: "closed" }) }),
  ], inbox, handsFree: { question: "Ship?", from: "phone" } });
  const html = render(b, { now: 0 });
  for (const [tone, icon, word] of [["wait", "message-circle-question", "Waiting"], ["wait", "circle-alert", "Blocked"], ["wait", "message-circle-question", "Worker question"],
    ["wait", "audio-lines", "On your phone"], ["act", "eye", "Ready for review"], ["act", "loader-circle", "Working"], ["ok", "git-merge", "Merged"], ["idle", "circle-x", "Closed"]]) {
    assert.match(html, new RegExp(`<span class="fy-pill ${tone}"><svg class="ic"[^>]*><use href="#i-${icon}"/></svg>${word}</span>`), word);
  }
});

test("an empty column says so", () => {
  const html = render(board({}));
  for (const t of ["No one is waiting on you", "Nothing to review", "No agent is working", "Nothing to tidy"]) assert.match(html, new RegExp(t));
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

test("render shows checks as a pill in words: red when one fails, green when all pass, grey while pending", () => {
  const sum = (passed, failed, pending) => ({ state: "x", total: passed + failed + pending, passed, failed, pending });
  const html = (s) => render(board({ worktrees: [wt({ linkedPR: pr({ state: "open", checksSummary: s }), agents: [agent()] })] }), { now: 0 });
  assert.match(html(sum(2, 1, 1)), /<span class="fy-pill fail"><svg class="ic"[^>]*><use href="#i-x"\/><\/svg>1 failed<span class="fy-sr">: 2 of 4 passed, 1 failed, 1 pending<\/span><\/span>/);
  assert.match(html(sum(3, 0, 0)), /<span class="fy-pill ok"><svg class="ic"[^>]*><use href="#i-check"\/><\/svg>Checks pass/);
  assert.match(html(sum(1, 0, 2)), /<span class="fy-pill idle"><svg class="ic"[^>]*><use href="#i-clock"\/><\/svg>1\/3 checks/);
  assert.match(html(sum(2, 1, 1)), /<dd>2 of 4 passed, 1 failed, 1 pending<\/dd>/, "the detail says them in full");
});

test("render says how long an item has waited", () => {
  const b = board({ worktrees: [wt({ agents: [agent({ state: "waiting", stateStartedAt: 0 })] })] });
  assert.match(render(b, { now: 14 * 60000 }), /14m/);
});

test("render filters to one repo, keeping a chip per repo with a dot where someone waits", () => {
  const html = render(busy(), { now: 0, repo: "site" });
  assert.match(html, /<a class="fy-chip" href="\?"[^>]*>All repos <b>4<\/b>/);
  assert.match(html, /<a class="fy-chip" href="\?repo=site" aria-current="true"><span class="fy-dot" aria-hidden="true"><\/span>site <b>1<\/b>/);
  assert.match(html, /Go ahead\?/);
  assert.doesNotMatch(html, /Ship it\?/);
});

test("render shows a due epic's card with a link to the epic", () => {
  const html = render(board({ epics: { issues: [epic()], prs: [] } }), { now: 0 });
  assert.match(html, /<button[^>]*class="fy-card callout"[\s\S]*?Slice 3 of #5 is next[\s\S]*?<span class="fy-pill act"><svg class="ic"[^>]*><use href="#i-list-checks"\/><\/svg>Next slice/);
  assert.match(html, /class="fy-btn primary" href="https:\/\/github.com\/me\/app\/issues\/5">Open epic #5/);
});

test("render tags a stale agent in words, not colour alone", () => {
  const now = 100 * 60000;
  const html = render(board({ now, worktrees: [wt({ agents: [agent({ updatedAt: 0 })] })] }), { now });
  assert.match(html, /class="fy-card"[\s\S]*?<span class="fy-pill fail"><svg class="ic"[^>]*><use href="#i-hourglass"\/><\/svg>Stale<\/span>/);
  assert.match(html, /Working · Stale/);
  assert.match(html, /no activity for 1 h/);
});

// Header and icons

test("waiting counts what waits on you on each page: the Reply lane, drafts ready for review, a hands-free question", () => {
  assert.deepEqual(waiting(busy()), { board: 2, reviews: 1, handsFree: 1 });
  assert.deepEqual(waiting(board({})), { board: 0, reviews: 0, handsFree: 0 });
});

test("the header has the logo, then a tab only for each page that runs, with its count and the current one marked", () => {
  const html = header({ links: [{ name: "Guided review", href: "https://box.t.ts.net:8475/" }], waits: { board: 2, reviews: 0, handsFree: 1 } });
  assert.match(html, /^<header class="fy-top">[\s\S]*?<use href="#i-factory"\/>/);
  assert.match(html, /<a class="fy-tab" href="\/" aria-current="page" data-tab="board"><svg[^>]*><use href="#i-layout-dashboard"\/><\/svg>Board<span class="fy-count" data-count>2<span class="fy-sr"> waiting on you<\/span><\/span><\/a>/);
  assert.match(html, /<a class="fy-tab" href="https:\/\/box\.t\.ts\.net:8475\/" data-tab="reviews"><svg[^>]*><use href="#i-git-pull-request"\/><\/svg>Reviews<span class="fy-count" data-count hidden>0/);
  assert.doesNotMatch(html, /Hands-free/, "hands-free is not running");
  assert.equal((html.match(/aria-current/g) ?? []).length, 1);
  assert.match(header({ links: [{ name: "Hands-free", href: "http://127.0.0.1:18470/" }], waits: {} }), /data-tab="handsfree"><svg[^>]*><use href="#i-audio-lines"\/><\/svg>Hands-free/);
});

test("the summary carries the header's counts, so a refresh can update them", () => {
  assert.match(render(busy(), { now: 0 }), /<div class="fy-summary" data-board="2" data-reviews="1" data-handsfree="1">/);
});

test("every icon the board uses is a Lucide symbol on the page, under the ISC notice", () => {
  const html = render(busy(), { now: 0 }) + header({ links: [{ name: "Guided review", href: "/" }, { name: "Hands-free", href: "/" }], waits: {} });
  const used = new Set([...html.matchAll(/#i-([\w-]+)/g)].map((m) => m[1]));
  assert.ok(used.size > 5);
  for (const name of used) assert.match(SPRITE, new RegExp(`<symbol id="i-${name}" viewBox="0 0 24 24">`), name);
  assert.match(SPRITE, /Lucide 1\.41\.0\. ISC License\. Copyright \(c\) for portions of Lucide are held by Cole Bemis/);
});
