// Turns what Orca, its inbox, hands-free and GitHub's epics report into four lifecycle lanes of cards, and renders them as a kanban.
// Pure: server.mjs gathers the data on each request and passes it in.
// The markup and STYLES are scoped under .fy; the colours, type and spacing are UI.md's shared tokens.
import { icon } from "./icons.mjs";

const WAITING = new Set(["blocked", "waiting"]);
const STALE_MS = 60 * 60000;
const IN_FLIGHT = new Set(["ready-for-agent", "agent-building"]);
const escape = (text) => String(text ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const oneLine = (text, max = 220) => {
  const s = String(text ?? "").replace(/\s+/g, " ").trim();
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
};
const capital = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const time = (t) => (typeof t === "number" ? t : t ? Date.parse(t) || null : null);

// The lanes, in the order a person should deal with them.
export const LANES = [
  { key: "reply", name: "Reply", long: "Waiting on you", empty: "No one is waiting on you." },
  { key: "review", name: "Review", long: "Ready for review", empty: "Nothing to review." },
  { key: "working", name: "Working", long: "Working", empty: "No agent is working." },
  { key: "tidy", name: "Tidy", long: "Done, tidy up", empty: "Nothing to tidy." },
];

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
const issueNumber = (w) => issueOf(w)?.number ?? (Number(/^(?:refs\/heads\/)?[\w-]+\/(\d+)-/.exec(w.branch ?? "")?.[1]) || null);

// Hands-free only knows the `from` its agent gave ("site-4", "ship site#4", "ship #12").
// A worktree named in it wins; else an issue number, on the named repo when there is one. Ambiguous stays unplaced.
function worktreeFor(from, live) {
  const text = String(from ?? "");
  const named = live.find((w) => w.displayName && new RegExp(`(^|[^\\w-])${w.displayName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[^\\w-])`).test(text));
  if (named) return named;
  const m = /(?:([\w.-]+))?#(\d+)\b/.exec(text);
  if (!m) return null;
  const hits = live.filter((w) => issueNumber(w) === Number(m[2]) && (!m[1] || w.repo === m[1]));
  return hits.length === 1 ? hits[0] : null;
}

// The position of an epic's first unticked slice, counting every checkbox in its body; null when all are ticked.
function nextSlice(body) {
  const boxes = [...String(body ?? "").matchAll(/^\s*[-*] \[([ xX])\]/gm)];
  const i = boxes.findIndex((m) => m[1] === " ");
  return i < 0 ? null : i + 1;
}

// An epic is due when a slice is left and nothing is in flight: no agent label, no open `Part of #<epic>` PR in its repo.
function dueEpics({ issues = [], prs = [] } = {}) {
  return issues.flatMap((e) => {
    const n = nextSlice(e.body);
    if (!n || (e.labels ?? []).some((l) => IN_FLIGHT.has(l.name))) return [];
    const part = new RegExp(`\\bPart of #${e.number}(?!\\d)`, "i");
    if (prs.some((p) => p.repository?.nameWithOwner === e.repository?.nameWithOwner && part.test(p.body ?? ""))) return [];
    return [{ ...e, slice: n }];
  });
}

export function board({ worktrees = [], inbox = [], handsFree = null, epics = null, reviewPage = () => null, now = Date.now() } = {}) {
  const reply = [], review = [], working = [], tidy = [];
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
      task: "", message: "", since: null,
    };
  };
  const taskOf = (a) => oneLine(a.taskTitle || a.conversationName || a.prompt, 120);
  const taskIn = (w) => { const a = (w?.agents ?? []).find((x) => x.taskTitle || x.prompt); return a ? taskOf(a) : ""; };

  for (const w of live) {
    for (const a of w.agents ?? []) {
      const task = taskOf(a), said = oneLine(a.lastAssistantMessage, 400);
      const key = `agent:${w.repo}/${w.displayName}:${a.paneKey ?? a.orcaSessionId ?? task}`;
      if (WAITING.has(a.state)) {
        // What it asked is the thing to act on; the task it's on is secondary.
        reply.push({ ...base(w), key, lane: "reply", kind: "agent", status: capital(a.state), title: said || task, task: said ? task : "", since: a.stateStartedAt ?? null });
      } else if (a.state === "working") {
        // updatedAt moves while an agent works; the worktree's lastActivityAt does not.
        const stale = a.updatedAt != null && now - a.updatedAt >= STALE_MS;
        working.push({ ...base(w), key, lane: "working", kind: "agent", status: stale ? "Stale" : "Working", stale, idle: a.updatedAt ?? null, title: task, message: said, since: a.stateStartedAt ?? null });
      }
    }
    const p = w.linkedPR;
    const key = `pr:${w.repo}/${w.displayName}`;
    if (p?.state === "draft" && allPassed(p.checksSummary)) review.push({ ...base(w), key, lane: "review", kind: "draft-ready", status: "Ready for review", title: p.title, task: taskIn(w), since: w.lastActivityAt ?? null });
    if (p?.state === "merged" || p?.state === "closed") tidy.push({ ...base(w), key, lane: "tidy", kind: "tidy", status: capital(p.state), title: p.title, since: w.lastActivityAt ?? null });
  }

  // A worker's prompt carries its task ID, which is how a question finds its worktree.
  for (const m of inbox) {
    if (m.type !== "question" || m.handled) continue;
    const taskId = m.payload?.taskId ?? null;
    const w = taskId && live.find((x) => (x.agents ?? []).some((a) => (a.prompt ?? "").includes(taskId)));
    const where = w ? base(w) : { ...base({ repo: "Orchestration", displayName: m.from ?? "worker" }), issue: null };
    const subject = m.subject && m.subject !== "Question" ? oneLine(m.subject, 120) : "";
    reply.push({ ...where, key: `question:${m.id ?? taskId ?? m.body}`, lane: "reply", kind: "question", status: "Worker question", taskId,
      title: oneLine(m.body, 400), task: (w && taskIn(w)) || subject, since: time(m.createdAt) });
  }

  if (handsFree?.question) {
    const w = worktreeFor(handsFree.from, live);
    const where = w ? base(w) : { ...base({ repo: "Hands-free", displayName: handsFree.from || "phone" }), issue: null };
    reply.push({ ...where, key: "hands-free", lane: "reply", kind: "hands-free", status: "On your phone",
      title: oneLine(handsFree.question, 400), task: handsFree.from || "", since: time(handsFree.since) });
  }

  for (const e of dueEpics(epics ?? {})) {
    reply.push({ ...base({ repo: e.repository?.name ?? "GitHub", displayName: `epic #${e.number}` }), issue: { number: e.number, url: e.url },
      key: `epic:${e.repository?.nameWithOwner}#${e.number}`, lane: "reply", kind: "epic", status: "Next slice",
      title: `Slice ${e.slice} of #${e.number} is next: shape it, or label it if shaped`, task: oneLine(e.title, 120), since: null }); // no one has been waiting: keep it out of the wait order and the lead
  }

  // Longest wait first; undated last. Working: stale first, then failing checks. Tidy: newest first.
  const waited = (a, b) => (a.since ?? Infinity) - (b.since ?? Infinity);
  reply.sort(waited);
  review.sort(waited);
  working.sort((a, b) => b.stale - a.stale || !!b.pr?.sum?.failed - !!a.pr?.sum?.failed || waited(a, b));
  tidy.sort((a, b) => (b.since ?? -Infinity) - (a.since ?? -Infinity));
  return { reply, review, working, tidy };
}

