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

test("an agent waiting on input goes to Needs me", () => {
  const b = board({ worktrees: [wt({ agents: [agent({ state: "waiting" }), agent({ state: "blocked" })] })] });
  assert.equal(b.needsMe.length, 2);
  assert.equal(b.needsMe[0].repo, "app");
  assert.equal(b.needsMe[0].worktree, "app-12");
});

test("a working agent goes to Running with its task, last message and PR checks", () => {
  const b = board({ worktrees: [wt({ linkedPR: pr({ state: "open", checksSummary: { state: "pending", total: 3, passed: 1, failed: 0, pending: 2 } }), agents: [agent({ taskTitle: "app#12" })] })] });
  assert.equal(b.running.length, 1);
  assert.equal(b.running[0].title, "app#12");
  assert.equal(b.running[0].detail, "Building.");
  assert.equal(b.running[0].pr.checks, "1/3 passed, 2 pending");
  assert.equal(b.needsMe.length, 0);
});

test("the task falls back to the prompt when there is no title", () => {
  const b = board({ worktrees: [wt({ agents: [agent()] })] });
  assert.equal(b.running[0].title, "/ship #12");
});

test("a draft PR with every check passed needs me", () => {
  const b = board({ worktrees: [wt({ linkedPR: pr() })] });
  assert.deepEqual(b.needsMe.map((c) => c.kind), ["draft-ready"]);
});

test("a draft PR with checks still pending or failing does not", () => {
  const pending = pr({ checksSummary: { state: "pending", total: 3, passed: 2, failed: 0, pending: 1 } });
  const failed = pr({ checksSummary: { state: "failure", total: 3, passed: 2, failed: 1, pending: 0 } });
  const none = pr({ checksSummary: null });
  for (const p of [pending, failed, none]) assert.equal(board({ worktrees: [wt({ linkedPR: p })] }).needsMe.length, 0);
});

test("a merged or closed PR goes to Tidy, once per worktree", () => {
  const b = board({ worktrees: [wt({ linkedPR: pr({ state: "merged" }), agents: [agent({ state: "done" })] }), wt({ displayName: "b", linkedPR: pr({ state: "closed" }) })] });
  assert.deepEqual(b.tidy.map((c) => c.worktree), ["app-12", "b"]);
});

test("archived worktrees are left out", () => {
  const b = board({ worktrees: [wt({ isArchived: true, agents: [agent()] })] });
  assert.equal(b.running.length, 0);
});

test("an unanswered worker question needs me, placed in the worktree whose agent runs that task", () => {
  const worktrees = [wt({ agents: [agent({ prompt: "You are working inside Orca. Your task ID is: task_abc === TASK ===" })] })];
  const inbox = [
    { id: "m1", type: "question", handled: false, body: "Local or cloud?", payload: { taskId: "task_abc" } },
    { id: "m2", type: "question", handled: true, body: "Old one", payload: { taskId: "task_abc" } },
    { id: "m3", type: "worker_done", handled: false, body: "Done", payload: { taskId: "task_abc" } },
  ];
  const b = board({ worktrees, inbox });
  const q = b.needsMe.filter((c) => c.kind === "question");
  assert.equal(q.length, 1);
  assert.equal(q[0].detail, "Local or cloud?");
  assert.equal(q[0].worktree, "app-12");
});

test("a waiting hands-free question needs me", () => {
  const b = board({ worktrees: [], handsFree: { question: "Ship it?", from: "ship #42" } });
  assert.equal(b.needsMe[0].kind, "hands-free");
  assert.equal(b.needsMe[0].detail, "Ship it?");
  assert.match(b.needsMe[0].title, /ship #42/);
});

test("the issue link comes from the linked issue, else from the branch number", () => {
  const linked = board({ worktrees: [wt({ linkedPR: pr(), linkedIssue: { number: 3, url: "https://github.com/me/app/issues/3" } })] });
  assert.equal(linked.needsMe[0].issue.url, "https://github.com/me/app/issues/3");
  const branch = board({ worktrees: [wt({ linkedPR: pr() })] });
  assert.deepEqual(branch.needsMe[0].issue, { number: 12, url: "https://github.com/me/app/issues/12" });
});

test("a card links its guided-review page when one exists", () => {
  const reviewPage = (url) => (url === "https://github.com/me/app/pull/7" ? "http://100.1.2.3:8765/me-app-pr-7.html" : null);
  const b = board({ worktrees: [wt({ linkedPR: pr() })], reviewPage });
  assert.equal(b.needsMe[0].review, "http://100.1.2.3:8765/me-app-pr-7.html");
});

test("render escapes what agents wrote and links PR, issue, review and the project", () => {
  const b = board({ worktrees: [wt({ linkedPR: pr({ state: "open" }), agents: [agent({ lastAssistantMessage: "<script>x</script>" })] })], reviewPage: () => "http://h:8765/r.html" });
  const html = render(b);
  assert.doesNotMatch(html, /<script>x/);
  assert.match(html, /&#60;script&#62;x/);
  assert.match(html, /href="https:\/\/github.com\/me\/app\/pull\/7"/);
  assert.match(html, /href="https:\/\/github.com\/me\/app\/issues\/12"/);
  assert.match(html, /href="http:\/\/h:8765\/r.html"/);
  for (const h of ["Needs me", "Running", "Tidy"]) assert.match(html, new RegExp(`<h2[^>]*>${h}`));
});

test("an empty section says so", () => {
  assert.match(render(board({ worktrees: [] })), /Nothing needs you/);
});
