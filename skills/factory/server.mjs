// Factory server: one read-only page of what runs where in Orca, and what needs the human.
// Every request reads Orca, its inbox, hands-free and guided-review afresh; only GitHub's epics are kept, for 5 minutes.
// Binds 127.0.0.1 only; `tailscale serve` exposes it on the tailnet over HTTPS.
// Restarts itself on the same port when one of this folder's .mjs files changes.
import http from "node:http";
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { fileURLToPath, pathToFileURL } from "node:url";
import { board, render, waiting, STYLES } from "./board.mjs";
import { icon, SPRITE } from "./icons.mjs";
import { header, otherPages } from "./pages.mjs";
import { servesLatest } from "./reload.mjs";
import { portHolder, tailscale } from "./tailscale.mjs";

export const PROJECT = "https://github.com/users/ITZSHOAIB/projects/1";
const REFRESH_MS = 10000;
const dir = path.dirname(fileURLToPath(import.meta.url));
const run = promisify(execFile);
const EPICS_MS = 5 * 60000;
const gh = async (...args) => JSON.parse((await run("gh", args, { maxBuffer: 64 << 20, timeout: 30000, windowsHide: true })).stdout);
const orca = async (...args) => JSON.parse((await run("orca", [...args, "--json"], { maxBuffer: 64 << 20, timeout: 20000, windowsHide: true })).stdout).result;

// What the page reads. Tests pass their own; a missing source reads as empty.
export const liveSources = {
  worktrees: async () => (await orca("worktree", "ps", "--limit", "500")).worktrees,
  // The short listing says which questions are handled; only the full one says when each was sent.
  inbox: async () => {
    const [short, full] = await Promise.all([orca("orchestration", "inbox", "--limit", "200"), orca("orchestration", "inbox", "--limit", "200", "--full").catch(() => null)]);
    return withTimes(short.messages, full?.messages);
  },
  // Hands-free answers GET /pending with its agent key; no state file means it isn't running.
  handsFree: async () => {
    const home = process.env.HANDS_FREE_HOME || path.join(os.homedir(), ".hands-free");
    let state;
    try { state = JSON.parse(fs.readFileSync(path.join(home, "state.json"), "utf8")); } catch { return null; }
    const res = await fetch(`http://127.0.0.1:${state.port}/pending`, { headers: { "x-agent-key": state.agentKey }, signal: AbortSignal.timeout(2000) });
    return (await res.json()).current;
  },
  epics: cached(EPICS_MS, () => readEpics(gh)),
  // The other pages behind the factory that are running, for the header. Not a board section.
  pages: (host) => otherPages("Factory", host),
  // guided-review stores reviews/<owner>-<repo>-pr-<n>.json next to this skill, and opens each in its inbox at /#<slug>;
  // see reviewBase.
  reviewPage: async () => {
    const reviews = path.join(fs.realpathSync(dir), "..", "guided-review", "reviews");
    if (!fs.existsSync(reviews)) return () => null;
    const base = await reviewBase();
    if (!base) return () => null;
    return (prUrl) => {
      const m = /github\.com\/([^/]+)\/([^/]+)\/pull\/(\d+)/.exec(prUrl ?? "");
      const slug = m && `${m[1]}-${m[2]}-pr-${m[3]}`.toLowerCase().replace(/[^a-z0-9.-]+/g, "-");
      return slug && fs.existsSync(path.join(reviews, `${slug}.json`)) ? `${base}/#${slug}` : null;
    };
  },
};

// Where guided-review's pages are: its tailnet HTTPS address while `tailscale serve` points 8475 at its
// local port 18475, else that local port. Null while nothing answers there as guided-review.
const REVIEW_LOCAL = "http://127.0.0.1:18475";
export async function reviewBase({ ts = tailscale, probe = fetch } = {}) {
  try {
    const res = await probe(`${REVIEW_LOCAL}/`, { method: "HEAD", signal: AbortSignal.timeout(1500) });
    if (res.headers.get("x-guided-review") !== "1") return null;
  } catch {
    return null;
  }
  try {
    const host = JSON.parse(ts(["status", "--json"])).Self.DNSName.replace(/\.$/, "");
    if (portHolder(JSON.parse(ts(["serve", "status", "--json"])), 8475) === REVIEW_LOCAL) return `https://${host}:8475`;
  } catch {}
  return REVIEW_LOCAL;
}

// Open epics and open PRs across the signed-in user's repos, one search each. No gh reads as empty.
export async function readEpics(gh) {
  try {
    const { login } = await gh("api", "user");
    const [issues, prs] = await Promise.all([
      gh("search", "issues", "--owner", login, "--label", "epic", "--state", "open", "--limit", "500", "--json", "number,title,body,labels,repository,url,updatedAt"),
      gh("search", "prs", "--owner", login, "--state", "open", "--limit", "500", "--json", "number,body,repository"),
    ]);
    return { issues, prs };
  } catch (e) {
    if (e.code === "ENOENT") return null;
    throw e;
  }
}