function age(since, now, long = false) {
  if (since == null) return "";
  const m = Math.floor(Math.max(0, now - since) / 60000);
  const [n, unit] = m < 1 ? [0, ""] : m < 60 ? [m, "min"] : m < 48 * 60 ? [Math.floor(m / 60), "h"] : [Math.floor(m / 1440), "d"];
  if (!unit) return "just now";
  return long ? `${n} ${unit}` : `${n}${unit === "min" ? "m" : unit}`;
}

// Each status is a pill in the status palette (UI.md): amber waits on you, indigo you can act, red failing or stale,
// green done, grey idle. Always an icon and a word, never colour alone.
const PILLS = {
  Waiting: ["wait", "message-circle-question"], Blocked: ["wait", "circle-alert"], "Worker question": ["wait", "message-circle-question"],
  "On your phone": ["wait", "audio-lines"], "Next slice": ["act", "list-checks"], "Ready for review": ["act", "eye"],
  Working: ["act", "loader-circle"], Stale: ["fail", "hourglass"], Merged: ["ok", "git-merge"], Closed: ["idle", "circle-x"],
};
const pill = (status, text = status) => {
  const [tone, name] = PILLS[status] ?? ["idle", "circle-alert"];
  return `<span class="fy-pill ${tone}">${icon(name)}${text}</span>`;
};

function checks(c) {
  const s = c.pr?.sum;
  if (!s) return "";
  const said = `<span class="fy-sr">: ${escape(c.pr.checks)}</span>`;
  if (s.failed) return `<span class="fy-pill fail">${icon("x")}${s.failed} failed${said}</span>`;
  if (s.passed === s.total) return `<span class="fy-pill ok">${icon("check")}Checks pass${said}</span>`;
  return `<span class="fy-pill idle">${icon("clock")}${s.passed}/${s.total} checks${said}</span>`;
}

