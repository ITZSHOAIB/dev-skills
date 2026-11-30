// Hands-free server: holds one question at a time for the phone page, and queues the rest.
// Binds 127.0.0.1 only; `tailscale serve` exposes it on the tailnet over HTTPS.
// Page routes need ?t=<token>; agent routes need the x-agent-key header.
import http from "node:http";
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { header, otherPages, SHARED_STYLES } from "./pages.mjs";
import { SPRITE } from "./icons.mjs";

const dir = path.dirname(fileURLToPath(import.meta.url)); // the skill: page, worker, icons
const home = process.env.HANDS_FREE_HOME || path.join(os.homedir(), ".hands-free"); // what sessions write
const state = JSON.parse(fs.readFileSync(path.join(home, "state.json"), "utf8"));
// The page and the tokenless landing share the header, styles and icons with the other skills' pages.
const page = (file, top) => fs.readFileSync(path.join(dir, file), "utf8")
  .replace("/* shared-styles */", () => SHARED_STYLES).replace("<!-- sprite -->", () => SPRITE).replace("<!-- header -->", () => top);
const transcript = path.join(home, "transcript.md");

// Alerts: Web Push to every phone that turned them on. The keys and subscriptions live in
// keep.json (made by live.mjs), so they outlast `stop`. live.mjs installs web-push into the
// session folder; without it, alerts are off and the page hides its alerts button.
let webpush = null;
try { webpush = createRequire(path.join(home, "package.json"))("web-push"); } catch {}
const keepFile = path.join(home, "keep.json");
const keep = JSON.parse(fs.readFileSync(keepFile, "utf8"));
keep.subs ||= [];
const saveKeep = () => fs.writeFileSync(keepFile, JSON.stringify(keep, null, 2));
if (webpush) {
  keep.vapid ||= webpush.generateVAPIDKeys();
  webpush.setVapidDetails(new URL(state.url).origin, keep.vapid.publicKey, keep.vapid.privateKey);
}
saveKeep();
function alert(body) {
  if (!webpush) return;
  const payload = JSON.stringify({ title: "Your agent asks", body: body.slice(0, 180) });
  for (const sub of keep.subs) {
    // High urgency, so a sleeping phone gets it now; a short TTL, so a stale question never arrives late.
    webpush.sendNotification(sub, payload, { urgency: "high", TTL: 600 }).catch((e) => {
      if (e.statusCode === 404 || e.statusCode === 410) { keep.subs = keep.subs.filter((x) => x.endpoint !== sub.endpoint); saveKeep(); }
    });
  }
}

let current = null; // { id, title, question, options, rec, recIndex, spoken, from, since }: the question on the phone now
const queue = []; // questions from other agents, asked in turn once current is answered
const log = []; // { kind: "ask" | "answer" | "say", text, at }
const answers = new Map(); // id -> answer text
const waiters = new Map(); // id -> [res]
const pages = new Set(); // SSE responses

function push(kind, text) {
  log.push({ kind, text, at: new Date().toISOString() });
  const label = { ask: "**Agent asks:**", answer: "**You:**", say: "**Agent:**" }[kind];
  fs.appendFileSync(transcript, `${label} ${text}\n\n`);
}

// A question reaches the page only once its first clip is made, so the page never waits on the voice.
const onPhone = () => (current?.shown ? current : null);
function broadcast() {
  const data = `data: ${JSON.stringify({ current: onPhone(), log })}\n\n`;
  for (const res of pages) res.write(data);
}

// Local neural speech: one Kokoro worker (kokoro_worker.py) keeps the model
// loaded and makes one WAV per sentence, cached by voice and text. The page
// asks sentence by sentence, so the first one plays while the rest are made.
const VOICE = process.env.HANDS_FREE_VOICE || "af_heart";
const cacheDir = path.join(home, ".tts");
fs.mkdirSync(cacheDir, { recursive: true });

