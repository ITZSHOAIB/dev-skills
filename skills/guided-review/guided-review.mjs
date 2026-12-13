#!/usr/bin/env node
// The review server, on demand. An agent runs these.
//   node guided-review.mjs start    start serve.mjs, or reuse a running one, and print its URL
//   node guided-review.mjs stop     stop the server and take it off the tailnet
//   node guided-review.mjs wait <slug> [--for <minutes>]
//                                        print the fix file once the human sends the review's findings,
//                                        or `NO_HANDOFF_YET <slug>` after 4 minutes, or the --for limit
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { portHolder, tailscale } from "./tailscale.mjs";

export { portHolder };

const dir = path.dirname(fileURLToPath(import.meta.url));
const home = process.env.GUIDED_REVIEW_HOME || path.join(os.homedir(), ".guided-review");
const stateFile = path.join(home, "server.json"); // { pid, url }: only what stop needs, never review data
const PORT = 18475; // local
const HTTPS_PORT = 8475; // tailnet; hands-free has 8470, factory 8477
const local = `http://127.0.0.1:${PORT}`;

// The tailnet URL, or the reason there isn't one.
export function exposeOn(ts = tailscale) {
  let host;
  try {
    host = JSON.parse(ts(["status", "--json"])).Self.DNSName.replace(/\.$/, "");
  } catch {
    return { note: "Tailscale isn't running, so guided-review is only on this machine." };
  }
  let holder = null;
  try { holder = portHolder(JSON.parse(ts(["serve", "status", "--json"])), HTTPS_PORT); } catch {}
  if (holder && holder !== local) return { note: `Tailnet port ${HTTPS_PORT} already serves ${holder}, so guided-review is only on this machine.` };
  try {
    ts(["serve", "--bg", `--https=${HTTPS_PORT}`, local]);
  } catch {
    return { note: "Couldn't run `tailscale serve` (MagicDNS and HTTPS certificates must be on), so guided-review is only on this machine." };
  }
  return { url: `https://${host}:${HTTPS_PORT}/` };
}

// Takes the tailnet port off only when it points at this server, never another service's entry.
export function unexpose(ts = tailscale) {
  try {
    if (portHolder(JSON.parse(ts(["serve", "status", "--json"])), HTTPS_PORT) === local) ts(["serve", `--https=${HTTPS_PORT}`, "off"]);
  } catch {}
}

async function alive() {
  try {
    const res = await fetch(`${local}/`, { method: "HEAD", signal: AbortSignal.timeout(1500) });
    return res.headers.get("x-guided-review") === "1";
  } catch {
    return false;
  }
}

const readState = () => { try { return JSON.parse(fs.readFileSync(stateFile, "utf8")); } catch { return null; } };

async function start() {
  if (!(await alive())) {
    fs.mkdirSync(home, { recursive: true });
    const child = spawn(process.execPath, [path.join(dir, "serve.mjs"), String(PORT)], { detached: true, stdio: "ignore", windowsHide: true });
    child.unref();
    fs.writeFileSync(stateFile, JSON.stringify({ pid: child.pid }));
    for (let i = 0; i < 40 && !(await alive()); i++) await new Promise((r) => setTimeout(r, 150));
    if (!(await alive())) {
      console.error(`Port ${PORT} is taken, so guided-review can't start.`);
      process.exit(1);
    }
  }
  const { url, note } = exposeOn();
  fs.writeFileSync(stateFile, JSON.stringify({ ...readState(), url: url ?? `${local}/` }));
  if (note) console.log(note);
  console.log(url ?? `${local}/`);
}

// The fix file for the review's current round and head commit, once the page has saved it.
export function sentFix(slug, reviews = path.join(dir, "reviews")) {
  try {
    const review = JSON.parse(fs.readFileSync(path.join(reviews, `${slug}.json`), "utf8"));
    const file = path.join(reviews, `${slug}.fix-${Number(review.round) || 1}.json`);
    return JSON.parse(fs.readFileSync(file, "utf8")).sha === review.pr.sha ? file : null;
  } catch {
    return null;
  }
}

async function wait(slug, ms = 240000) {
  for (const until = Date.now() + ms; Date.now() < until; await new Promise((r) => setTimeout(r, 1000))) {
    const file = sentFix(slug);
    if (file) return console.log(file);
  }
  console.log(`NO_HANDOFF_YET ${slug}`);
}

// `--for <minutes>`, 4 without it; NaN for anything else.
export function waitMinutes(args) {
  if (!args.length) return 4;
  return args.length === 2 && args[0] === "--for" ? Number(args[1]) : NaN;
}

async function stop() {
  const state = readState();
  // A pid saved before a reboot or crash may now be someone else's process: kill it only while guided-review answers.
  if (state?.pid && (await alive())) try { process.kill(state.pid); } catch {}
  unexpose();
  fs.rmSync(stateFile, { force: true });
  console.log("guided-review stopped.");
}

// Skills are installed as links; Node resolves the link for import.meta.url but not for argv[1].
if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) {
  const cmd = process.argv[2];
  if (cmd === "start") await start();
  else if (cmd === "stop") await stop();
  else if (cmd === "wait" && /^[\w.-]+$/.test(process.argv[3] ?? "") && waitMinutes(process.argv.slice(4)) > 0) await wait(process.argv[3], waitMinutes(process.argv.slice(4)) * 60000);
  else {
    console.error("Usage: node guided-review.mjs start | stop | wait <slug> [--for <minutes>]");
    process.exit(1);
  }
}