// The one thing to do about a card. Read-only: it only ever links or copies.
function action(c) {
  const link = (label, href, hint = "") => ({ label, href, hint });
  if (c.kind === "hands-free") return { hint: "It is on your phone in hands-free. Answer it there." };
  if (c.kind === "question") return c.taskId ? { label: "Copy task ID", copy: c.taskId, hint: "Answer it from the coordinator's Orca terminal." } : { hint: "Answer it from the coordinator's Orca terminal." };
  if (c.kind === "epic") return link(`Open epic #${c.issue.number}`, c.issue.url, "Shape the slice, or label it ready-for-agent if it is shaped already.");
  if (c.kind === "agent" && c.lane === "reply") return { label: "Copy worktree name", copy: c.worktree, hint: "Reply in the agent's Orca terminal." };
  if (c.lane === "review") return c.review ? link("Open guided review", c.review) : link(`Open PR #${c.pr.number}`, c.pr.url);
  if (c.lane === "tidy") return link(`Open PR #${c.pr.number}`, c.pr.url, `${c.status}. Remove the worktree in Orca when you're done with it.`);
  if (c.pr) return link(`Open PR #${c.pr.number}`, c.pr.url);
  if (c.issue) return link(`Open issue #${c.issue.number}`, c.issue.url);
  return {};
}

const LANE = Object.fromEntries(LANES.map((l) => [l.key, l]));
const LANE_ICON = { reply: "hand", review: "eye", working: "hammer", tidy: "circle-check" };
const WHERE = { reply: "waiting ", review: "ready for ", working: "working for ", tidy: "" };

function detail(c, now) {
  const L = LANE[c.lane], act = action(c);
  const tag = L.name === c.status ? escape(c.status) : `${escape(L.name)} · ${escape(c.status)}`;
  const when = (c.since == null ? "" : ` · ${WHERE[c.lane]}${age(c.since, now, true)}${c.lane === "tidy" ? " ago" : ""}`)
    + (c.stale ? ` · no activity for ${age(c.idle, now, true)}` : "");
  const links = [c.pr && `<a href="${escape(c.pr.url)}">PR #${escape(c.pr.number)}</a>`, c.issue && `<a href="${escape(c.issue.url)}">Issue #${escape(c.issue.number)}</a>`,
    c.review && `<a href="${escape(c.review)}">Guided review</a>`].filter(Boolean).join("");
  const button = act.href ? `<a class="fy-btn primary" href="${escape(act.href)}">${escape(act.label)}</a>`
    : act.copy ? `<button type="button" class="fy-btn primary" data-copy="${escape(act.copy)}">${escape(act.label)}: <span class="fy-mono">${escape(act.copy)}</span></button>` : "";
  return `<div class="fy-detail">
<div class="fy-dhead">${pill(c.status, tag)}<button type="button" class="fy-x" data-close aria-label="Close">${icon("x")}</button></div>
<h2 id="fy-dtitle">${escape(c.title)}</h2>
<p class="fy-where"><span class="fy-mono">${escape(c.repo)} / ${escape(c.worktree)}</span>${when}</p>
${c.message ? `<blockquote><p>${escape(c.message)}</p><small>Last message from the agent</small></blockquote>` : ""}
${c.task || c.pr ? `<dl>${c.task ? `<dt>Task</dt><dd class="fy-mono">${escape(c.task)}</dd>` : ""}${c.pr ? `<dt>PR</dt><dd>#${escape(c.pr.number)} · ${escape(c.pr.state)}</dd><dt>Checks</dt><dd>${escape(c.pr.checks)}</dd>` : ""}</dl>` : ""}
${button || act.hint ? `<div class="fy-act">${button}${act.hint ? `<p class="fy-hint">${escape(act.hint)}</p>` : ""}</div>` : ""}
${links ? `<p class="fy-links">${links}</p>` : ""}
</div>`;
}

function card(c, now) {
  const when = age(c.since, now);
  const meta = [`<span>${icon("git-branch")}<span class="fy-mono">${escape(c.repo)} / ${escape(c.worktree)}</span></span>`,
    c.pr ? `<span>${icon("git-pull-request")}PR #${escape(c.pr.number)}</span>` : "",
    when ? `<span>${icon("clock")}<span class="fy-sr">for </span>${when}</span>` : ""].join("");
  return `<li><button type="button" class="fy-card${c.kind === "epic" ? " callout" : ""}" data-key="${escape(c.key)}" aria-haspopup="dialog">
<span class="fy-t">${escape(c.title)}</span>
<span class="fy-meta">${meta}</span>
<span class="fy-row">${pill(c.status)}${checks(c)}</span></button></li>`;
}

