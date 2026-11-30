// Turns what Orca, its inbox and hands-free report into three lists of cards, and renders them.
// Pure: server.mjs gathers the data on each request and passes it in.
// The markup and STYLES are scoped under .fy, so the board can sit inside another page as a tab.

const WAITING = new Set(["blocked", "waiting"]);
// Needs me order: a person blocked right now first, a PR that only waits for review last.
const URGENCY = { "hands-free": 0, question: 1, agent: 2, "draft-ready": 3 };
const escape = (text) => String(text ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const oneLine = (text, max = 220) => {
  const s = String(text ?? "").replace(/\s+/g, " ").trim();
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
};
const capital = (s) => s.charAt(0).toUpperCase() + s.slice(1);

function checksText(sum) {
  if (!sum?.total) return "No checks";
  const parts = [`${sum.passed} of ${sum.total} passed`];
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
    const s = p?.checksSummary;
    return {
      repo: w.repo, worktree: w.displayName,
      pr: p ? {
        number: p.number, url: p.url, state: p.state, title: p.title, checks: checksText(s),
        sum: s?.total ? { total: s.total, passed: s.passed ?? 0, failed: s.failed ?? 0, pending: s.pending ?? 0 } : null,
      } : null,
      issue: issueOf(w),
      review: p ? reviewPage(p.url) : null,
      since: null,
    };
  };

  for (const w of live) {
    for (const a of w.agents ?? []) {
      const task = oneLine(a.taskTitle || a.conversationName || a.prompt, 120);
      const card = { ...base(w), kind: "agent", title: task, detail: oneLine(a.lastAssistantMessage), since: a.stateStartedAt ?? null };
      if (WAITING.has(a.state)) needsMe.push({ ...card, state: capital(a.state) });
      else if (a.state === "working") running.push({ ...card, state: "Working" });
    }
    const p = w.linkedPR;
    if (p?.state === "draft" && allPassed(p.checksSummary)) needsMe.push({ ...base(w), kind: "draft-ready", state: "Ready to review", title: p.title, detail: "" });
    if (p?.state === "merged" || p?.state === "closed") tidy.push({ ...base(w), kind: "tidy", state: capital(p.state), title: p.title, detail: "" });
  }

  // A worker's prompt carries its task ID, which is how a question finds its worktree.
  for (const m of inbox) {
    if (m.type !== "question" || m.handled) continue;
    const taskId = m.payload?.taskId;
    const w = taskId && live.find((x) => (x.agents ?? []).some((a) => (a.prompt ?? "").includes(taskId)));
    const where = w ? base(w) : { repo: "Orchestration", worktree: m.from ?? "worker", pr: null, issue: null, review: null, since: null };
    // The question is the thing to read; a real subject leads only when the worker gave one.
    const subject = m.subject && m.subject !== "Question" ? m.subject : null;
    needsMe.push({ ...where, kind: "question", state: "Question", title: subject ?? oneLine(m.body, 160), detail: subject ? oneLine(m.body) : "" });
  }

  if (handsFree?.question) {
    needsMe.push({ repo: "Hands-free", worktree: handsFree.from || "phone", pr: null, issue: null, review: null, since: null, kind: "hands-free", state: "On your phone", title: oneLine(handsFree.question, 160), detail: "" });
  }

  // Most urgent kind first; within a kind, whatever has waited longest.
  needsMe.sort((a, b) => URGENCY[a.kind] - URGENCY[b.kind] || (a.since ?? Infinity) - (b.since ?? Infinity));
  return { needsMe, running, tidy };
}

function age(since, now) {
  if (since == null) return "";
  const min = Math.floor(Math.max(0, now - since) / 60000);
  const text = min < 1 ? "just now" : min < 60 ? `${min} min` : min < 48 * 60 ? `${Math.floor(min / 60)} h` : `${Math.floor(min / 1440)} d`;
  return `<span class="fy-age"><span class="fy-sr">in this state for </span>${text}</span>`;
}

