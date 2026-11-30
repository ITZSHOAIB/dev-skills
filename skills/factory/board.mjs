// Turns what Orca, its inbox and hands-free report into three lists of cards, and renders them.
// Pure: server.mjs gathers the data on each request and passes it in.

const WAITING = new Set(["blocked", "waiting"]);
const escape = (text) => String(text ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const oneLine = (text, max = 220) => {
  const s = String(text ?? "").replace(/\s+/g, " ").trim();
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
};

function checks(sum) {
  if (!sum?.total) return "no checks";
  const parts = [`${sum.passed}/${sum.total} passed`];
  if (sum.failed) parts.push(`${sum.failed} failed`);
  if (sum.pending) parts.push(`${sum.pending} pending`);
  return parts.join(", ");
}
const allPassed = (sum) => !!sum?.total && sum.passed === sum.total;

// The issue Orca linked, else the number in a `<type>/<n>-slug` branch, on the PR's repo.
function issueOf(w) {
  if (w.linkedIssue?.url) return { number: w.linkedIssue.number, url: w.linkedIssue.url };
  const n = /^(?:refs\/heads\/)?[\w-]+\/(\d+)-/.exec(w.branch ?? "")?.[1];
  const repo = /^(https:\/\/github\.com\/[^/]+\/[^/]+)\/pull\//.exec(w.linkedPR?.url ?? "")?.[1];
  return n && repo ? { number: Number(n), url: `${repo}/issues/${n}` } : null;
}

export function board({ worktrees = [], inbox = [], handsFree = null, reviewPage = () => null }) {
  const needsMe = [], running = [], tidy = [];
  const live = worktrees.filter((w) => !w.isArchived);
  const base = (w) => {
    const p = w.linkedPR;
    return {
      repo: w.repo, worktree: w.displayName,
      pr: p ? { number: p.number, url: p.url, state: p.state, title: p.title, checks: checks(p.checksSummary) } : null,
      issue: issueOf(w),
      review: p ? reviewPage(p.url) : null,
    };
  };

  for (const w of live) {
    for (const a of w.agents ?? []) {
      const task = oneLine(a.taskTitle || a.conversationName || a.prompt, 120);
      if (WAITING.has(a.state)) needsMe.push({ ...base(w), kind: "agent", title: task, detail: oneLine(a.lastAssistantMessage), note: "Waiting on input" });
      else if (a.state === "working") running.push({ ...base(w), kind: "agent", title: task, detail: oneLine(a.lastAssistantMessage) });
    }
    const p = w.linkedPR;
    if (p?.state === "draft" && allPassed(p.checksSummary)) needsMe.push({ ...base(w), kind: "draft-ready", title: p.title, detail: "", note: "Draft PR, all checks passed" });
    if (p?.state === "merged" || p?.state === "closed") tidy.push({ ...base(w), kind: "tidy", title: p.title, detail: "", note: `PR ${p.state}` });
  }

  // A worker's prompt carries its task ID, which is how a question finds its worktree.
  for (const m of inbox) {
    if (m.type !== "question" || m.handled) continue;
    const taskId = m.payload?.taskId;
    const w = taskId && live.find((x) => (x.agents ?? []).some((a) => (a.prompt ?? "").includes(taskId)));
    const where = w ? base(w) : { repo: "Orchestration", worktree: m.from ?? "worker", pr: null, issue: null, review: null };
    needsMe.push({ ...where, kind: "question", title: m.subject && m.subject !== "Question" ? m.subject : "Worker question", detail: oneLine(m.body), note: "Unanswered worker question" });
  }

  if (handsFree?.question) {
    needsMe.push({ repo: "Hands-free", worktree: handsFree.from || "phone", pr: null, issue: null, review: null, kind: "hands-free", title: `Hands-free: ${handsFree.from || "a session"}`, detail: oneLine(handsFree.question), note: "Waiting on your answer" });
  }

  return { needsMe, running, tidy };
}

function card(c) {
  const links = [
    c.pr && `<a href="${escape(c.pr.url)}">PR #${escape(c.pr.number)}</a> <span class="muted">${escape(c.pr.state)} · ${escape(c.pr.checks)}</span>`,
    c.issue && `<a href="${escape(c.issue.url)}">Issue #${escape(c.issue.number)}</a>`,
    c.review && `<a href="${escape(c.review)}">Guided review</a>`,
  ].filter(Boolean);
  return `<li><article class="card ${escape(c.kind)}">
<p class="where">${escape(c.repo)} <span aria-hidden="true">›</span><span class="sr-only">, worktree</span> ${escape(c.worktree)}</p>
<h3>${escape(c.title)}</h3>
${c.note ? `<p class="note">${escape(c.note)}</p>` : ""}${c.detail ? `<p class="detail">${escape(c.detail)}</p>` : ""}${links.length ? `<p class="links">${links.join(" ")}</p>` : ""}
</article></li>`;
}

function section(id, heading, cards, empty) {
  return `<section aria-labelledby="${id}"><h2 id="${id}">${heading} <span class="count">(${cards.length})</span></h2>
${cards.length ? `<ul class="cards">${cards.map(card).join("\n")}</ul>` : `<p class="empty">${empty}</p>`}</section>`;
}

// The part that refreshes: the three sections.
export function render(b) {
  return [
    section("needs", "Needs me", b.needsMe, "Nothing needs you."),
    section("running", "Running", b.running, "Nothing is running."),
    section("tidy", "Tidy", b.tidy, "Nothing to tidy."),
  ].join("\n");
}
