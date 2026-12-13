#!/usr/bin/env node
// Factory, on demand. An agent runs these.
//   node factory.mjs start [--board <url> | --board none]
//                             start the server, or reuse a running one, and print its URL;
//                             --board sets the project board the page links, in any tracker
//   node factory.mjs stop     stop the server and take it off the tailnet
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { portHolder, tailscale } from "./tailscale.mjs";

const dir = path.dirname(fileURLToPath(import.meta.url));
const home = process.env.FACTORY_HOME || path.join(os.homedir(), ".factory");
const stateFile = path.join(home, "server.json"); // { pid, url }: only what stop needs, never board data
const configFile = path.join(home, "config.json"); // { board }: the human's project board link, or null for none
const PORT = 18477; // local
const HTTPS_PORT = 8477; // tailnet; hands-free has 8470, guided-review 8475
const local = `http://127.0.0.1:${PORT}`;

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

// Saves --board when given. Says so when the human was never asked, so the agent asks once.
function configure(board) {
  fs.mkdirSync(home, { recursive: true });
  let config = {};
  try { config = JSON.parse(fs.readFileSync(configFile, "utf8")); } catch {}
  if (board !== undefined) {
    if (board !== "none" && !/^https?:\/\//.test(board)) {
      console.error("--board takes the board's http(s) link, or none.");
      process.exit(1);
    }
    config.board = board === "none" ? null : board;
    fs.writeFileSync(configFile, JSON.stringify(config, null, 2));
  }
  if (!("board" in config)) console.log("NO_BOARD_SET: no project board link yet.");
}

async function start(board) {
  configure(board);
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
  if (cmd === "start") await start(process.argv[3] === "--board" ? process.argv[4] ?? "" : undefined);
  else if (cmd === "stop") await stop();
  else {
    console.error("Usage: node factory.mjs start [--board <url> | --board none] | stop");
    process.exit(1);
  }
}