function meter(sum) {
  if (!sum) return "";
  const seg = (cls, n) => (n ? `<span class="fy-seg ${cls}" style="flex-grow:${n}"></span>` : "");
  return `<span class="fy-meter" aria-hidden="true">${seg("pass", sum.passed)}${seg("fail", sum.failed)}${seg("wait", sum.pending)}${seg("rest", sum.total - sum.passed - sum.failed - sum.pending)}</span>`;
}

const TONE = { "hands-free": "needs", question: "needs", agent: "needs", "draft-ready": "ready", tidy: "done" };

function row(c, now, { lead = false } = {}) {
  const tone = c.state === "Working" ? "run" : TONE[c.kind];
  const pr = c.pr && `<p class="fy-pr"><a href="${escape(c.pr.url)}">PR #${escape(c.pr.number)}</a> <span class="fy-prstate">${escape(c.pr.state)}</span></p>
<p class="fy-checks">${meter(c.pr.sum)}<span>${escape(c.pr.checks)}</span></p>`;
  const links = [
    c.issue && `<a href="${escape(c.issue.url)}">Issue #${escape(c.issue.number)}</a>`,
    c.review && `<a href="${escape(c.review)}">Guided review</a>`,
  ].filter(Boolean);
  return `<li class="fy-row${lead ? " fy-next" : ""}"><article>
<div class="fy-head"><span class="fy-chip ${tone}">${escape(c.state)}</span>${age(c.since, now)}</div>
<div class="fy-body">
<p class="fy-where"><span>${escape(c.repo)}</span><span class="fy-slash" aria-hidden="true">/</span><span class="fy-sr">, worktree </span><span>${escape(c.worktree)}</span></p>
<h3 class="fy-title">${escape(c.title)}</h3>
${c.detail ? `<p class="fy-detail">${escape(c.detail)}</p>` : ""}
</div>
${pr || links.length ? `<div class="fy-meta">${pr || ""}${links.length ? `<p class="fy-links">${links.join("")}</p>` : ""}</div>` : ""}
</article></li>`;
}

function section(id, heading, cards, empty, now, lead = false) {
  const items = cards.map((c, i) => row(c, now, { lead: lead && i === 0 })).join("\n");
  return `<section class="fy-section" aria-labelledby="${id}">
<h2 id="${id}">${heading} <span class="fy-n">${cards.length}</span></h2>
${cards.length ? `<ol class="fy-rows">${items}</ol>` : `<p class="fy-empty">${empty}</p>`}
</section>`;
}

// The part that refreshes: the tally and the three sections.
export function render(b, { now = Date.now() } = {}) {
  const tally = [["fy-needs", "Needs me", b.needsMe.length, "needs"], ["fy-running", "Running", b.running.length, "run"], ["fy-tidy", "Tidy", b.tidy.length, "done"]]
    .map(([id, label, n, tone]) => `<a class="fy-count ${n ? tone : "zero"}" href="#${id}"><span class="fy-num">${n}</span><span class="fy-label">${label}</span></a>`).join("");
  return `<nav class="fy-tally" aria-label="Summary">${tally}</nav>
${section("fy-needs", "Needs me", b.needsMe, "Nothing needs you.", now, true)}
${section("fy-running", "Running", b.running, "Nothing is running.", now)}
${section("fy-tidy", "Tidy", b.tidy, "Nothing to tidy.", now)}`;
}