// What waits on you on each page, for the header's tab counts. Reviews counts drafts ready for review
// until guided-review has an inbox of its own.
export const waiting = (b) => ({ board: b.reply.length, reviews: b.review.length, handsFree: b.reply.some((c) => c.kind === "hands-free") ? 1 : 0 });

// The header every page shares (UI.md): the logo, then a tab per page that is running, with what waits on you there.
// links are the other running pages, from pages.mjs; the board is this page, so its tab is always there.
const TABS = [
  { key: "board", label: "Board", icon: "layout-dashboard", count: "board" },
  { key: "reviews", label: "Reviews", icon: "git-pull-request", count: "reviews", page: "Guided review" },
  { key: "handsfree", label: "Hands-free", icon: "audio-lines", count: "handsFree", page: "Hands-free" },
];
export function header({ links = [], waits = {} } = {}) {
  const tabs = TABS.flatMap((t) => {
    const href = t.page ? links.find((l) => l.name === t.page)?.href : "/";
    if (!href) return [];
    const n = waits[t.count] ?? 0;
    return [`<a class="fy-tab" href="${escape(href)}"${t.page ? "" : ` aria-current="page"`} data-tab="${t.key}">${icon(t.icon)}${t.label}<span class="fy-count" data-count${n ? "" : " hidden"}>${n}<span class="fy-sr"> waiting on you</span></span></a>`];
  }).join("");
  return `<header class="fy-top"><div class="fy-bar"><span class="fy-brand"><span class="fy-mark">${icon("factory")}</span><span class="fy-name">Factory</span></span><nav class="fy-nav" aria-label="Factory pages">${tabs}</nav></div></header>`;
}

// The part that refreshes: the summary row, the repo filter and the four lanes. The summary carries the header's
// counts as data attributes, so the page can update its tabs too.
export function render(b, { now = Date.now(), repo = null } = {}) {
  const everything = LANES.flatMap((l) => b[l.key]);
  const repos = [...new Set(everything.map((c) => c.repo))].sort((x, y) => x.localeCompare(y));
  const only = repo && repos.includes(repo) ? repo : null;
  const lane = (k) => b[k].filter((c) => !only || c.repo === only);
  const n = (k) => lane(k).length;
  const w = waiting(b);

  const oldest = lane("reply").reduce((m, c) => (c.since != null && (m == null || c.since < m) ? c.since : m), null);
  const STATS = { reply: "Wait on you", review: "Ready for review", working: "Working", tidy: "Done, tidy up" };
  const stats = LANES.map((l) => `<div class="fy-stat${l.key === "reply" && n("reply") ? " wait" : ""}"><span>${icon(LANE_ICON[l.key])}${STATS[l.key]}</span><p><b>${n(l.key)}</b>${
    l.key === "reply" && oldest != null ? `<small>longest ${age(oldest, now, true)}</small>` : ""}</p></div>`).join("");
  const chip = (href, label, count, on, hot) => `<a class="fy-chip" href="${href}"${on ? ` aria-current="true"` : ""}>${hot ? `<span class="fy-dot" aria-hidden="true"></span>` : ""}${label} <b>${count}</b></a>`;
  const chips = repos.length > 1 ? `<nav class="fy-filters" aria-label="Filter by repo">${chip("?", "All repos", everything.length, !only)}${repos.map((r) =>
    chip(`?repo=${encodeURIComponent(r)}`, escape(r), everything.filter((c) => c.repo === r).length, r === only, b.reply.some((c) => c.repo === r))).join("")}</nav>` : "";

  // Below 720px one lane shows at a time under these tabs. A phone opens on the first lane with cards; the page keeps the one picked.
  const first = (LANES.find((l) => n(l.key)) ?? LANES[0]).key;
  const tabs = LANES.map((l) => `<button type="button" class="fy-ltab ${l.key}${n(l.key) ? "" : " zero"}" data-lane="${l.key}" aria-pressed="${l.key === first}" aria-controls="fy-c-${l.key}"><b>${n(l.key)}</b>${l.name}</button>`).join("");
  const lanes = LANES.map((l) => {
    const cs = lane(l.key);
    return `<section class="fy-lane ${l.key}" id="fy-c-${l.key}" aria-labelledby="fy-h-${l.key}">
<h2 class="fy-lhead" id="fy-h-${l.key}">${icon(LANE_ICON[l.key])}${l.long} <span class="fy-n">${cs.length}</span></h2>
${cs.length ? `<ul class="fy-cards">${cs.map((c) => card(c, now)).join("\n")}</ul>` : `<p class="fy-empty">${l.empty}</p>`}
</section>`;
  }).join("\n");
  const details = LANES.flatMap((l) => lane(l.key)).map((c) => `<template data-detail="${escape(c.key)}">${detail(c, now)}</template>`).join("\n");

  return `<div class="fy-summary" data-board="${w.board}" data-reviews="${w.reviews}" data-handsfree="${w.handsFree}">
<div class="fy-stats">${stats}</div>
${chips}
</div>
<nav class="fy-ltabs" aria-label="Lanes">${tabs}</nav>
<div class="fy-lanes">
${lanes}
</div>
${details}`;
}