const nonEmpty = (f) => fs.existsSync(f) && fs.statSync(f).size > 0;
// Keep in step with sentences() in page.html, so prefetched clips are the ones the page asks for.
// Long sentences split at commas into ~80-character clips, since synthesis time grows with length.
const sentences = (text) => text.split(/(?<=[.!?])\s+/).flatMap((s) => {
  const out = [];
  let cur = "";
  for (const w of s.split(/(?<=,)\s+/)) {
    if (cur && `${cur} ${w}`.length > 80) { out.push(cur); cur = w; } else cur = cur ? `${cur} ${w}` : w;
  }
  return [...out, cur];
}).map((s) => s.trim()).filter(Boolean);

// Kokoro is optional: without uv or its model files, every clip fails fast and the page
// reads with the phone's own voice.
const models = process.env.KOKORO_DIR || path.join(os.homedir(), ".cache", "kokoro-onnx");
const haveModels = ["kokoro-v1.0.onnx", "voices-v1.0.bin"].every((f) => fs.existsSync(path.join(models, f)));
const worker = haveModels
  ? spawn("uv", ["run", "-q", "--python", "3.12", "--with", "kokoro-onnx", "python", "-I", path.join(dir, "kokoro_worker.py")],
    { windowsHide: true, env: { ...process.env, HANDS_FREE_VOICE: VOICE, KOKORO_DIR: models } })
  : null;
const replies = []; // resolvers, in request order: the worker answers one line per request
let voiceReady = !worker; // live.mjs start waits for this, so the first question is in this voice
let buffered = "";
if (worker) {
  worker.stdout.on("data", (d) => {
    buffered += d;
    let i;
    while ((i = buffered.indexOf("\n")) >= 0) {
      const line = buffered.slice(0, i).trim();
      buffered = buffered.slice(i + 1);
      // The first clip after loading is slow, so make a throwaway one before calling the voice ready.
      if (line === "ready") { setImmediate(() => tts("Ready.").catch(() => {}).finally(() => { voiceReady = true; })); continue; }
      replies.shift()?.(line === "ok");
    }
  });
  worker.stderr.on("data", (d) => fs.appendFileSync(path.join(home, "tts-errors.log"), `${new Date().toISOString()} ${d}`));
  worker.on("error", () => { voiceReady = true; }); // no uv: same as no models
  worker.on("exit", () => { voiceReady = true; while (replies.length) replies.shift()(false); });
  process.on("exit", () => worker.kill());
}

