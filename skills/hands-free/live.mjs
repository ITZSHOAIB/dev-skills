#!/usr/bin/env node
// Hands-free sessions, on demand. An agent runs these; nothing runs until `start`.
//   node live.mjs start                      start the server, print the phone link
//   node live.mjs ask "<question>" [--title "<short title>"] [--option "<choice>"]...
//                     [--rec "<recommendation, or a choice's number>"] [--from "<task>"]
//                                            wait for the answer and print it, or
//                                            print `NO_ANSWER_YET <id>` after ~4 minutes
//   node live.mjs wait <id>                  keep waiting for that answer
//   node live.mjs say "<text>"               speak a status line, no answer needed
//   node live.mjs stop                       stop and print the transcript path
import { spawn, execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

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

function tailnetHost() {
  try {
    const s = JSON.parse(execFileSync("tailscale", ["status", "--json"], { encoding: "utf8" }));
    return s.Self.DNSName.replace(/\.$/, "");
  } catch {
    console.error("Hands-free needs Tailscale running, with MagicDNS and HTTPS certificates on. Ask in chat instead.");
    process.exit(1);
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

async function wait(state, id) {
  const r = await call(state, "GET", `/wait?id=${encodeURIComponent(id)}&ms=${WAIT_MS}`);
  console.log(r.pending ? `NO_ANSWER_YET ${id}` : r.answer);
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
  const host = tailnetHost();
  ensureWebPush();
  const keep = fs.existsSync(keepFile) ? JSON.parse(fs.readFileSync(keepFile, "utf8")) : {};
  if (!keep.token) {
    keep.token = crypto.randomBytes(12).toString("hex");
    fs.writeFileSync(keepFile, JSON.stringify(keep, null, 2));
  }
  state = {
    port: 18470,
    token: keep.token,
    agentKey: crypto.randomBytes(16).toString("hex"),
  };
  state.url = `https://${host}:${HTTPS_PORT}/?t=${state.token}`;
  fs.writeFileSync(stateFile, JSON.stringify(state, null, 2));
  fs.writeFileSync(transcript, `# Hands-free session, ${new Date().toISOString()}\n\n`);
  spawn(process.execPath, [path.join(dir, "server.mjs")], { detached: true, stdio: "ignore", windowsHide: true }).unref();
  execFileSync("tailscale", ["serve", "--bg", `--https=${HTTPS_PORT}`, `http://127.0.0.1:${state.port}`], { stdio: "ignore" });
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
  await wait(state, args[0]);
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
  try { execFileSync("tailscale", ["serve", `--https=${HTTPS_PORT}`, "off"], { stdio: "ignore" }); } catch {}
  fs.rmSync(stateFile, { force: true });
  console.log(transcript);
} else {
  console.error("Usage: node live.mjs start | ask <question> [--title <text>] [--option <text>]... [--rec <text or number>] [--from <task>] | wait <id> | say <text> | stop");
  process.exit(1);
}
