// Factory server: one read-only page of what runs where in Orca, and what needs the human.
// Every request reads Orca, its inbox, hands-free and guided-review afresh; nothing is stored.
// Binds 127.0.0.1 only; `tailscale serve` exposes it on the tailnet over HTTPS.
import http from "node:http";
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { fileURLToPath, pathToFileURL } from "node:url";
import { board, render } from "./board.mjs";
import { tailscale } from "./tailscale.mjs";

export const PROJECT = "https://github.com/users/ITZSHOAIB/projects/1";
const REFRESH_MS = 10000;
const dir = path.dirname(fileURLToPath(import.meta.url));
const run = promisify(execFile);
const orca = async (...args) => JSON.parse((await run("orca", [...args, "--json"], { maxBuffer: 64 << 20, timeout: 20000, windowsHide: true })).stdout).result;

// What the page reads. Tests pass their own; a missing source reads as empty.
export const liveSources = {
  worktrees: async () => (await orca("worktree", "ps", "--limit", "500")).worktrees,
  inbox: async () => (await orca("orchestration", "inbox", "--limit", "200")).messages,
  // Hands-free answers GET /pending with its agent key; no state file means it isn't running.
  handsFree: async () => {
    const home = process.env.HANDS_FREE_HOME || path.join(os.homedir(), ".hands-free");
    let state;
    try { state = JSON.parse(fs.readFileSync(path.join(home, "state.json"), "utf8")); } catch { return null; }
    const res = await fetch(`http://127.0.0.1:${state.port}/pending`, { headers: { "x-agent-key": state.agentKey }, signal: AbortSignal.timeout(2000) });
    return (await res.json()).current;
  },
  // guided-review stores reviews/<owner>-<repo>-pr-<n>.html next to this skill and serves them on :8765.
  reviewPage: async () => {
    const reviews = path.join(fs.realpathSync(dir), "..", "guided-review", "reviews");
    if (!fs.existsSync(reviews)) return () => null;
    let host = "127.0.0.1";
    try { host = tailscale(["ip", "-4"]).trim().split(/\r?\n/)[0]; } catch {}
    try { await fetch(`http://${host}:8765/`, { signal: AbortSignal.timeout(1500) }); } catch { return () => null; }
    return (prUrl) => {
      const m = /github\.com\/([^/]+)\/([^/]+)\/pull\/(\d+)/.exec(prUrl ?? "");
      const slug = m && `${m[1]}-${m[2]}-pr-${m[3]}`.toLowerCase().replace(/[^a-z0-9.-]+/g, "-");
      return slug && fs.existsSync(path.join(reviews, `${slug}.html`)) ? `http://${host}:8765/${slug}.html` : null;
    };
  },
};

const LABELS = { worktrees: "Orca's worktrees", inbox: "the orchestration inbox", handsFree: "hands-free", reviewPage: "guided-review" };

async function sections(sources) {
  const names = Object.keys(LABELS);
  const got = await Promise.allSettled(names.map((n) => (sources[n] ? sources[n]() : null)));
  const data = Object.fromEntries(names.map((n, i) => [n, got[i].status === "fulfilled" ? got[i].value : null]));
  const warnings = names.filter((n, i) => got[i].status === "rejected")
    .map((n) => `<p class="warn">Couldn't read ${LABELS[n]}, so it is missing below.</p>`);
  const b = board({ worktrees: data.worktrees ?? [], inbox: data.inbox ?? [], handsFree: data.handsFree, reviewPage: data.reviewPage ?? (() => null) });
  return warnings.join("\n") + render(b);
}

const page = (body) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Factory</title>
<style>
:root { color-scheme: light dark; --bg: #f6f7f9; --card: #fff; --fg: #15171a; --muted: #4f5560; --line: #d5d9e0; --link: #0b57d0; --accent: #b3261e; --warn-bg: #fff4d6; }
@media (prefers-color-scheme: dark) { :root { --bg: #0e0f12; --card: #17191e; --fg: #eceef2; --muted: #a9afba; --line: #2c3038; --link: #8ab4f8; --accent: #ff8a80; --warn-bg: #3a2f10; } }
* { box-sizing: border-box; }
body { margin: 0; background: var(--bg); color: var(--fg); font: 15px/1.5 system-ui, -apple-system, "Segoe UI", sans-serif; }
header, main { max-width: 860px; margin: 0 auto; padding: 0 16px; }
header { display: flex; flex-wrap: wrap; gap: 4px 16px; align-items: baseline; justify-content: space-between; padding-top: 16px; }
h1 { font-size: 1.4rem; margin: 0; }
h2 { font-size: 1.1rem; margin: 24px 0 8px; }
#needs .count { color: var(--accent); }
h3 { font-size: 1rem; margin: 2px 0; overflow-wrap: anywhere; }
a { color: var(--link); }
a:focus-visible { outline: 3px solid var(--link); outline-offset: 2px; border-radius: 2px; }
.cards { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; }
.card { background: var(--card); border: 1px solid var(--line); border-radius: 8px; padding: 10px 12px; }
.card p { margin: 2px 0; overflow-wrap: anywhere; }
.where, .muted, .updated, .empty { color: var(--muted); }
.where { font-size: .85rem; }
.note { font-weight: 600; }
.links { display: flex; flex-wrap: wrap; gap: 4px 14px; margin-top: 6px !important; }
.warn { background: var(--warn-bg); border-radius: 6px; padding: 6px 10px; }
.sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
</style>
</head>
<body>
<header>
<h1>Factory</h1>
<p><a href="${PROJECT}">Factory project</a> <span class="updated" id="updated"></span></p>
</header>
<main id="board">
${body}
</main>
<script>
// Swap in fresh sections every ${REFRESH_MS / 1000} seconds, keeping keyboard focus on the same link.
const main = document.getElementById("board");
const stamp = () => { document.getElementById("updated").textContent = "· updated " + new Date().toLocaleTimeString(); };
stamp();
setInterval(async () => {
  try {
    const html = await (await fetch("/board", { cache: "no-store" })).text();
    if (html !== main.innerHTML) {
      const focused = main.contains(document.activeElement) ? document.activeElement.getAttribute("href") : null;
      main.innerHTML = html;
      if (focused) [...main.querySelectorAll("a")].find((a) => a.getAttribute("href") === focused)?.focus();
    }
    stamp();
  } catch {}
}, ${REFRESH_MS});
</script>
</body>
</html>
`;

export function factoryServer(sources = liveSources) {
  return http.createServer(async (req, res) => {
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
    const body = await sections(sources);
    res.writeHead(200, headers).end(pathname === "/" ? page(body) : body);
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  factoryServer().listen(Number(process.argv[2] ?? 18477), "127.0.0.1");
}
