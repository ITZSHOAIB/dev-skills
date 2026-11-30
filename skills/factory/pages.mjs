// The pages behind the factory link each other while they run, under one header. The same file sits in factory/,
// guided-review/ and hands-free/, beside the same icons.mjs: each skill works alone, so none imports another's.
// tests/shared-copies.test.mjs keeps the three copies the same.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { icon } from "./icons.mjs";

// Local port, tailnet HTTPS port, and how to tell the page apart from anything else on its port.
const PAGES = [
  { name: "Hands-free", local: 18470, tailnet: 8470 },
  { name: "Guided review", local: 18475, tailnet: 8475, header: "x-guided-review" },
  { name: "Factory", local: 18477, tailnet: 8477, header: "x-factory" },
];

// Hands-free's port and agent key, which only its running session holds. Its page token is never linked:
// these pages ask for no token, so a link here would hand it to anyone who can open them.
function readHandsFree() {
  const home = process.env.HANDS_FREE_HOME || path.join(os.homedir(), ".hands-free");
  try { return JSON.parse(fs.readFileSync(path.join(home, "state.json"), "utf8")); } catch { return null; }
}

async function link(page, tailnetHost, { probe, handsFree }) {
  const at = (port) => (tailnetHost ? `https://${tailnetHost}:${page.tailnet}` : `http://127.0.0.1:${port}`);
  const ask = (url, method, headers) => probe(url, { method, headers, signal: AbortSignal.timeout(800) });
  if (page.name === "Hands-free") {
    const state = handsFree();
    if (!state || !(await ask(`http://127.0.0.1:${state.port}/voice`, "GET", { "x-agent-key": state.agentKey })).ok) return null;
    return `${at(state.port)}/`;
  }
  return (await ask(`http://127.0.0.1:${page.local}/`, "HEAD")).headers.get(page.header) === "1" ? `${at(page.local)}/` : null;
}

// The other pages that answer on their local ports. host is the Host the request came in on:
// on the tailnet name they link their tailnet addresses, otherwise this machine's.
export async function otherPages(self, host = "", { probe = fetch, handsFree = readHandsFree } = {}) {
  const tailnetHost = /^([a-z0-9-]+\.[a-z0-9-]+\.ts\.net)(:\d+)?$/i.exec(host)?.[1];
  const others = PAGES.filter((p) => p.name !== self);
  const hrefs = await Promise.all(others.map((p) => link(p, tailnetHost, { probe, handsFree }).catch(() => null)));
  return others.flatMap((p, i) => (hrefs[i] ? [{ name: p.name, href: hrefs[i] }] : []));
}

const escape = (text) => String(text ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

// The header every page shares (UI.md): the logo, then a tab per page that is running, with what waits on you there.
// self is this page's name in PAGES; its tab is always there and marked current. links are the others, from otherPages.
// waits holds the counts a page knows; a tab with none shows no count until the page's script fills it in.
const TABS = [
  { key: "board", label: "Board", icon: "layout-dashboard", page: "Factory", count: "board" },
  { key: "reviews", label: "Reviews", icon: "git-pull-request", page: "Guided review", count: "reviews" },
  { key: "handsfree", label: "Hands-free", icon: "audio-lines", page: "Hands-free", count: "handsFree" },
];
export function header(self, { links = [], waits = {} } = {}) {
  const tabs = TABS.flatMap((t) => {
    const href = t.page === self ? "/" : links.find((l) => l.name === t.page)?.href;
    if (!href) return [];
    const n = waits[t.count] ?? 0;
    return [`<a class="fy-tab" href="${escape(href)}"${t.page === self ? ` aria-current="page"` : ""} data-tab="${t.key}">${icon(t.icon)}${t.label}<span class="fy-count" data-count${n ? "" : " hidden"}>${n}<span class="fy-sr"> waiting on you</span></span></a>`];
  }).join("");
  return `<header class="fy-top"><div class="fy-bar"><span class="fy-brand"><span class="fy-mark">${icon("factory")}</span><span class="fy-name">Factory</span></span><nav class="fy-nav" aria-label="Factory pages">${tabs}</nav></div></header>`;
}

// What every page's markup under .fy shares: base type and focus, icons, and the header. The tokens stay in each page.
export const SHARED_STYLES = `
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
@media (max-width: 719.98px) {
  .fy-bar { gap: var(--s-3); padding-left: max(12px, env(safe-area-inset-left, 0px)); padding-right: max(12px, env(safe-area-inset-right, 0px)); }
  .fy-name { display: none; }
  .fy-nav { flex: 1; }
  .fy-tab { flex: 1 1 0; justify-content: center; gap: 5px; padding: 0 2px; font-size: 13px; }
}
@media (max-width: 419.98px) { .fy-tab .ic { display: none; } }
`;
