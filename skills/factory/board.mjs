// Turns what Orca, its inbox, hands-free and GitHub's epics report into four lifecycle lanes of cards, and renders them as a kanban.
// Pure: server.mjs gathers the data on each request and passes it in.
// The markup and STYLES are scoped under .fy.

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

function checks(c, { full = false } = {}) {
  const s = c.pr?.sum;
  if (!c.pr) return "";
  if (!s) return `<span class="fy-checks">No checks</span>`;
  const tone = s.failed ? " failed" : s.passed === s.total ? " ok" : "";
  const seg = (cls, n) => (n ? `<span class="fy-seg ${cls}" style="flex-grow:${n}"></span>` : "");
  const short = s.failed ? `${s.failed} failed` : `${s.passed}/${s.total}`;
  return `<span class="fy-checks${tone}"><span class="fy-meter" aria-hidden="true">${seg("pass", s.passed)}${seg("fail", s.failed)}${seg("wait", s.total - s.passed - s.failed)}</span>${
    full ? `<span>${escape(c.pr.checks)}</span>` : `<span class="fy-sr">Checks: ${escape(c.pr.checks)}</span><span aria-hidden="true">${short}</span>`}</span>`;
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
<div class="fy-dhead"><span class="fy-tag ${c.lane}"><span class="fy-dot ${c.lane}" aria-hidden="true"></span>${tag}</span><button type="button" class="fy-x" data-close aria-label="Close"><svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path d="M3 3l8 8M11 3l-8 8" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg></button></div>
<h2 id="fy-dtitle">${escape(c.title)}</h2>
<p class="fy-where"><span class="fy-mono">${escape(c.repo)} / ${escape(c.worktree)}</span>${when}</p>
${c.message ? `<blockquote><p>${escape(c.message)}</p><small>Last message from the agent</small></blockquote>` : ""}
${c.task || c.pr ? `<dl>${c.task ? `<dt>Task</dt><dd class="fy-mono">${escape(c.task)}</dd>` : ""}${c.pr ? `<dt>PR</dt><dd>#${escape(c.pr.number)} · ${escape(c.pr.state)}</dd><dt>Checks</dt><dd>${checks(c, { full: true })}</dd>` : ""}</dl>` : ""}
${button || act.hint ? `<div class="fy-act">${button}${act.hint ? `<p class="fy-hint">${escape(act.hint)}</p>` : ""}</div>` : ""}
${links ? `<p class="fy-links">${links}</p>` : ""}
</div>`;
}

function card(c, now) {
  const foot = [c.lane === "reply" ? `<span class="fy-who">${escape(c.status)}</span>` : "", c.stale ? `<span class="fy-stale">Stale</span>` : "", c.pr ? `<span>PR #${escape(c.pr.number)}</span>` : "", checks(c)].join("");
  const when = age(c.since, now);
  return `<li><button type="button" class="fy-card" data-key="${escape(c.key)}" aria-haspopup="dialog">
<span class="fy-top1"><span class="fy-mono">${escape(c.repo)} / ${escape(c.worktree)}</span>${when ? `<span class="fy-age"><span class="fy-sr">for </span>${when}</span>` : ""}</span>
<span class="fy-t">${escape(c.title)}</span>${foot ? `<span class="fy-foot">${foot}</span>` : ""}</button></li>`;
}

// The part that refreshes: the lead line and counts, the repo filter, the tabs and the four columns.
export function render(b, { now = Date.now(), repo = null } = {}) {
  const everything = LANES.flatMap((l) => b[l.key]);
  const repos = [...new Set(everything.map((c) => c.repo))].sort((x, y) => x.localeCompare(y));
  const only = repo && repos.includes(repo) ? repo : null;
  const lane = (k) => b[k].filter((c) => !only || c.repo === only);
  const n = (k) => lane(k).length;

  const reply = lane("reply");
  const oldest = reply.reduce((m, c) => (c.since != null && (m == null || c.since < m) ? c.since : m), null);
  const lead = reply.length ? `<strong><span class="fy-dot reply" aria-hidden="true"></span>${reply.length} waiting on you</strong>${oldest != null ? `<span class="fy-sub">longest ${age(oldest, now, true)}</span>` : ""}`
    : n("review") ? `<strong><span class="fy-dot review" aria-hidden="true"></span>${n("review")} ready for review</strong><span class="fy-sub">no one is waiting on you</span>`
    : everything.length ? `<strong>Nothing needs you</strong>`
    : `<strong>All clear</strong><span class="fy-sub">No agents are running and nothing is waiting.</span>`;
  const shown = (l) => !(l.key === "reply" && reply.length) && !(l.key === "review" && !reply.length && n("review"));
  const counts = LANES.filter(shown).map((l) => `<span><span class="fy-dot ${l.key}" aria-hidden="true"></span><b>${n(l.key)}</b> ${l.long.toLowerCase()}</span>`).join("");
  const chip = (href, label, count, on, hot) => `<a class="fy-chip" href="${href}"${on ? ` aria-current="true"` : ""}>${hot ? `<span class="fy-dot reply" aria-hidden="true"></span>` : ""}${label} <b>${count}</b></a>`;
  const chips = repos.length > 1 ? `<nav class="fy-filters" aria-label="Filter by repo">${chip("?", "All repos", everything.length, !only)}${repos.map((r) =>
    chip(`?repo=${encodeURIComponent(r)}`, escape(r), everything.filter((c) => c.repo === r).length, r === only, b.reply.some((c) => c.repo === r))).join("")}</nav>` : "";

  // A phone opens on the most urgent lane with something in it; the page keeps whichever tab the person picked.
  const first = (LANES.find((l) => n(l.key)) ?? LANES[0]).key;
  const tabs = LANES.map((l) => `<button type="button" class="fy-tab${n(l.key) ? "" : " zero"}" data-lane="${l.key}" aria-pressed="${l.key === first}" aria-controls="fy-c-${l.key}"><b>${n(l.key) ? `<span class="fy-dot ${l.key}" aria-hidden="true"></span>` : ""}${n(l.key)}</b>${l.name}</button>`).join("");
  const cols = LANES.map((l) => {
    const cs = lane(l.key);
    return `<section class="fy-col" id="fy-c-${l.key}" aria-labelledby="fy-h-${l.key}">
<h2 class="fy-chead" id="fy-h-${l.key}"><span class="fy-dot ${l.key}" aria-hidden="true"></span>${l.long} <span class="fy-n">${cs.length}</span></h2>
${cs.length ? `<ul class="fy-cards">${cs.map((c) => card(c, now)).join("\n")}</ul>` : `<p class="fy-empty">${l.empty}</p>`}
</section>`;
  }).join("\n");
  const details = LANES.flatMap((l) => lane(l.key)).map((c) => `<template data-detail="${escape(c.key)}">${detail(c, now)}</template>`).join("\n");

  return `<div class="fy-summary">
<p class="fy-lead" aria-live="polite">${lead}</p>
<p class="fy-counts">${counts}</p>
${chips}
</div>
<nav class="fy-tabs" aria-label="Columns">${tabs}</nav>
<div class="fy-track"${LANES.some((l) => n(l.key)) ? "" : ` tabindex="0" role="region" aria-label="Empty columns"`}>
${cols}
</div>
${details}`;
}

// One neutral design language: zinc greys, one colour per lane used only on dots, counts and the lead line.
const DARK = `--fy-bg: #09090b; --fy-surface: #141416; --fy-sunken: #0f0f11; --fy-hover: #1c1c1f; --fy-border: #27272a; --fy-border-strong: #3f3f46;
  --fy-text: #fafafa; --fy-muted: #a1a1aa; --fy-faint: #8e8e98;
  --fy-reply: #fbbf24; --fy-reply-dot: #f59e0b; --fy-reply-bg: #2d2008; --fy-review: #c4b5fd; --fy-review-dot: #8b5cf6; --fy-review-bg: #241a3d;
  --fy-working-dot: #3b82f6; --fy-tidy-dot: #71717a;
  --fy-pass: #4ade80; --fy-pass-bar: #22c55e; --fy-fail: #f87171; --fy-fail-bar: #ef4444; --fy-wait-bar: #3f3f46;
  --fy-focus: #60a5fa; --fy-scrim: rgba(0, 0, 0, .6); --fy-shadow: 0 1px 2px rgba(0,0,0,.4), 0 8px 24px rgba(0,0,0,.5); color-scheme: dark;`;
export const STYLES = `
:root {
  --fy-bg: #fafafa; --fy-surface: #ffffff; --fy-sunken: #f4f4f5; --fy-hover: #f4f4f5; --fy-border: #e4e4e7; --fy-border-strong: #d4d4d8;
  --fy-text: #18181b; --fy-muted: #52525b; --fy-faint: #6b6b74;
  --fy-reply: #b45309; --fy-reply-dot: #f59e0b; --fy-reply-bg: #fef3c7; --fy-review: #6d28d9; --fy-review-dot: #8b5cf6; --fy-review-bg: #ede9fe;
  --fy-working-dot: #3b82f6; --fy-tidy-dot: #a1a1aa;
  --fy-pass: #15803d; --fy-pass-bar: #22c55e; --fy-fail: #b91c1c; --fy-fail-bar: #ef4444; --fy-wait-bar: #d4d4d8;
  --fy-focus: #2563eb; --fy-scrim: rgba(9, 9, 11, .4); --fy-shadow: 0 1px 2px rgba(0,0,0,.04), 0 8px 24px rgba(0,0,0,.08);
  color-scheme: light;
}
@media (prefers-color-scheme: dark) { :root:not([data-theme="light"]) { ${DARK} } }
:root[data-theme="dark"] { ${DARK} }
.fy { color: var(--fy-text); background: var(--fy-bg); font: 400 14px/1.5 Geist, "Segoe UI", system-ui, -apple-system, sans-serif; -webkit-font-smoothing: antialiased; }
.fy *, .fy *::before, .fy *::after { box-sizing: border-box; }
:where(.fy) :where(p, h1, h2, ul) { margin: 0; padding: 0; }
:where(.fy) a { color: inherit; }
:where(.fy) button { font: inherit; color: inherit; }
.fy :focus-visible { outline: 2px solid var(--fy-focus); outline-offset: 2px; border-radius: 6px; }
.fy-sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
.fy-mono { font-family: "Geist Mono", ui-monospace, "Cascadia Mono", Consolas, monospace; font-size: 12.5px; }

.fy-dot { display: inline-block; width: 8px; height: 8px; border-radius: 50%; flex: none; background: var(--fy-tidy-dot); }
.fy-dot.reply { background: var(--fy-reply-dot); } .fy-dot.review { background: var(--fy-review-dot); } .fy-dot.working { background: var(--fy-working-dot); }

.fy-top { padding-block: 16px 0; }
.fy-brand { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 4px 12px; }
.fy-brand h1 { font-size: 15px; font-weight: 600; letter-spacing: -.01em; }
.fy-brand p { display: flex; flex-wrap: wrap; gap: 4px 12px; color: var(--fy-faint); font-size: 12px; }
.fy-brand a { color: var(--fy-muted); text-underline-offset: 3px; }
.fy-brand time { font-variant-numeric: tabular-nums; }
.fy-warn { margin-top: 12px; font-size: 13px; color: var(--fy-reply); background: var(--fy-reply-bg); border-radius: 8px; padding: 8px 12px; }

.fy-summary { padding-bottom: 12px; border-bottom: 1px solid var(--fy-border); }
.fy-lead { display: flex; align-items: baseline; flex-wrap: wrap; gap: 4px 10px; margin-top: 14px; }
.fy-lead strong { display: inline-flex; align-items: center; gap: 8px; font-size: 22px; line-height: 1.2; font-weight: 600; letter-spacing: -.02em; }
.fy-lead strong .fy-dot { width: 10px; height: 10px; }
.fy-sub { color: var(--fy-muted); }
.fy-counts { display: flex; flex-wrap: wrap; gap: 4px 14px; margin-top: 6px; color: var(--fy-muted); font-size: 13px; }
.fy-counts:empty { display: none; }
.fy-counts span { display: inline-flex; align-items: center; gap: 6px; }
.fy-counts b { color: var(--fy-text); font-weight: 600; font-variant-numeric: tabular-nums; }
.fy-filters { display: flex; gap: 6px; margin-top: 12px; overflow-x: auto; scrollbar-width: none; padding: 2px; }
.fy-filters::-webkit-scrollbar { display: none; }
.fy-chip { flex: none; height: 30px; padding: 0 12px; border-radius: 999px; border: 1px solid var(--fy-border); background: var(--fy-surface); font-size: 13px; color: var(--fy-muted); display: inline-flex; align-items: center; gap: 6px; text-decoration: none; }
.fy-chip:hover { border-color: var(--fy-border-strong); }
.fy-chip b { font-weight: 500; color: var(--fy-faint); font-variant-numeric: tabular-nums; }
.fy-chip[aria-current] { background: var(--fy-text); color: var(--fy-bg); border-color: var(--fy-text); }
.fy-chip[aria-current] b { color: inherit; opacity: .75; }
.fy-chip .fy-dot { width: 6px; height: 6px; }

/* Phone: one column at a time, swipe or tap a tab. Desktop: all four side by side. */
.fy-tabs { position: sticky; top: env(safe-area-inset-top, 0px); z-index: 2; display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 4px; padding: 8px 0; background: var(--fy-bg); border-bottom: 1px solid var(--fy-border); }
.fy-tab { display: grid; justify-items: center; gap: 1px; padding: 6px 2px; border: 0; border-radius: 8px; background: none; cursor: pointer; color: var(--fy-muted); font-size: 12px; }
.fy-tab b { display: inline-flex; align-items: center; gap: 5px; font-size: 17px; font-weight: 600; color: var(--fy-text); font-variant-numeric: tabular-nums; }
.fy-tab[aria-pressed="true"] { background: var(--fy-surface); box-shadow: inset 0 0 0 1px var(--fy-border); color: var(--fy-text); }
.fy-tab.zero b { color: var(--fy-faint); font-weight: 500; }
.fy-track { display: flex; gap: 16px; overflow-x: auto; scroll-snap-type: x mandatory; scrollbar-width: none; padding-top: 14px; overscroll-behavior-x: contain; }
.fy-track::-webkit-scrollbar { display: none; }
.fy-col { position: relative; flex: 0 0 100%; scroll-snap-align: start; min-width: 0; }
.fy-chead { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
.fy-n { color: var(--fy-faint); font-weight: 500; font-variant-numeric: tabular-nums; }
.fy-cards { list-style: none; display: grid; gap: 8px; }
.fy-card { width: 100%; display: grid; gap: 8px; padding: 12px 14px; text-align: left; cursor: pointer; background: var(--fy-surface); border: 1px solid var(--fy-border); border-radius: 10px; }
.fy-card:hover { border-color: var(--fy-border-strong); }
.fy-top1 { display: flex; justify-content: space-between; gap: 10px; color: var(--fy-faint); font-size: 12px; min-width: 0; }
.fy-top1 .fy-mono { font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.fy-age { flex: none; font-variant-numeric: tabular-nums; }
.fy-t { font-weight: 500; line-height: 1.4; display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; overflow-wrap: anywhere; }
.fy-foot { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 12px; color: var(--fy-muted); font-size: 12px; }
.fy-who { color: var(--fy-reply); font-weight: 500; }
.fy-stale { padding: 0 6px; border-radius: 4px; background: var(--fy-reply-bg); color: var(--fy-reply); font-weight: 500; }
.fy-empty { display: grid; place-items: center; text-align: center; padding: 28px 16px; color: var(--fy-faint); font-size: 13px; border: 1px dashed var(--fy-border-strong); border-radius: 10px; }
@media (min-width: 900px) {
  .fy-tabs { display: none; }
  .fy-track { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; overflow: visible; padding-top: 20px; }
  .fy-col { background: var(--fy-sunken); border: 1px solid var(--fy-border); border-radius: 12px; padding: 10px; align-self: start; }
  .fy-chead { position: static; width: auto; height: auto; overflow: visible; clip-path: none; white-space: normal; display: flex; align-items: center; gap: 8px; margin: 2px 4px 10px; font-size: 13px; font-weight: 600; }
}

.fy-checks { display: inline-flex; align-items: center; gap: 8px; color: var(--fy-muted); font-size: 12px; min-width: 0; }
.fy-checks.failed { color: var(--fy-fail); }
.fy-checks.ok { color: var(--fy-pass); }
.fy-meter { display: inline-flex; width: 44px; height: 4px; border-radius: 2px; overflow: hidden; background: var(--fy-wait-bar); flex: none; gap: 1px; }
.fy-seg { display: block; height: 100%; }
.fy-seg.pass { background: var(--fy-pass-bar); } .fy-seg.fail { background: var(--fy-fail-bar); } .fy-seg.wait { background: var(--fy-wait-bar); }

/* Detail: a bottom sheet on a phone, a side drawer on desktop */
.fy-sheet { border: 0; padding: 0; margin: 0; max-width: none; max-height: none; background: transparent; color: var(--fy-text); }
.fy-sheet::backdrop { background: var(--fy-scrim); }
.fy-panel { position: fixed; left: 0; right: 0; bottom: 0; max-height: 88vh; overflow: auto; background: var(--fy-surface); border-top: 1px solid var(--fy-border); border-radius: 14px 14px 0 0; box-shadow: var(--fy-shadow);
  padding: 10px max(16px, env(safe-area-inset-right, 0px)) calc(20px + env(safe-area-inset-bottom, 0px)) max(16px, env(safe-area-inset-left, 0px)); }
.fy-grab { width: 36px; height: 4px; border-radius: 2px; background: var(--fy-border-strong); margin: 0 auto 12px; }
@media (min-width: 900px) {
  .fy-panel { left: auto; top: 0; width: 440px; max-height: none; border-radius: 0; border-top: 0; border-left: 1px solid var(--fy-border); padding: 20px 24px; }
  .fy-grab { display: none; }
}
@media (prefers-reduced-motion: no-preference) {
  .fy-sheet[open] .fy-panel { animation: fy-rise .18s ease-out; }
  @media (min-width: 900px) { .fy-sheet[open] .fy-panel { animation-name: fy-slide; } }
}
@keyframes fy-rise { from { transform: translateY(24px); opacity: 0; } }
@keyframes fy-slide { from { transform: translateX(24px); opacity: 0; } }
.fy-detail { display: grid; gap: 14px; align-content: start; }
.fy-dhead { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.fy-tag { display: inline-flex; align-items: center; gap: 6px; height: 22px; padding: 0 8px; border-radius: 999px; font-size: 12px; font-weight: 500; white-space: nowrap; background: var(--fy-sunken); color: var(--fy-muted); border: 1px solid var(--fy-border); }
.fy-tag.reply { background: var(--fy-reply-bg); color: var(--fy-reply); border-color: transparent; }
.fy-tag.review { background: var(--fy-review-bg); color: var(--fy-review); border-color: transparent; }
.fy-detail h2 { font-size: 18px; line-height: 1.35; font-weight: 600; letter-spacing: -.01em; text-wrap: pretty; overflow-wrap: anywhere; }
.fy-where { margin-top: -6px; color: var(--fy-muted); font-size: 13px; overflow-wrap: anywhere; }
.fy-detail blockquote { margin: 0; padding: 10px 12px; background: var(--fy-sunken); border: 1px solid var(--fy-border); border-radius: 8px; font-size: 13.5px; overflow-wrap: anywhere; }
.fy-detail blockquote small { display: block; margin-top: 4px; color: var(--fy-faint); font-size: 12px; }
.fy-detail dl { display: grid; grid-template-columns: max-content minmax(0, 1fr); gap: 8px 16px; margin: 0; font-size: 13px; }
.fy-detail dt { color: var(--fy-faint); }
.fy-detail dd { margin: 0; min-width: 0; overflow-wrap: anywhere; }
.fy-act { display: grid; gap: 6px; }
.fy-hint { color: var(--fy-faint); font-size: 12px; }
.fy-btn { display: inline-flex; align-items: center; justify-content: center; gap: 6px; height: 40px; padding: 0 14px; border-radius: 8px; border: 1px solid var(--fy-border-strong); background: var(--fy-surface); color: var(--fy-text); font-size: 14px; font-weight: 500; text-decoration: none; cursor: pointer; white-space: nowrap; }
.fy-btn.primary { background: var(--fy-text); color: var(--fy-bg); border-color: var(--fy-text); }
.fy-btn.primary:hover { opacity: .9; }
.fy-btn .fy-mono { overflow: hidden; text-overflow: ellipsis; }
.fy-x { width: 32px; height: 32px; border-radius: 8px; border: 1px solid var(--fy-border); background: var(--fy-surface); cursor: pointer; display: grid; place-items: center; flex: none; }
.fy-x:hover { background: var(--fy-hover); }
.fy-links { display: flex; flex-wrap: wrap; gap: 4px 16px; font-size: 13px; }
.fy-links a { color: var(--fy-muted); text-underline-offset: 3px; }
.fy-links a:hover { color: var(--fy-text); }
`;
