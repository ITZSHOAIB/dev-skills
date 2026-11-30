// The pages behind the factory link each other while they run. The same file sits in factory/, guided-review/
// and hands-free/: each skill works alone, so none imports another's. Keep the three copies the same.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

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

const escape = (text) => String(text).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
export const pageLinks = (links) => links.map((l) => `<a href="${escape(l.href)}">${escape(l.name)}</a>`).join("");