// Share one job per clip, since /ask pre-generates while the page may already be asking for it.
const inflight = new Map();
function tts(text) {
  const file = path.join(cacheDir, crypto.createHash("sha1").update(VOICE + text).digest("hex") + ".wav");
  if (nonEmpty(file)) return Promise.resolve(file);
  if (inflight.has(file)) return inflight.get(file);
  const job = new Promise((resolve, reject) => {
    if (!worker || worker.exitCode !== null || !worker.stdin.writable) return reject(new Error("no tts worker"));
    replies.push((ok) => (ok ? resolve(file) : reject(new Error("tts failed"))));
    worker.stdin.write(JSON.stringify({ text, out: file }) + "\n");
  }).finally(() => inflight.delete(file));
  inflight.set(file, job);
  return job;
}
const prefetch = (text) => sentences(text).forEach((s) => tts(s).catch(() => {}));
// Keep in step with speakable() in page.html: markdown is read without its symbols; code blocks are shown, not read.
const speakable = (md) => md
  .replace(/```[\s\S]*?(```|$)/g, "\nSee the code on screen.\n")
  .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
  .replace(/`([^`]*)`/g, "$1")
  .replace(/(\*\*|__)(.+?)\1/g, "$2")
  .replace(/(?<!\w)[*_](\S(?:.*?\S)?)[*_](?!\w)/g, "$1")
  .split("\n").map((l) => l.replace(/^\s*(#+|>|[-*+]|\d+[.)])\s+/, "").trim()).filter(Boolean)
  .map((l) => (/[.!?:;,]$/.test(l) ? l : `${l}.`)).join(" ");

// A question may come with a title and choices. The recommendation can name a choice by its number or its text.
function shape({ title, question, options, rec, from }) {
  const opts = (Array.isArray(options) ? options : []).map((o) => String(o).trim()).filter(Boolean).slice(0, 9);
  rec = String(rec || "").trim();
  let recIndex = /^\d+$/.test(rec) && +rec >= 1 && +rec <= opts.length ? +rec - 1 : opts.findIndex((o) => o.toLowerCase() === rec.toLowerCase());
  if (recIndex >= 0) rec = opts[recIndex];
  const said = [title && speakable(title), speakable(question || "")].filter(Boolean);
  opts.forEach((o, i) => said.push(`Option ${i + 1}: ${speakable(o)}`));
  if (rec) said.push(recIndex >= 0 ? `I recommend option ${recIndex + 1}.` : `I recommend: ${speakable(rec)}`);
  return { id: Date.now().toString(36) + crypto.randomBytes(2).toString("hex"), title: String(title || "").trim(), question: question || "",
    options: opts, rec, recIndex, spoken: said.join(" "), from: from || "", since: Date.now() };
}
// How a question reads in the transcript and the page's history.
const logText = (q) => (q.from ? `[${q.from}] ` : "") + (q.title ? `**${q.title}** ` : "") + q.question
  + (q.options.length ? "\n\n" + q.options.map((o, i) => `${i + 1}. ${o}`).join("\n") : "") + (q.rec ? `\n\n(recommended: ${q.rec})` : "");

function activate(q) {
  current = q;
  const spoken = q.spoken;
  prefetch(spoken);
  const show = () => {
    if (current !== q || q.shown) return;
    q.shown = true;
    push("ask", logText(q));
    alert(speakable(q.title || q.question));
    broadcast();
  };
  // Without a voice the first clip fails at once; a stuck one gives up after 20 seconds.
  tts(sentences(spoken)[0] ?? "").catch(() => {}).finally(show);
  setTimeout(show, 20000).unref();
}

function body(req) {
  return new Promise((resolve) => {
    let s = "";
    req.on("data", (c) => (s += c));
    req.on("end", () => resolve(s ? JSON.parse(s) : {}));
  });
}

function send(res, code, obj) {
  res.writeHead(code, { "content-type": "application/json" });
  res.end(JSON.stringify(obj));
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://x");
  const pageOk = url.searchParams.get("t") === state.token;
  const agentOk = req.headers["x-agent-key"] === state.agentKey;

  // Without the token, / says where the real link is, so the other pages' Hands-free tab never lands on a blank 404.
  if (req.method === "GET" && url.pathname === "/") {
    const links = await otherPages("Hands-free", req.headers.host).catch(() => []);
    res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
    return res.end(page(pageOk ? "page.html" : "landing.html", header("Hands-free", { links })));
  }
  if (req.method === "GET" && url.pathname === "/sw.js" && pageOk) {
    res.writeHead(200, { "content-type": "text/javascript; charset=utf-8", "cache-control": "no-cache" });
    return res.end(fs.readFileSync(path.join(dir, "sw.js"), "utf8"));
  }
  if (req.method === "GET" && url.pathname === "/manifest.webmanifest" && pageOk) {
    const icon = (size, purpose) => ({ src: `/icon-${size}.png?t=${state.token}`, sizes: `${size}x${size}`, type: "image/png", purpose });
    res.writeHead(200, { "content-type": "application/manifest+json" });
    return res.end(JSON.stringify({
      id: "/", name: "Hands-free", short_name: "Hands-free", start_url: `/?t=${state.token}`, scope: "/",
      display: "standalone", background_color: "#0e0f12", theme_color: "#0e0f12",
      icons: [icon(192, "any"), icon(512, "any"), icon(192, "maskable"), icon(512, "maskable")],
    }));
  }
  if (req.method === "GET" && /^\/icon-(192|512)\.png$/.test(url.pathname) && pageOk) {
    res.writeHead(200, { "content-type": "image/png", "cache-control": "public, max-age=86400" });
    return fs.createReadStream(path.join(dir, url.pathname.slice(1))).pipe(res);
  }
  if (req.method === "GET" && url.pathname === "/vapid" && pageOk) return webpush ? send(res, 200, { key: keep.vapid.publicKey }) : send(res, 404, { ok: false });
  if (req.method === "POST" && url.pathname === "/subscribe" && pageOk) {
    const sub = await body(req);
    if (!sub?.endpoint) return send(res, 400, { ok: false });
    keep.subs = [...keep.subs.filter((x) => x.endpoint !== sub.endpoint), sub];
    saveKeep();
    return send(res, 200, { ok: true });
  }
  if (req.method === "GET" && url.pathname === "/events" && pageOk) {
    res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store", connection: "keep-alive" });
    pages.add(res);
    res.write(`data: ${JSON.stringify({ current: onPhone(), log })}\n\n`);
    const ping = setInterval(() => res.write(": ping\n\n"), 20000);
    req.on("close", () => { clearInterval(ping); pages.delete(res); });
    return;
  }
  if (req.method === "GET" && url.pathname === "/tts" && pageOk) {
    const text = (url.searchParams.get("text") || "").slice(0, 800);
    if (!text) return send(res, 400, { ok: false });
    try {
      const file = await tts(text);
      res.writeHead(200, { "content-type": "audio/wav", "cache-control": "private, max-age=3600" });
      return fs.createReadStream(file).pipe(res);
    } catch {
      return send(res, 503, { ok: false }); // the page falls back to the phone's voice
    }
  }
  if (req.method === "POST" && url.pathname === "/answer" && pageOk) {
    const { id, text } = await body(req);
    if (!current || current.id !== id || !text?.trim()) return send(res, 409, { ok: false });
    answers.set(id, text.trim());
    push("answer", text.trim());
    current = null;
    for (const w of waiters.get(id) ?? []) send(w, 200, { answer: text.trim() });
    waiters.delete(id);
    if (queue.length) activate(queue.shift());
    else broadcast();
    return send(res, 200, { ok: true });
  }

  if (req.method === "POST" && url.pathname === "/ask" && agentOk) {
    const q = shape(await body(req));
    if (current) queue.push(q); // two agents grilling at once: wait your turn, never replace
    else activate(q);
    return send(res, 200, { id: q.id });
  }
  if (req.method === "GET" && url.pathname === "/voice" && agentOk) return send(res, 200, { ready: voiceReady });
  // For the factory dashboard: is a question waiting on the human, and how many behind it.
  if (req.method === "GET" && url.pathname === "/pending" && agentOk) {
    return send(res, 200, { current: current && { question: current.title || current.question, from: current.from, since: current.since }, queued: queue.length });
  }
  if (req.method === "GET" && url.pathname === "/wait" && agentOk) {
    const id = url.searchParams.get("id");
    const ms = Number(url.searchParams.get("ms") || 240000);
    if (answers.has(id)) return send(res, 200, { answer: answers.get(id) });
    const list = waiters.get(id) ?? [];
    list.push(res);
    waiters.set(id, list);
    const timer = setTimeout(() => {
      waiters.set(id, (waiters.get(id) ?? []).filter((w) => w !== res));
      send(res, 200, { pending: true });
    }, ms);
    res.on("close", () => clearTimeout(timer));
    return;
  }
  if (req.method === "POST" && url.pathname === "/say" && agentOk) {
    const { text } = await body(req);
    push("say", text);
    prefetch(speakable(text));
    broadcast();
    return send(res, 200, { ok: true });
  }
  if (req.method === "POST" && url.pathname === "/quit" && agentOk) {
    if (current || queue.length) return send(res, 200, { busy: true }); // another grill still waits on the phone
    send(res, 200, { ok: true });
    for (const p of pages) p.end();
    return setTimeout(() => process.exit(0), 100);
  }

  res.writeHead(404);
  res.end();
});

server.listen(state.port, "127.0.0.1");

// Warm the greeting the page speaks on Start.
prefetch("Hands-free grill is on.");
