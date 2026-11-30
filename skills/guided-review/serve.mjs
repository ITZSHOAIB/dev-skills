// Usage: node serve.mjs [port=8765]
// Serves reviews/: an index of all stored reviews at /, each page at /<slug>.html.
// The one non-GET route, POST /<slug>/review, posts the page's approved findings to the PR as a /fix review.
// Binds the Tailscale IPv4 address (tailnet only); falls back to 127.0.0.1 without Tailscale.
// Restarts itself on the same port when one of this folder's .mjs files changes.
import { execFile, execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { servesLatest } from "./reload.mjs";

const skillReviews = join(dirname(fileURLToPath(import.meta.url)), "reviews");
const escape = (text) => String(text).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

// A session started from Orca on Windows often has no Tailscale on PATH, so try its default install too.
const tailscaleBins = ["tailscale", ...(process.platform === "win32" ? ["C:\\Program Files\\Tailscale\\tailscale.exe"] : [])];

function host() {
  for (const bin of tailscaleBins) {
    try {
      return execFileSync(bin, ["ip", "-4"], { encoding: "utf8", windowsHide: true }).trim().split(/\r?\n/)[0];
    } catch {}
  }
  return "127.0.0.1";
}

// Runs gh with optional stdin and resolves its stdout.
function runGh(args, input) {
  return new Promise((done, fail) => {
    const child = execFile("gh", args, { windowsHide: true, maxBuffer: 32 * 1024 * 1024 }, (err, stdout, stderr) =>
      err ? fail(new Error(String(stderr || err.message).trim())) : done(stdout),
    );
    child.stdin.end(input ?? "");
  });
}

function index(reviews) {
  const rows = existsSync(reviews)
    ? readdirSync(reviews)
        .filter((name) => name.endsWith(".json"))
        .flatMap((name) => {
          try {
            const review = JSON.parse(readFileSync(join(reviews, name), "utf8"));
            return review.pr && Array.isArray(review.findings) ? [{ name, mtime: statSync(join(reviews, name)).mtimeMs, ...review }] : [];
          } catch {
            return [];
          }
        })
        .sort((a, b) => b.mtime - a.mtime)
        .map((r) => {
          const slug = r.name.slice(0, -".json".length);
          const sev = (s) => r.findings.filter((f) => f.sev === s).length;
          const kind = r.mode === "self" ? `local, round ${r.round ?? 1}` : "PR";
          const tier = r.triage ? ` · tier ${r.triage.tier}` : "";
          return `<li><a href="/${slug}.html">${escape(r.pr.title)}</a><br><small>${escape(slug)} · ${escape(kind)}${escape(tier)} · ${r.findings.length} findings (${sev("blocking")} blocking, ${sev("should-fix")} should-fix, ${sev("nit")} nit) · ${new Date(r.mtime).toLocaleString()}</small></li>`;
        })
    : [];
  return `<!doctype html><meta charset="utf-8"><title>Guided reviews</title><style>:root{color-scheme:light dark}body{font:14px/1.6 system-ui;max-width:760px;margin:16px auto;padding:0 12px}li{margin:10px 0}small{opacity:.6}</style><h1>Guided reviews</h1><ul>${rows.join("") || "<li>No reviews yet.</li>"}</ul>`;
}

// New-side lines of each file in a unified diff, the only lines a review comment can sit on.
function commentableLines(files) {
  const lines = new Map();
  for (const file of files ?? []) {
    const set = new Set();
    let line = 0;
    for (const text of (file.patch ?? "").split("\n")) {
      const hunk = /^@@ -\d+(?:,\d+)? \+(\d+)/.exec(text);
      if (hunk) line = Number(hunk[1]);
      else if (text.startsWith("-") || text.startsWith("\\")) continue;
      else set.add(line++);
    }
    lines.set(file.filename, set);
  }
  return lines;
}

function findingText(f, note) {
  const out = [`**${f.id} · ${f.sev} · ${f.where}**`, "", `- Problem: ${f.defect}`, `- Scenario: ${f.scenario}`, `- Suggested change: ${f.fix}`];
  if (f.test) out.push(`- Test first: ${f.test}`);
  if (note) out.push(`- Reviewer note (takes priority): ${note}`);
  return out.join("\n");
}

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// Builds the one /fix review from the human's choices and posts it with gh. Nothing is stored here.
async function postReview(review, choices, gh) {
  const pr = /^https:\/\/github\.com\/([^/]+)\/([^/]+)\/pull\/(\d+)/.exec(review.pr?.url ?? "");
  if (review.mode === "self" || !pr || !review.pr.sha) throw new HttpError(400, "Post review needs a PR review with a head commit");
  if (choices?.sha !== review.pr.sha) throw new HttpError(409, "This page was built for another head commit. Reload it.");
  const approved = (Array.isArray(choices.findings) ? choices.findings : []).map((c) => {
    const f = review.findings.find((x) => x.id === c?.id);
    if (!f) throw new HttpError(400, `Unknown finding ${c?.id}`);
    return { f, note: String(c.note ?? "").trim() };
  });
  if (!approved.length) throw new HttpError(400, "Approve at least one finding to post a review");

  const [, owner, repo, number] = pr;
  const diff = JSON.parse(await gh(["api", `repos/${owner}/${repo}/compare/${review.pr.base}...${review.pr.sha}`]));
  const lines = commentableLines(diff.files);
  const comments = [], rest = [];
  for (const { f, note } of approved) {
    const [, path, line] = /^(.+):(\d+)$/.exec(f.where ?? "") ?? [];
    if (path && lines.get(path)?.has(Number(line))) comments.push({ path, line: Number(line), side: "RIGHT", body: findingText(f, note) });
    else rest.push(findingText(f, note));
  }

  const body = [`/fix — review round ${review.round ?? 1}`, "", `Every item was approved by the reviewer. Check each against the code before fixing it; a reviewer note overrides the suggested change. Run: ${review.commands}.`];
  if (rest.length) body.push("", "## Findings outside the diff", "", rest.join("\n\n"));
  const answers = (Array.isArray(choices.answers) ? choices.answers : []).flatMap((a) => {
    const q = (review.questions ?? []).find((x) => x.id === a?.id);
    const answer = String(a?.answer ?? "").trim();
    return q && answer ? [`- ${q.id} · ${q.text}\n  Answer: ${answer}`] : [];
  });
  if (answers.length) body.push("", "## Reviewer answers", "", answers.join("\n"));
  const overall = String(choices.overall ?? "").trim();
  if (overall) body.push("", "## Also from the reviewer", "", overall);

  const payload = { commit_id: review.pr.sha, event: "COMMENT", body: body.join("\n"), comments };
  const posted = JSON.parse(await gh(["api", `repos/${owner}/${repo}/pulls/${number}/reviews`, "--method", "POST", "--input", "-"], JSON.stringify(payload)));
  return { url: posted.html_url };
}

function readBody(req) {
  return new Promise((done, fail) => {
    let text = "";
    req.on("data", (chunk) => {
      text += chunk;
      if (text.length > 1e6) req.destroy(new Error("body too large"));
    });
    req.on("end", () => done(text));
    req.on("error", fail);
  });
}

export function reviewServer({ reviews = skillReviews, gh = runGh } = {}) {
  return createServer(async (req, res) => {
    const path = (() => {
      try {
        return decodeURIComponent((req.url ?? "/").split("?")[0]);
      } catch {
        return "";
      }
    })();
    const post = /^\/([\w.-]+)\/review$/.exec(path)?.[1];
    if (req.method === "POST" && post) {
      const send = (status, value) => res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(value));
      try {
        // Only the served page's own fetch gets through: it sends an Origin, and both Origin and Host name the bound address.
        // That turns away curl with no Origin, cross-site form posts, and DNS-rebinding pages that send their own name as Host.
        const bound = `${req.socket.localAddress}:${req.socket.localPort}`;
        if (req.headers.host !== bound || req.headers.origin !== `http://${bound}`) throw new HttpError(403, "Cross-site request refused");
        if (!/^application\/json\b/.test(req.headers["content-type"] ?? "")) throw new HttpError(415, "Send JSON");
        const file = join(reviews, `${post}.json`);
        if (!existsSync(file)) throw new HttpError(404, "No such review");
        let choices;
        try {
          choices = JSON.parse(await readBody(req));
        } catch {
          throw new HttpError(400, "Send JSON");
        }
        return send(200, await postReview(JSON.parse(readFileSync(file, "utf8")), choices, gh));
      } catch (err) {
        return send(err.status ?? 502, { error: err.message });
      }
    }
    let body;
    if (req.method === "GET") {
      try {
        const file = /^\/([\w.-]+\.html)$/.exec(path)?.[1];
        body = path === "/" ? index(reviews) : file ? readFileSync(join(reviews, file)) : undefined;
      } catch {}
    }
    if (body === undefined) return void res.writeHead(404).end("not found");
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(body);
  });
}

// Skills are installed as links; Node resolves the link for import.meta.url but not for argv[1].
if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href && servesLatest(import.meta.url)) {
  const address = host();
  const port = Number(process.argv[2] ?? 8765);
  reviewServer().listen(port, address, () => console.log(`http://${address}:${port}/`));
}