// Keeps what read() gave for ms, so the 10-second refresh doesn't hit GitHub each time. A failure is kept for failMs.
export function cached(ms, read, clock = Date.now, failMs = 60000) {
  let until = -Infinity, value;
  return () => {
    if (clock() < until) return value;
    until = clock() + ms;
    value = read().catch((e) => { until = clock() + failMs; throw e; });
    return value;
  };
}

// Adds each message's sent time from the full listing, matched by id.
export function withTimes(messages, full) {
  const at = new Map((full ?? []).map((m) => [m.id, m.created_at]));
  return messages.map((m) => (at.get(m.id) ? { ...m, createdAt: at.get(m.id) } : m));
}

const LABELS = { worktrees: "Orca's worktrees", inbox: "the orchestration inbox", handsFree: "hands-free", epics: "GitHub's epics", reviewPage: "guided-review" };

async function sections(sources, repo) {
  const names = Object.keys(LABELS);
  const got = await Promise.allSettled(names.map((n) => (sources[n] ? sources[n]() : null)));
  const data = Object.fromEntries(names.map((n, i) => [n, got[i].status === "fulfilled" ? got[i].value : null]));
  const warnings = names.filter((n, i) => got[i].status === "rejected")
    .map((n) => `<p class="fy-warn">Couldn't read ${LABELS[n]}, so it is missing below.</p>`);
  const b = board({ worktrees: data.worktrees ?? [], inbox: data.inbox ?? [], handsFree: data.handsFree, epics: data.epics, reviewPage: data.reviewPage ?? (() => null) });
  return { html: warnings.join("\n") + render(b, { repo }), waits: waiting(b) };
}

const page = ({ html, waits }, links) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="color-scheme" content="light dark">
<title>Factory</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Instrument+Sans:wght@400..700&display=swap">
<style>
${STYLES}
html, body { margin: 0; background: var(--bg); }
.fy-page { min-height: 100vh; }
.fy-wrap { max-width: 1280px; margin: 0 auto; padding-left: max(20px, env(safe-area-inset-left, 0px)); padding-right: max(20px, env(safe-area-inset-right, 0px)); padding-bottom: 40px; }
@media (max-width: 719.98px) { .fy-wrap { padding-left: max(12px, env(safe-area-inset-left, 0px)); padding-right: max(12px, env(safe-area-inset-right, 0px)); } }
</style>
</head>
<body>
${SPRITE}
<div class="fy fy-page">
${header("Factory", { links, waits })}
<div class="fy-wrap">
<main>
<h1 class="fy-sr">Factory board</h1>
<p class="fy-updated"><span>Updated <time id="fy-updated"></time> · every ${REFRESH_MS / 1000} s</span><a href="${PROJECT}">${icon("external-link")}Project board</a></p>
<div id="fy-board">
${html}
</div>
</main>
</div>
<dialog class="fy-sheet" id="fy-sheet" aria-labelledby="fy-dtitle"><div class="fy-panel"><div class="fy-grab" aria-hidden="true"></div><div id="fy-dbody"></div></div></dialog>
</div>
<script>
const main = document.getElementById("fy-board");
const sheet = document.getElementById("fy-sheet");
const stamp = () => { document.getElementById("fy-updated").textContent = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }); };
const phone = matchMedia("(max-width: 719.98px)");
const motion = () => (matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth");
let active = null, opener = null;

// The header's counts come with each fresh board, on its summary.
function counts() {
  const d = main.querySelector(".fy-summary")?.dataset;
  if (!d) return;
  document.querySelectorAll(".fy-tab[data-tab]").forEach((t) => {
    const c = t.querySelector("[data-count]"), n = Number(d[t.dataset.tab] ?? 0);
    c.firstChild.nodeValue = String(n);
    c.hidden = !n;
  });
}
// Phone: one lane at a time. A tap on a tab scrolls to its lane; a swipe moves the pressed tab along.
const track = () => main.querySelector(".fy-lanes");
const lanes = () => [...main.querySelectorAll(".fy-ltab")].map((t) => t.dataset.lane);
const mark = () => main.querySelectorAll(".fy-ltab").forEach((t) => t.setAttribute("aria-pressed", String(t.dataset.lane === active)));
function showLane(behavior) {
  const t = track();
  if (t && phone.matches) t.scrollTo({ left: lanes().indexOf(active) * (t.clientWidth + 16), behavior });
}
function wire() {
  // Keep the tab the person picked; otherwise start on the lane the server marked.
  if (!lanes().includes(active)) active = main.querySelector('.fy-ltab[aria-pressed="true"]')?.dataset.lane ?? null;
  mark();
  showLane("instant");
  track()?.addEventListener("scroll", (e) => {
    if (!phone.matches) return;
    const lane = lanes()[Math.round(e.target.scrollLeft / (e.target.clientWidth + 16))];
    if (lane && lane !== active) { active = lane; mark(); }
  }, { passive: true });
}
phone.addEventListener("change", () => showLane("instant"));
main.addEventListener("click", (e) => {
  const tab = e.target.closest(".fy-ltab");
  if (tab) { active = tab.dataset.lane; mark(); showLane(motion()); return; }
  const card = e.target.closest(".fy-card");
  if (card) open(card.dataset.key);
});

// Detail: the card's own template in a modal sheet; closing it puts focus back on the card.
const byKey = (sel, key) => [...main.querySelectorAll(sel)].find((el) => (el.dataset.key ?? el.dataset.detail) === key);
function open(key) {
  const tpl = byKey("template[data-detail]", key);
  if (!tpl) return;
  opener = key;
  document.getElementById("fy-dbody").replaceChildren(tpl.content.cloneNode(true));
  if (!sheet.open) sheet.showModal();
  sheet.querySelector("[data-close]")?.focus();
}
// On refresh an open detail shows the fresh data, with focus back on the same control.
// If its card left the board, close the detail rather than leave old data showing.
function reopen() {
  if (!byKey("template[data-detail]", opener)) return sheet.close();
  const f = document.activeElement, copy = f?.dataset?.copy, href = f?.getAttribute?.("href");
  open(opener);
  const again = [...sheet.querySelectorAll("[data-copy], a[href]")].find((el) => (copy && el.dataset.copy === copy) || (href && el.getAttribute("href") === href));
  again?.focus();
}
sheet.addEventListener("click", (e) => { if (e.target === sheet || e.target.closest("[data-close]")) sheet.close(); });
sheet.addEventListener("close", () => byKey(".fy-card", opener)?.focus());
// Read-only: a copy button only puts text on the clipboard.
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-copy]");
  if (!b) return;
  const label = b.innerHTML;
  navigator.clipboard?.writeText(b.dataset.copy).then(() => { b.textContent = "Copied"; setTimeout(() => (b.innerHTML = label), 1400); }, () => {});
});