// The shared tokens are a verbatim copy of UI.md's block; the repo-root test fails when they drift.
export const STYLES = `
/* ui-tokens:start */
:root {
  --bg: #f7f7f8; --surface: #ffffff; --sunk: #f0f0f2; --hover: #f4f4f6;
  --fg: #17171c; --mut: #63636e; --faint: #6b6b76; --bd: #e3e3e8; --bd-strong: #d0d0d7;
  --accent: #4b45d6; --accent-fg: #ffffff; --accent-soft: #ecebfc; --accent-line: #c9c6f5;
  --wait: #9a5a00; --wait-bg: #fcf0d6; --ok: #157a3d; --ok-bg: #ddf3e5;
  --fail: #b42323; --fail-bg: #fce4e4; --idle: #5f5f6b; --idle-bg: #eeeef1;
  --scrim: rgb(12 12 15 / .4); --shadow: 0 1px 2px rgb(20 20 30 / .05); --shadow-lg: 0 1px 2px rgb(20 20 30 / .05), 0 12px 32px rgb(20 20 30 / .12);
  --font: "Instrument Sans", ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
  --mono: ui-monospace, "Cascadia Code", "SF Mono", Menlo, Consolas, monospace;
  --t-xs: 11.5px; --t-sm: 12.5px; --t-base: 14px; --t-lg: 16px; --t-xl: 19px; --t-2xl: 22px;
  --s-1: 4px; --s-2: 8px; --s-3: 12px; --s-4: 16px; --s-5: 20px; --s-6: 24px;
  --r-sm: 4px; --r: 6px; --r-lg: 8px; --r-full: 999px;
  color-scheme: light;
}
@media (prefers-color-scheme: dark) {
  :root:not([data-theme="light"]) {
    --bg: #0c0c0f; --surface: #141418; --sunk: #1a1a1f; --hover: #1d1d23;
    --fg: #ededf0; --mut: #a2a2ad; --faint: #8b8b97; --bd: #26262d; --bd-strong: #34343c;
    --accent: #9893ff; --accent-fg: #0c0c0f; --accent-soft: #1f1d3c; --accent-line: #3b3778;
    --wait: #f2b84b; --wait-bg: #33260b; --ok: #5ccf88; --ok-bg: #0f2a1a;
    --fail: #f47c7c; --fail-bg: #361515; --idle: #a2a2ad; --idle-bg: #222228;
    --scrim: rgb(0 0 0 / .6); --shadow: 0 1px 2px rgb(0 0 0 / .4); --shadow-lg: 0 1px 2px rgb(0 0 0 / .4), 0 12px 32px rgb(0 0 0 / .5);
    color-scheme: dark;
  }
}
:root[data-theme="dark"] {
  --bg: #0c0c0f; --surface: #141418; --sunk: #1a1a1f; --hover: #1d1d23;
  --fg: #ededf0; --mut: #a2a2ad; --faint: #8b8b97; --bd: #26262d; --bd-strong: #34343c;
  --accent: #9893ff; --accent-fg: #0c0c0f; --accent-soft: #1f1d3c; --accent-line: #3b3778;
  --wait: #f2b84b; --wait-bg: #33260b; --ok: #5ccf88; --ok-bg: #0f2a1a;
  --fail: #f47c7c; --fail-bg: #361515; --idle: #a2a2ad; --idle-bg: #222228;
  --scrim: rgb(0 0 0 / .6); --shadow: 0 1px 2px rgb(0 0 0 / .4); --shadow-lg: 0 1px 2px rgb(0 0 0 / .4), 0 12px 32px rgb(0 0 0 / .5);
  color-scheme: dark;
}
/* ui-tokens:end */
.fy { color: var(--fg); background: var(--bg); font: 400 var(--t-base)/1.45 var(--font); -webkit-font-smoothing: antialiased; }
.fy *, .fy *::before, .fy *::after { box-sizing: border-box; }
:where(.fy) :where(p, h1, h2, ul) { margin: 0; padding: 0; }
:where(.fy) a { color: inherit; }
:where(.fy) button { font: inherit; color: inherit; }
.fy :focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; border-radius: var(--r-sm); }
.fy-sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
.fy-mono { font-family: var(--mono); font-size: 12px; }
.ic { width: 16px; height: 16px; flex: none; fill: none; stroke: currentColor; stroke-width: 1.75; stroke-linecap: round; stroke-linejoin: round; }

/* Header */
.fy-top { position: sticky; top: 0; z-index: 5; background: var(--surface); border-bottom: 1px solid var(--bd); padding-top: env(safe-area-inset-top, 0px); }
.fy-bar { display: flex; align-items: center; gap: var(--s-5); height: 52px; max-width: 1280px; margin: 0 auto; padding: 0 max(20px, env(safe-area-inset-right, 0px)) 0 max(20px, env(safe-area-inset-left, 0px)); }
.fy-brand { display: flex; align-items: center; gap: var(--s-2); font-weight: 650; letter-spacing: -.015em; white-space: nowrap; }
.fy-mark { width: 24px; height: 24px; border-radius: var(--r); background: var(--accent); color: var(--accent-fg); display: grid; place-items: center; }
.fy-mark .ic { width: 14px; height: 14px; }
.fy-nav { display: flex; gap: 2px; align-self: stretch; min-width: 0; }
.fy-tab { display: flex; align-items: center; gap: 7px; padding: 0 10px; color: var(--mut); font-weight: 500; position: relative; white-space: nowrap; text-decoration: none; }
.fy-tab:hover, .fy-tab[aria-current] { color: var(--fg); }
.fy-tab[aria-current]::after { content: ""; position: absolute; left: 8px; right: 8px; bottom: -1px; height: 2px; border-radius: 2px; background: var(--accent); }
.fy-count { font-size: 11px; font-weight: 600; min-width: 18px; height: 18px; padding: 0 5px; border-radius: var(--r-full); display: inline-grid; place-items: center; background: var(--wait-bg); color: var(--wait); font-variant-numeric: tabular-nums; }
.fy-count[hidden] { display: none; }
.fy-updated { display: flex; flex-wrap: wrap; align-items: center; gap: var(--s-1) var(--s-3); color: var(--mut); font-size: var(--t-sm); padding-top: var(--s-4); }
.fy-updated a { display: inline-flex; align-items: center; gap: var(--s-1); text-underline-offset: 3px; }
.fy-updated .ic { width: 13px; height: 13px; }
.fy-updated time { font-variant-numeric: tabular-nums; }
.fy-warn { margin-top: var(--s-3); font-size: 13px; color: var(--wait); background: var(--wait-bg); border-radius: var(--r-lg); padding: var(--s-2) var(--s-3); }

/* Pills and buttons */
.fy-pill { display: inline-flex; align-items: center; gap: var(--s-1); font-size: var(--t-xs); font-weight: 600; height: 20px; padding: 0 7px; border-radius: var(--r-sm); white-space: nowrap; }
.fy-pill .ic { width: 12px; height: 12px; }
.fy-pill.wait { color: var(--wait); background: var(--wait-bg); } .fy-pill.ok { color: var(--ok); background: var(--ok-bg); }
.fy-pill.fail { color: var(--fail); background: var(--fail-bg); } .fy-pill.idle { color: var(--idle); background: var(--idle-bg); }
.fy-pill.act { color: var(--accent); background: var(--accent-soft); }
.fy-btn { display: inline-flex; align-items: center; justify-content: center; gap: 6px; height: 40px; padding: 0 14px; border-radius: var(--r); border: 1px solid var(--bd-strong); background: var(--surface); color: var(--fg); font-size: var(--t-base); font-weight: 500; text-decoration: none; cursor: pointer; box-shadow: var(--shadow); white-space: nowrap; min-width: 0; }
.fy-btn.primary { background: var(--accent); color: var(--accent-fg); border-color: var(--accent); }
.fy-btn.primary:hover { background: color-mix(in srgb, var(--accent) 88%, var(--fg)); }
.fy-btn .fy-mono { overflow: hidden; text-overflow: ellipsis; }

/* Summary row */
.fy-summary { display: grid; gap: var(--s-3); padding-top: var(--s-4); }
.fy-stats { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); background: var(--surface); border: 1px solid var(--bd); border-radius: var(--r-lg); box-shadow: var(--shadow); }
.fy-stat { display: grid; align-content: start; gap: var(--s-1); padding: var(--s-3) var(--s-4); border-left: 1px solid var(--bd); min-width: 0; }
.fy-stat:first-child { border-left: 0; }
.fy-stat p { display: flex; align-items: baseline; flex-wrap: wrap; gap: 0 var(--s-2); }
.fy-stat b { font-size: var(--t-2xl); font-weight: 600; letter-spacing: -.02em; line-height: 1.1; font-variant-numeric: tabular-nums; }
.fy-stat span { display: flex; align-items: center; gap: 6px; color: var(--mut); font-size: var(--t-sm); }
.fy-stat small { color: var(--mut); font-size: var(--t-sm); }
.fy-stat.wait b { color: var(--wait); }
.fy-filters { display: flex; gap: 6px; overflow-x: auto; scrollbar-width: none; padding: 2px; }
.fy-filters::-webkit-scrollbar { display: none; }
.fy-chip { flex: none; height: 28px; padding: 0 12px; border-radius: var(--r-full); border: 1px solid var(--bd); background: var(--surface); font-size: var(--t-sm); font-weight: 500; color: var(--mut); display: inline-flex; align-items: center; gap: 6px; text-decoration: none; }
.fy-chip:hover { color: var(--fg); border-color: var(--bd-strong); }
.fy-chip b { font-weight: 500; font-variant-numeric: tabular-nums; }
.fy-chip[aria-current] { background: var(--fg); color: var(--bg); border-color: var(--fg); }
.fy-dot { width: 6px; height: 6px; border-radius: 50%; background: var(--wait); flex: none; }

/* Lanes: 4 across, 2 below 1040px, 1 below 720px */
.fy-lanes { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 14px; align-items: start; padding-top: var(--s-5); }
.fy-lane { display: grid; gap: var(--s-2); min-width: 0; }
.fy-lhead { display: flex; align-items: center; gap: 7px; padding: 0 2px 6px; border-bottom: 1px solid var(--bd); font-size: 13px; font-weight: 600; }
.fy-lane.reply .fy-lhead .ic { color: var(--wait); } .fy-lane.review .fy-lhead .ic { color: var(--accent); }
.fy-lane.working .fy-lhead .ic { color: var(--mut); } .fy-lane.tidy .fy-lhead .ic { color: var(--ok); }
.fy-n { margin-left: auto; color: var(--mut); font-size: 12px; font-weight: 500; font-variant-numeric: tabular-nums; }
.fy-cards { list-style: none; display: grid; gap: var(--s-2); }
.fy-card { width: 100%; display: grid; gap: var(--s-2); padding: var(--s-3); text-align: left; cursor: pointer; background: var(--surface); border: 1px solid var(--bd); border-radius: var(--r-lg); box-shadow: var(--shadow); min-width: 0; }
.fy-card:hover { border-color: var(--bd-strong); }
.fy-card.callout { background: var(--accent-soft); border-color: var(--accent-line); }
.fy-t { font-weight: 550; line-height: 1.35; display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; overflow-wrap: anywhere; }
.fy-meta { display: flex; flex-wrap: nowrap; align-items: center; gap: var(--s-3); color: var(--mut); font-size: 12px; min-width: 0; }
.fy-meta > span { display: inline-flex; align-items: center; gap: 5px; flex: none; }
.fy-meta > span:first-child { flex: 0 1 auto; min-width: 0; }
.fy-meta .ic { width: 13px; height: 13px; }
.fy-meta .fy-mono { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.fy-row { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.fy-empty { padding: 20px 12px; text-align: center; color: var(--mut); font-size: 13px; border: 1px dashed var(--bd-strong); border-radius: var(--r-lg); }
.fy-ltabs { display: none; }
@media (max-width: 1039.98px) { .fy-lanes { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
/* Phone: one lane at a time; tap a tab or swipe. The tabs stick under the header and carry the counts. */
@media (max-width: 719.98px) {
  .fy-lane { position: relative; }
  .fy-bar { gap: var(--s-3); padding-left: max(12px, env(safe-area-inset-left, 0px)); padding-right: max(12px, env(safe-area-inset-right, 0px)); }
  .fy-name { display: none; }
  .fy-nav { flex: 1; }
  .fy-tab { flex: 1 1 0; justify-content: center; gap: 5px; padding: 0 2px; font-size: 13px; }
  .fy-stats { display: none; }
  .fy-summary { padding-top: var(--s-3); }
  .fy-ltabs { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: var(--s-1); position: sticky; top: calc(52px + env(safe-area-inset-top, 0px)); z-index: 4;
    margin: var(--s-3) calc(-1 * max(12px, env(safe-area-inset-left, 0px))) 0; padding: var(--s-2) max(12px, env(safe-area-inset-left, 0px)); background: var(--bg); border-bottom: 1px solid var(--bd); }
  .fy-ltab { display: grid; justify-items: center; gap: 1px; padding: 6px 2px; border: 0; border-radius: var(--r); background: none; cursor: pointer; color: var(--mut); font-size: var(--t-sm); }
  .fy-ltab b { font-size: var(--t-lg); font-weight: 600; color: var(--fg); font-variant-numeric: tabular-nums; }
  .fy-ltab.reply:not(.zero) b { color: var(--wait); }
  .fy-ltab.zero b { color: var(--faint); font-weight: 500; }
  .fy-ltab[aria-pressed="true"] { background: var(--surface); color: var(--fg); box-shadow: var(--shadow), inset 0 0 0 1px var(--bd); }
  .fy-lanes { display: flex; gap: 16px; overflow-x: auto; scroll-snap-type: x mandatory; scrollbar-width: none; overscroll-behavior-x: contain; padding-top: var(--s-3); }
  .fy-lanes::-webkit-scrollbar { display: none; }
  .fy-lane { flex: 0 0 100%; scroll-snap-align: start; }
  .fy-lhead { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; padding: 0; border: 0; }
}
@media (max-width: 419.98px) { .fy-tab .ic { display: none; } }

/* Detail: a bottom sheet on a phone, a side drawer from 820px */
.fy-sheet { border: 0; padding: 0; margin: 0; max-width: none; max-height: none; background: transparent; color: var(--fg); }
.fy-sheet::backdrop { background: var(--scrim); }
.fy-panel { position: fixed; left: 0; right: 0; bottom: 0; max-height: 88vh; overflow: auto; background: var(--surface); border-top: 1px solid var(--bd); border-radius: 12px 12px 0 0; box-shadow: var(--shadow-lg);
  padding: 10px max(16px, env(safe-area-inset-right, 0px)) calc(20px + env(safe-area-inset-bottom, 0px)) max(16px, env(safe-area-inset-left, 0px)); }
.fy-grab { width: 36px; height: 4px; border-radius: 2px; background: var(--bd-strong); margin: 0 auto 12px; }
@media (min-width: 820px) {
  .fy-panel { left: auto; top: 0; width: 440px; max-height: none; border-radius: 0; border-top: 0; border-left: 1px solid var(--bd); padding: 20px 24px; }
  .fy-grab { display: none; }
}
@media (prefers-reduced-motion: no-preference) {
  .fy-sheet[open] .fy-panel { animation: fy-rise .18s ease-out; }
  @media (min-width: 820px) { .fy-sheet[open] .fy-panel { animation-name: fy-slide; } }
}
@keyframes fy-rise { from { transform: translateY(24px); opacity: 0; } }
@keyframes fy-slide { from { transform: translateX(24px); opacity: 0; } }
.fy-detail { display: grid; gap: 14px; align-content: start; }
.fy-dhead { display: flex; align-items: center; justify-content: space-between; gap: var(--s-2); }
.fy-detail h2 { font-size: var(--t-xl); line-height: 1.3; font-weight: 650; letter-spacing: -.02em; text-wrap: pretty; overflow-wrap: anywhere; }
.fy-where { margin-top: -6px; color: var(--mut); font-size: 13px; overflow-wrap: anywhere; }
.fy-detail blockquote { margin: 0; padding: 10px 12px; background: var(--sunk); border-radius: var(--r); font-size: 13.5px; overflow-wrap: anywhere; }
.fy-detail blockquote small { display: block; margin-top: 4px; color: var(--mut); font-size: 12px; }
.fy-detail dl { display: grid; grid-template-columns: max-content minmax(0, 1fr); gap: 8px 16px; margin: 0; font-size: 13px; }
.fy-detail dt { color: var(--mut); }
.fy-detail dd { margin: 0; min-width: 0; overflow-wrap: anywhere; }
.fy-act { display: grid; gap: 6px; }
.fy-hint { color: var(--mut); font-size: 12px; }
.fy-x { width: 32px; height: 32px; border-radius: var(--r); border: 1px solid var(--bd); background: var(--surface); cursor: pointer; display: grid; place-items: center; flex: none; }
.fy-x:hover { background: var(--hover); }
.fy-links { display: flex; flex-wrap: wrap; gap: 4px 16px; font-size: 13px; }
.fy-links a { color: var(--mut); text-underline-offset: 3px; }
.fy-links a:hover { color: var(--fg); }
`;
