#!/usr/bin/env node
// The review server, on demand. An agent runs these.
//   node guided-review.mjs start    start serve.mjs, or reuse a running one, and print its URL
//   node guided-review.mjs stop     stop the server and take it off the tailnet
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const dir = path.dirname(fileURLToPath(import.meta.url));
const home = process.env.GUIDED_REVIEW_HOME || path.join(os.homedir(), ".guided-review");
const stateFile = path.join(home, "server.json"); // { pid, url }: only what stop needs, never review data
const PORT = 18475; // local
const HTTPS_PORT = 8475; // tailnet; hands-free has 8470, factory 8477
const local = `http://127.0.0.1:${PORT}`;

// A session started from Orca on Windows often has no Tailscale on PATH, so fall back to its default install.
const WINDOWS_EXE = "C:\\Program Files\\Tailscale\\tailscale.exe";
function tailscale(args) {
  try {
    return execFileSync("tailscale", args, { encoding: "utf8", windowsHide: true });
  } catch (e) {
    if (e.code !== "ENOENT" || process.platform !== "win32" || !fs.existsSync(WINDOWS_EXE)) throw e;
    return execFileSync(WINDOWS_EXE, args, { encoding: "utf8", windowsHide: true });
  }
}

// What `tailscale serve` already proxies an HTTPS port to, from `tailscale serve status --json`.
export function portHolder(status, port) {
  const key = Object.keys(status?.Web ?? {}).find((k) => k.endsWith(`:${port}`));
  return key ? status.Web[key].Handlers?.["/"]?.Proxy ?? null : null;
}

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
  else {
    console.error("Usage: node guided-review.mjs start | stop");
    process.exit(1);
  }
}