// Swap in a fresh board every ${REFRESH_MS / 1000} seconds, keeping focus, the picked lane and an open detail.
let last = main.innerHTML;
stamp();
wire();
setInterval(async () => {
  try {
    const html = await (await fetch("/board" + location.search, { cache: "no-store" })).text();
    if (html !== last) {
      last = html;
      const f = main.contains(document.activeElement) ? document.activeElement : null;
      const same = f && (f.dataset.key ? (el) => el.dataset.key === f.dataset.key : f.dataset.lane ? (el) => el.dataset.lane === f.dataset.lane : (el) => el.getAttribute("href") === f.getAttribute("href"));
      main.innerHTML = html;
      counts();
      wire();
      if (same) [...main.querySelectorAll("[data-key], [data-lane], a[href]")].find(same)?.focus();
      if (sheet.open) reopen();
    }
    stamp();
  } catch {}
}, ${REFRESH_MS});
</script>
</body>
</html>
`;

// Answer only names that mean this machine: a rebound DNS name pointing at 127.0.0.1 gets nothing.
// tailscale serve passes the tailnet name through as Host.
const ownHost = (host = "") => /^(127\.0\.0\.1|localhost|[a-z0-9-]+\.[a-z0-9-]+\.ts\.net)(:\d+)?$/i.test(host);

export function factoryServer(sources = liveSources) {
  return http.createServer(async (req, res) => {
    if (!ownHost(req.headers.host)) {
      res.writeHead(403, { "content-type": "text/plain" });
      return res.end("Factory answers only on this machine and its tailnet name.\n");
    }
    if (req.method !== "GET" && req.method !== "HEAD") {
      res.writeHead(405, { allow: "GET, HEAD", "content-type": "text/plain" });
      return res.end("Factory is read-only.\n");
    }
    const { pathname } = new URL(req.url, "http://x");
    if (pathname !== "/" && pathname !== "/board") {
      res.writeHead(404, { "content-type": "text/plain" });
      return res.end("not found\n");
    }
    const headers = { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-factory": "1" };
    if (req.method === "HEAD") return res.writeHead(200, headers).end(); // factory.mjs asks "are you up?"; skip the reads
    const got = await sections(sources, new URL(req.url, "http://x").searchParams.get("repo"));
    if (pathname !== "/") return res.writeHead(200, headers).end(got.html);
    const links = sources.pages ? await sources.pages(req.headers.host).catch(() => []) : [];
    res.writeHead(200, headers).end(page(got, links));
  });
}

// Skills are installed as links; Node resolves the link for import.meta.url but not for argv[1].
if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href && servesLatest(import.meta.url)) {
  const server = factoryServer().listen(Number(process.argv[2] ?? 18477), "127.0.0.1", () => console.log(`http://127.0.0.1:${server.address().port}/`));
}