// Line-board layout: a tally strip, then hairline-ruled rows; the most urgent row gets the only filled panel.
export const STYLES = `
.fy {
  --fy-bg: #f2f4f3; --fy-panel: #ffffff; --fy-ink: #16191b; --fy-muted: #576064; --fy-rule: #d9dfdd;
  --fy-link: #135f86; --fy-signal: #8f4f00; --fy-signal-bg: #fbeed6; --fy-run: #1d5a80; --fy-run-bg: #e2edf4;
  --fy-ok: #2c6a38; --fy-ok-bg: #e3f0e4; --fy-bad: #b3261e; --fy-wait: #9aa3a6; --fy-rest: #d9dfdd;
  --fy-sans: "IBM Plex Sans", system-ui, -apple-system, "Segoe UI", sans-serif;
  --fy-mono: "IBM Plex Mono", ui-monospace, "SF Mono", Consolas, monospace;
  color: var(--fy-ink); background: var(--fy-bg); font: 400 15px/1.5 var(--fy-sans);
}
@media (prefers-color-scheme: dark) { :root:not([data-theme="light"]) .fy {
  --fy-bg: #111415; --fy-panel: #1a1e20; --fy-ink: #e6eaeb; --fy-muted: #9ba5a9; --fy-rule: #2a3134;
  --fy-link: #8cc8ea; --fy-signal: #f2a53b; --fy-signal-bg: #3a2a10; --fy-run: #8cc8ea; --fy-run-bg: #15303f;
  --fy-ok: #86c993; --fy-ok-bg: #173022; --fy-bad: #ff8a80; --fy-wait: #6f7a7e; --fy-rest: #2a3134; } }
:root[data-theme="dark"] .fy {
  --fy-bg: #111415; --fy-panel: #1a1e20; --fy-ink: #e6eaeb; --fy-muted: #9ba5a9; --fy-rule: #2a3134;
  --fy-link: #8cc8ea; --fy-signal: #f2a53b; --fy-signal-bg: #3a2a10; --fy-run: #8cc8ea; --fy-run-bg: #15303f;
  --fy-ok: #86c993; --fy-ok-bg: #173022; --fy-bad: #ff8a80; --fy-wait: #6f7a7e; --fy-rest: #2a3134; }
.fy *, .fy *::before, .fy *::after { box-sizing: border-box; }
.fy p, .fy h1, .fy h2, .fy h3, .fy ol { margin: 0; padding: 0; }
.fy a { color: var(--fy-link); text-underline-offset: 2px; text-decoration-thickness: 1px; }
.fy a:hover { text-decoration-thickness: 2px; }
.fy a:focus-visible { outline: 2px solid var(--fy-link); outline-offset: 3px; border-radius: 2px; }
.fy-sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }

.fy-top { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 4px 16px; padding-block: 20px 16px; }
.fy-top h1 { font-size: 1.25rem; font-weight: 600; letter-spacing: -0.01em; }
.fy-top p { font-size: .8125rem; color: var(--fy-muted); display: flex; gap: 12px; flex-wrap: wrap; }
.fy-top time { font-family: var(--fy-mono); font-variant-numeric: tabular-nums; }

.fy-warn { font-size: .875rem; color: var(--fy-signal); background: var(--fy-signal-bg); border-radius: 4px; padding: 8px 12px; margin-bottom: 12px; }

.fy-tally { display: grid; grid-template-columns: repeat(3, 1fr); border-block: 1px solid var(--fy-rule); }
.fy-count { display: flex; flex-direction: column; gap: 2px; padding: 12px 12px 14px; text-decoration: none; color: var(--fy-ink) !important; }
.fy-count + .fy-count { border-left: 1px solid var(--fy-rule); }
.fy-num { font-size: 2.25rem; line-height: 1; font-weight: 500; font-variant-numeric: tabular-nums; letter-spacing: -0.02em; }
.fy-label { font-size: .8125rem; color: var(--fy-muted); }
.fy-count.needs .fy-num { color: var(--fy-signal); font-weight: 600; }
.fy-count.zero .fy-num { color: var(--fy-muted); }
.fy-count:hover .fy-label { text-decoration: underline; }

.fy-section { padding-top: 28px; }
.fy-section h2 { display: flex; align-items: baseline; gap: 8px; font-size: .8125rem; font-weight: 600; letter-spacing: .06em; text-transform: uppercase; color: var(--fy-muted); padding-bottom: 8px; border-bottom: 1px solid var(--fy-ink); }
.fy-n { font-family: var(--fy-mono); font-variant-numeric: tabular-nums; letter-spacing: 0; }
.fy-empty { color: var(--fy-muted); padding-block: 14px; }
.fy-rows { list-style: none; }
.fy-row { border-bottom: 1px solid var(--fy-rule); }
.fy-row article { display: grid; gap: 6px 20px; padding: 14px 12px; }
.fy-next article { background: var(--fy-panel); border-radius: 6px; padding: 16px 11px; margin-block: 10px; border: 1px solid var(--fy-rule); }
.fy-row.fy-next { border-bottom: 0; }
.fy-next .fy-title { font-size: 1.25rem; line-height: 1.3; letter-spacing: -0.01em; }
.fy-next .fy-detail { -webkit-line-clamp: 4; }

.fy-head { display: flex; align-items: center; gap: 10px; }
.fy-chip { display: inline-flex; align-items: center; gap: 6px; font-size: .75rem; font-weight: 600; line-height: 1; padding: 5px 7px; border-radius: 3px; white-space: nowrap; }
.fy-chip.needs { color: var(--fy-signal); background: var(--fy-signal-bg); }
.fy-chip.ready { color: var(--fy-ok); background: var(--fy-ok-bg); }
.fy-chip.run { color: var(--fy-run); background: var(--fy-run-bg); }
.fy-chip.run::before { content: ""; width: 6px; height: 6px; border-radius: 50%; background: currentColor; animation: fy-beat 2.4s ease-in-out infinite; }
.fy-chip.done { color: var(--fy-muted); background: transparent; box-shadow: inset 0 0 0 1px var(--fy-rule); }
@keyframes fy-beat { 50% { opacity: .3; } }
@media (prefers-reduced-motion: reduce) { .fy-chip.run::before { animation: none; } }
.fy-age { font-family: var(--fy-mono); font-size: .75rem; color: var(--fy-muted); font-variant-numeric: tabular-nums; }

.fy-body { min-width: 0; display: grid; gap: 2px; }
.fy-where { font-family: var(--fy-mono); font-size: .75rem; color: var(--fy-muted); display: flex; flex-wrap: wrap; gap: 0 6px; overflow-wrap: anywhere; }
.fy-slash { opacity: .6; }
.fy-title { font-size: 1rem; font-weight: 600; line-height: 1.35; text-wrap: balance; overflow-wrap: anywhere; }
.fy-detail { color: var(--fy-muted); font-size: .875rem; max-width: 68ch; overflow-wrap: anywhere; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; }

.fy-meta { min-width: 0; display: grid; gap: 4px; font-size: .8125rem; }
.fy-pr { display: flex; gap: 8px; align-items: baseline; }
.fy-pr a { font-weight: 500; }
.fy-prstate { color: var(--fy-muted); }
.fy-checks { display: flex; align-items: center; gap: 8px; color: var(--fy-muted); font-variant-numeric: tabular-nums; }
.fy-meter { display: flex; gap: 2px; width: 64px; height: 6px; flex: none; }
.fy-seg { display: block; border-radius: 1px; min-width: 2px; }
.fy-seg.pass { background: var(--fy-ok); }
.fy-seg.fail { background: var(--fy-bad); }
.fy-seg.wait { background: var(--fy-wait); }
.fy-seg.rest { background: var(--fy-rest); }
.fy-links { display: flex; flex-wrap: wrap; gap: 4px 14px; }

@media (min-width: 760px) {
  .fy-row article { grid-template-columns: 9rem minmax(0, 1fr) 15rem; align-items: start; }
  .fy-head { flex-direction: column; align-items: flex-start; gap: 6px; padding-top: 2px; }
  .fy-next article { padding-block: 20px; }
  .fy-num { font-size: 2.75rem; }
}
`;
