#!/usr/bin/env node
// Hands-free sessions, on demand. An agent runs these; nothing runs until `start`.
//   node live.mjs start [--url <https url> | --url tailscale]
//                                            start the server, print the phone link. --url names an HTTPS address
//                                            the human set up to forward to this machine's port 18470 (a tunnel,
//                                            a proxy), kept for later sessions; `tailscale` goes back to the tailnet
//   node live.mjs ask "<question>" [--title "<short title>"] [--option "<choice>"]...
//                     [--rec "<recommendation, or a choice's number>"] [--from "<task>"]
//                                            wait for the answer and print it, or
//                                            print `NO_ANSWER_YET <id>` after ~4 minutes
//   node live.mjs wait <id> [--for <minutes>]
//                                            keep waiting for that answer, ~4 minutes unless --for says longer
//   node live.mjs say "<text>"               speak a status line, no answer needed
//   node live.mjs stop                       stop and print the transcript path
import { spawn, execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { tailscale } from "./tailscale.mjs";

const dir = path.dirname(fileURLToPath(import.meta.url));
// Everything a session writes lives outside the skill folder, so updates never wipe it.
const home = process.env.HANDS_FREE_HOME || path.join(os.homedir(), ".hands-free");
fs.mkdirSync(home, { recursive: true });
const stateFile = path.join(home, "state.json");
// Kept across sessions, so the phone link, an installed app and its alerts keep working.
// server.mjs adds the alert keys and subscriptions to the same file.
const keepFile = path.join(home, "keep.json");
const transcript = path.join(home, "transcript.md");
const HTTPS_PORT = 8470;
const WAIT_MS = 240000;

const readState = () => (fs.existsSync(stateFile) ? JSON.parse(fs.readFileSync(stateFile, "utf8")) : null);

async function call(state, method, route, payload) {
  const res = await fetch(`http://127.0.0.1:${state.port}${route}`, {
    method,
    headers: { "x-agent-key": state.agentKey, "content-type": "application/json" },
    body: payload ? JSON.stringify(payload) : undefined,
  });
  if (!res.ok) throw new Error(`${route}: ${res.status}`);
  return res.json();
}

async function alive(state) {
  try {
    await call(state, "GET", `/wait?id=ping&ms=1`);
    return true;
  } catch {
    return false;
  }
}

// The phone reaches the page over HTTPS: the tailnet, or an address the human gave. Without either, the agent asks.
const NO_ADDRESS = "NO_PHONE_ADDRESS: the phone can't reach this machine";
function tailnetHost() {
  try {
    return JSON.parse(tailscale(["status", "--json"])).Self.DNSName.replace(/\.$/, "");
  } catch {
    console.log(`${NO_ADDRESS}: Tailscale isn't running, and no --url was given.`);
    process.exit(2);
  }
}

// Alerts use the web-push package, installed once into the session folder.
// Without it the session still runs; only alerts are off.
function ensureWebPush() {
  if (fs.existsSync(path.join(home, "node_modules", "web-push"))) return;
  try {
    if (!fs.existsSync(path.join(home, "package.json"))) fs.writeFileSync(path.join(home, "package.json"), '{ "private": true }\n');
    execFileSync(process.platform === "win32" ? "npm.cmd" : "npm", ["install", "--silent", "--no-fund", "--no-audit", "web-push@3.6.7"],
      { cwd: home, stdio: "ignore", shell: process.platform === "win32" });
  } catch {
    console.error("Couldn't install web-push, so phone alerts are off this session.");
  }
}

// Waits in server rounds of at most WAIT_MS, since fetch gives up on a response slower than 5 minutes.
async function wait(state, id, ms = WAIT_MS) {
  for (const until = Date.now() + ms; ;) {
    const r = await call(state, "GET", `/wait?id=${encodeURIComponent(id)}&ms=${Math.min(WAIT_MS, Math.max(1000, until - Date.now()))}`);
    if (!r.pending) return console.log(r.answer);
    if (Date.now() >= until - 1000) return console.log(`NO_ANSWER_YET ${id}`);
  }
}

const [cmd, ...args] = process.argv.slice(2);
const flag = (name) => {
  const i = args.indexOf(name);
  return i === -1 ? undefined : args.splice(i, 2)[1];
};

let state = readState();
const need = () => {
  if (!state) {
    console.error("Not running. Run `node live.mjs start` first.");
    process.exit(1);
  }
};

if (cmd === "start") {
  if (state && (await alive(state))) {
    console.log(state.url);
    process.exit(0);
  }
  const keep = fs.existsSync(keepFile) ? JSON.parse(fs.readFileSync(keepFile, "utf8")) : {};
  const url = flag("--url");
  if (url === "tailscale") delete keep.url;
  else if (url !== undefined) {
    if (!/^https:\/\/[^/?#]+\/?$/.test(url)) {
      console.error("--url takes an https:// address with no path, such as https://phone.example.com");
      process.exit(1);
    }
    keep.url = url.replace(/\/$/, "");
  }
  const origin = keep.url ?? `https://${tailnetHost()}:${HTTPS_PORT}`;
  ensureWebPush();
  keep.token ??= crypto.randomBytes(12).toString("hex");
  fs.writeFileSync(keepFile, JSON.stringify(keep, null, 2));
  state = {
    port: 18470,
    token: keep.token,
    agentKey: crypto.randomBytes(16).toString("hex"),
    tailnet: !keep.url,
  };
  state.url = `${origin}/?t=${state.token}`;
  fs.writeFileSync(stateFile, JSON.stringify(state, null, 2));
  fs.writeFileSync(transcript, `# Hands-free session, ${new Date().toISOString()}\n\n`);
  spawn(process.execPath, [path.join(dir, "server.mjs")], { detached: true, stdio: "ignore", windowsHide: true }).unref();
  if (state.tailnet) {
    try {
      tailscale(["serve", "--bg", `--https=${HTTPS_PORT}`, `http://127.0.0.1:${state.port}`]);
    } catch {
      for (let i = 0; i < 20 && !(await alive(state)); i++) await new Promise((r) => setTimeout(r, 150));
      try { await call(state, "POST", "/quit"); } catch {}
      fs.rmSync(stateFile, { force: true });
      console.log(`${NO_ADDRESS}: \`tailscale serve\` failed (MagicDNS and HTTPS certificates must be on), and no --url was given.`);
      process.exit(2);
    }
  }
  for (let i = 0; i < 20 && !(await alive(state)); i++) await new Promise((r) => setTimeout(r, 150));
  // The voice takes a few seconds to load; a question asked before then is read in the phone's voice.
  for (let i = 0; i < 120 && !(await call(state, "GET", "/voice").catch(() => ({}))).ready; i++) await new Promise((r) => setTimeout(r, 500));
  console.log(state.url);
} else if (cmd === "ask") {
  need();
  const rec = flag("--rec");
  const from = flag("--from");
  const title = flag("--title");
  const options = [];
  for (let o; (o = flag("--option")) !== undefined;) options.push(o);
  const { id } = await call(state, "POST", "/ask", { question: args.join(" "), title, options, rec, from });
  await wait(state, id);
} else if (cmd === "wait") {
  need();
  const minutes = Number(flag("--for") ?? 4);
  if (!(minutes > 0)) {
    console.error("--for takes a number of minutes.");
    process.exit(1);
  }
  await wait(state, args[0], minutes * 60000);
} else if (cmd === "say") {
  need();
  await call(state, "POST", "/say", { text: args.join(" ") });
  console.log("said");
} else if (cmd === "stop") {
  need();
  let quit = {};
  try { quit = await call(state, "POST", "/quit"); } catch {}
  if (quit.busy) {
    console.log(`Left running: another session still has a question waiting. Transcript: ${transcript}`);
    process.exit(0);
  }
  if (state.tailnet !== false) try { tailscale(["serve", `--https=${HTTPS_PORT}`, "off"]); } catch {}
  fs.rmSync(stateFile, { force: true });
  console.log(transcript);
} else {
  console.error("Usage: node live.mjs start [--url <https url> | --url tailscale] | ask <question> [--title <text>] [--option <text>]... [--rec <text or number>] [--from <task>] | wait <id> [--for <minutes>] | say <text> | stop");
  process.exit(1);
}
