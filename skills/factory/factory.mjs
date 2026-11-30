#!/usr/bin/env node
// Factory, on demand. An agent runs these.
//   node factory.mjs start    start the server, or reuse a running one, and print its URL
//   node factory.mjs stop     stop the server and take it off the tailnet
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { tailscale } from "./tailscale.mjs";

const dir = path.dirname(fileURLToPath(import.meta.url));
const home = process.env.FACTORY_HOME || path.join(os.homedir(), ".factory");
const stateFile = path.join(home, "server.json"); // { pid, url }: only what stop needs, never board data
const PORT = 18477; // local
const HTTPS_PORT = 8477; // tailnet; hands-free has 8470
const local = `http://127.0.0.1:${PORT}`;

// What `tailscale serve` already proxies an HTTPS port to, from `tailscale serve status --json`.
export function portHolder(status, port) {
  const key = Object.keys(status?.Web ?? {}).find((k) => k.endsWith(`:${port}`));
  return key ? status.Web[key].Handlers?.["/"]?.Proxy ?? null : null;
}

async function alive() {
  try {
    const res = await fetch(`${local}/board`, { method: "HEAD", signal: AbortSignal.timeout(1500) });
    return res.headers.get("x-factory") === "1";
  } catch {
    return false;
  }
}

const readState = () => { try { return JSON.parse(fs.readFileSync(stateFile, "utf8")); } catch { return null; } };

// The tailnet URL, or the reason there isn't one.
function expose() {
  let host;
  try {
    host = JSON.parse(tailscale(["status", "--json"])).Self.DNSName.replace(/\.$/, "");
  } catch {
    return { note: "Tailscale isn't running, so Factory is only on this machine." };
  }
  let holder = null;
  try { holder = portHolder(JSON.parse(tailscale(["serve", "status", "--json"])), HTTPS_PORT); } catch {}
  if (holder && holder !== local) return { note: `Tailnet port ${HTTPS_PORT} already serves ${holder}, so Factory is only on this machine.` };
  try {
    tailscale(["serve", "--bg", `--https=${HTTPS_PORT}`, local]);
  } catch {
    return { note: "Couldn't run `tailscale serve` (MagicDNS and HTTPS certificates must be on), so Factory is only on this machine." };
  }
  return { url: `https://${host}:${HTTPS_PORT}/` };
}

async function start() {
  if (!(await alive())) {
    fs.mkdirSync(home, { recursive: true });
    const child = spawn(process.execPath, [path.join(dir, "server.mjs"), String(PORT)], { detached: true, stdio: "ignore", windowsHide: true });
    child.unref();
    fs.writeFileSync(stateFile, JSON.stringify({ pid: child.pid }));
    for (let i = 0; i < 40 && !(await alive()); i++) await new Promise((r) => setTimeout(r, 150));
    if (!(await alive())) {
      console.error(`Factory didn't start on ${local}. Is port ${PORT} taken?`);
      process.exit(1);
    }
  }
  const { url, note } = expose();
  fs.writeFileSync(stateFile, JSON.stringify({ ...readState(), url: url ?? `${local}/` }));
  if (note) console.log(note);
  console.log(url ?? `${local}/`);
}

async function stop() {
  const state = readState();
  // A pid saved before a reboot or crash may now be someone else's process: kill it only while Factory answers.
  if (state?.pid && (await alive())) try { process.kill(state.pid); } catch {}
  try {
    const status = JSON.parse(tailscale(["serve", "status", "--json"]));
    if (portHolder(status, HTTPS_PORT) === local) tailscale(["serve", `--https=${HTTPS_PORT}`, "off"]);
  } catch {}
  fs.rmSync(stateFile, { force: true });
  console.log("Factory stopped.");
}

// Skills are installed as links; Node resolves the link for import.meta.url but not for argv[1].
if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) {
  const cmd = process.argv[2];
  if (cmd === "start") await start();
  else if (cmd === "stop") await stop();
  else {
    console.error("Usage: node factory.mjs start | stop");
    process.exit(1);
  }
}
